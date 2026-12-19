import { sql, type Database } from '@lpm/database';
import { readDiscordWebhook, type DiscordWebhookAddress } from '@lpm/shared';

import { DomainError, judgeDiscordAnswer, type DiscordOutcome } from '../../../domain/index.js';
import { decryptSecret } from '../../../security/secret-box.js';
import type { FetchLike } from '../../scm/forge/github-app.js';
import { postInThread } from '../discord-client.js';
import {
  recordFailure,
  recordOutcome,
  waitForTheKey,
  type HeldDelivery,
} from './record-outcome.js';

/** How many messages one pass sends at most, so a backlog shares the worker. */
const MOST_PER_PASS = 10;

/**
 * How long a message is held by the worker that took it.
 *
 * Longer than the slowest Discord answer, so two workers never send the same
 * one. A worker that dies holding one lets it go when this runs out.
 */
const HOLD_MS = 2 * 60 * 1000;

export interface DiscordSending {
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
 * Each post hears in the order its cards were finished: a message waits while
 * an older one to the same post has not gone, however long Discord holds that
 * one up. What Discord answered is decided by `judgeDiscordAnswer`, and written
 * down on the message and, when it is a failure worth telling somebody about,
 * on the project's Discord setting.
 */
export async function sendDueDiscordPosts(sending: DiscordSending): Promise<number> {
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
 * its own, rather than by keeping a row locked while Discord is asked: a slow
 * Discord would otherwise hold one of the worker's few connections for as long
 * as it took.
 */
async function holdNextDue(database: Database, now: Date): Promise<HeldDelivery | undefined> {
  return database.transaction().execute(async (transaction) => {
    const due = await transaction
      .selectFrom('discordDelivery as delivery')
      .select([
        'delivery.id',
        'delivery.projectId',
        'delivery.threadId',
        'delivery.postUrl',
        'delivery.content',
        'delivery.attempts',
      ])
      .where('delivery.state', '=', 'pending')
      .where('delivery.nextAttemptAt', '<=', now)
      .where((outer) =>
        outer.not(
          outer.exists(
            outer
              .selectFrom('discordDelivery as earlier')
              .select('earlier.id')
              .whereRef('earlier.projectId', '=', 'delivery.projectId')
              .whereRef('earlier.threadId', '=', 'delivery.threadId')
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

    if (due !== undefined) {
      await transaction
        .updateTable('discordDelivery')
        .set({ nextAttemptAt: new Date(now.getTime() + HOLD_MS) })
        .where('id', '=', due.id)
        .execute();
    }

    return due;
  });
}

async function deliver(sending: DiscordSending, delivery: HeldDelivery): Promise<void> {
  const { database, now } = sending;
  const webhook = await readTheWebhook(sending, delivery.projectId);

  if (webhook.kind === 'gone') {
    await recordFailure(database, {
      delivery,
      now,
      reason: 'The project is no longer connected to a Discord webhook.',
    });
    return;
  }

  if (webhook.kind === 'unreadable') {
    await waitForTheKey(database, { delivery, now, reason: webhook.reason });
    return;
  }

  const answer = await postInThread(sending.fetch, {
    address: webhook.address,
    threadId: delivery.threadId,
    content: delivery.content,
  });
  const outcome: DiscordOutcome = judgeDiscordAnswer(answer, {
    attempts: delivery.attempts,
    now,
  });

  await recordOutcome(database, { delivery, outcome, now });
}

type WebhookReading =
  | { readonly kind: 'ready'; readonly address: DiscordWebhookAddress }
  | { readonly kind: 'gone' }
  | { readonly kind: 'unreadable'; readonly reason: string };

/**
 * The webhook, decrypted, or why it cannot be.
 *
 * A key that will not open it is an operator's problem rather than Discord's —
 * `APP_SECRET` missing from the worker, or changed — and the messages wait for
 * it to be put right rather than being given up on.
 */
async function readTheWebhook(sending: DiscordSending, projectId: string): Promise<WebhookReading> {
  const webhook = await sending.database
    .selectFrom('discordWebhook')
    .select('webhookUrlEnc')
    .where('projectId', '=', projectId)
    .executeTakeFirst();

  if (webhook === undefined) {
    return { kind: 'gone' };
  }

  try {
    const address = readDiscordWebhook(decryptSecret(webhook.webhookUrlEnc, sending.appSecret));

    return address === null
      ? { kind: 'unreadable', reason: 'The webhook kept for this project is not one Discord gave.' }
      : { kind: 'ready', address };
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
