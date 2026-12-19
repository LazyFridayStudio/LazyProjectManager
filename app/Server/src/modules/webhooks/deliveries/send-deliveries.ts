import { sql, type Database } from '@lpm/database';
import type { WebhookKind } from '@lpm/shared';

import {
  DomainError,
  judgeCloseAnswer,
  judgeWebhookAnswer,
  type WebhookOutcome,
} from '../../../domain/index.js';
import { decryptSecret } from '../../../security/secret-box.js';
import type { FetchLike } from '../../scm/forge/github-app.js';
import { closeDiscordPost } from '../discord-bot.js';
import { sendWebhook, type Signing } from '../webhook-client.js';
import {
  recordCloseOutcome,
  recordLeftOpen,
  recordOutcome,
  recordSentBeforeClosing,
  waitForTheKey,
  type HeldDelivery,
} from './record-outcome.js';

/** How many messages one pass sends at most, so a backlog shares the worker. */
const MOST_PER_PASS = 10;

/**
 * How long a message is held by the worker that took it.
 *
 * Longer than the slowest answer, so two workers never send the same one. A
 * worker that dies holding one lets it go when this runs out.
 */
const HOLD_MS = 2 * 60 * 1000;

export interface WebhookSending {
  readonly database: Database;
  /** The key the webhook's URL was encrypted with, if this install has one. */
  readonly appSecret: string | undefined;
  readonly fetch: FetchLike;
  readonly now: Date;
  readonly mostPerPass?: number;
}

/**
 * Sends what is waiting and due, and says how many it tried.
 *
 * Everything one webhook sends to one place goes in the order it happened: a
 * message waits while an older one to the same place has not gone, however
 * long the platform holds that one up. What came back is judged by
 * `judgeWebhookAnswer`, and written down on the message and, when it is a
 * failure worth telling somebody about, on the webhook.
 *
 * A message that closes its post goes first, and the post is closed straight
 * after with the webhook's bot. Closing is a step of its own: once the message
 * has gone it is never sent again, whatever closing the post comes to, and a
 * close that has to wait is tried again by itself.
 */
export async function sendDueWebhookDeliveries(sending: WebhookSending): Promise<number> {
  const most = sending.mostPerPass ?? MOST_PER_PASS;
  let tried = 0;

  while (tried < most) {
    const delivery = await holdNextDue(sending.database, sending.now);

    if (delivery === undefined) {
      break;
    }

    await deliver(sending, delivery);
    tried += 1;
  }

  return tried;
}

/**
 * Takes the next message that is due, and holds it.
 *
 * Held by moving its next try past the time it could take, in a transaction of
 * its own, rather than by keeping a row locked while the platform is asked: a
 * slow one would otherwise hold one of the worker's few connections for as long
 * as it took.
 */
async function holdNextDue(database: Database, now: Date): Promise<HeldDelivery | undefined> {
  return database.transaction().execute(async (transaction) => {
    const due = await transaction
      .selectFrom('webhookDelivery as delivery')
      .select([
        'delivery.id',
        'delivery.webhookId',
        'delivery.domainEventId',
        'delivery.event',
        'delivery.target',
        'delivery.threadId',
        'delivery.attempts',
        'delivery.closePost',
        'delivery.sentAt',
      ])
      // As text, and parsed here: read as JSON, the database's camel-casing
      // would turn Slack's `thread_ts` into a `threadTs` Slack has never heard of.
      .select(sql<string>`delivery.body::text`.as('body'))
      .where('delivery.state', '=', 'pending')
      .where('delivery.nextAttemptAt', '<=', now)
      .where((outer) =>
        outer.not(
          outer.exists(
            outer
              .selectFrom('webhookDelivery as earlier')
              .select('earlier.id')
              .whereRef('earlier.webhookId', '=', 'delivery.webhookId')
              .whereRef('earlier.target', '=', 'delivery.target')
              .where('earlier.state', '=', 'pending')
              // Older, with the id to tell apart two written in the same instant.
              .where(
                sql<boolean>`(earlier.created_at, earlier.id) < (delivery.created_at, delivery.id)`,
              ),
          ),
        ),
      )
      .orderBy('delivery.nextAttemptAt')
      .orderBy('delivery.createdAt')
      .limit(1)
      .forUpdate()
      .skipLocked()
      .executeTakeFirst();

    if (due === undefined) {
      return undefined;
    }

    await transaction
      .updateTable('webhookDelivery')
      .set({ nextAttemptAt: new Date(now.getTime() + HOLD_MS) })
      .where('id', '=', due.id)
      .execute();

    return { ...due, body: JSON.parse(due.body) as Record<string, unknown> };
  });
}

async function deliver(sending: WebhookSending, delivery: HeldDelivery): Promise<void> {
  const { database, now } = sending;
  const webhook = await readTheWebhook(sending, delivery.webhookId);

  if (webhook.kind === 'gone') {
    // Removing or switching off a webhook takes its messages with it, so this
    // is one that went in the moment between being held and being sent. Not
    // the webhook's failure: nothing went wrong with it.
    await database
      .updateTable('webhookDelivery')
      .set({
        state: 'failed',
        failure:
          delivery.sentAt === null
            ? 'The webhook was switched off before this could be sent.'
            : 'The webhook was switched off before the post could be closed.',
      })
      .where('id', '=', delivery.id)
      .execute();
    return;
  }

  if (webhook.kind === 'unreadable') {
    await waitForTheKey(database, { delivery, now, reason: webhook.reason });
    return;
  }

  if (delivery.sentAt !== null) {
    await closeThePost(sending, delivery, webhook);
    return;
  }

  const outcome = await sendTheMessage(sending, delivery, webhook);

  if (outcome.kind === 'sent' && delivery.closePost) {
    await recordSentBeforeClosing(database, { delivery, now });
    await closeThePost(sending, { ...delivery, sentAt: now, attempts: 0 }, webhook);
    return;
  }

  await recordOutcome(database, { delivery, outcome, now });
}

async function sendTheMessage(
  sending: WebhookSending,
  delivery: HeldDelivery,
  webhook: ReadyWebhook,
): Promise<WebhookOutcome> {
  const { now } = sending;
  const signing: Signing | null =
    webhook.signingSecret === null
      ? null
      : {
          secret: webhook.signingSecret,
          event: delivery.event,
          deliveryId: delivery.id,
          now,
        };
  const answer = await sendWebhook(sending.fetch, {
    kind: webhook.webhookKind,
    url: webhook.url,
    body: delivery.body,
    threadId: delivery.threadId,
    signing,
  });

  return judgeWebhookAnswer(answer, {
    kind: webhook.webhookKind,
    attempts: delivery.attempts,
    now,
  });
}

/**
 * Closes the post a message went to, with the webhook's bot.
 *
 * A bot taken away since the message was written leaves the post open, and
 * says so on the message only: nothing went wrong that needs fixing.
 */
async function closeThePost(
  sending: WebhookSending,
  delivery: HeldDelivery,
  webhook: ReadyWebhook,
): Promise<void> {
  const { database, now } = sending;

  if (webhook.botToken === null || delivery.threadId === null) {
    await recordLeftOpen(database, {
      delivery,
      reason: 'The post was left open: the webhook no longer has a bot to close it with.',
    });
    return;
  }

  const answer = await closeDiscordPost(sending.fetch, {
    token: webhook.botToken,
    threadId: delivery.threadId,
  });
  const outcome = judgeCloseAnswer(answer, { attempts: delivery.attempts, now });

  await recordCloseOutcome(database, { delivery, outcome, now });
}

interface ReadyWebhook {
  readonly kind: 'ready';
  readonly webhookKind: WebhookKind;
  readonly url: string;
  readonly signingSecret: string | null;
  /** A Discord webhook's bot, which closes posts; null when it has none. */
  readonly botToken: string | null;
}

type WebhookReading =
  | ReadyWebhook
  | { readonly kind: 'gone' }
  | { readonly kind: 'unreadable'; readonly reason: string };

/**
 * The webhook, decrypted, or why it cannot be.
 *
 * A key that will not open it is an operator's problem rather than the
 * platform's — `APP_SECRET` missing from the worker, or changed — and the
 * messages wait for it to be put right rather than being given up on.
 */
async function readTheWebhook(sending: WebhookSending, webhookId: string): Promise<WebhookReading> {
  const webhook = await sending.database
    .selectFrom('webhook')
    .select(['kind', 'urlEnc', 'signingSecretEnc', 'botTokenEnc', 'enabled'])
    .where('id', '=', webhookId)
    .executeTakeFirst();

  if (webhook?.enabled !== true) {
    return { kind: 'gone' };
  }

  try {
    return {
      kind: 'ready',
      webhookKind: webhook.kind,
      url: decryptSecret(webhook.urlEnc, sending.appSecret),
      signingSecret:
        webhook.signingSecretEnc === null
          ? null
          : decryptSecret(webhook.signingSecretEnc, sending.appSecret),
      botToken:
        webhook.botTokenEnc === null ? null : decryptSecret(webhook.botTokenEnc, sending.appSecret),
    };
  } catch (error) {
    if (error instanceof DomainError) {
      return {
        kind: 'unreadable',
        reason: `The worker could not read the webhook: ${error.message}`,
      };
    }

    throw error;
  }
}
