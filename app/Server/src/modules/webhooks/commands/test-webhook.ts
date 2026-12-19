import { randomUUID } from 'node:crypto';

import type { Database } from '@lpm/database';
import {
  createCommandSuccess,
  describeWebhookKind,
  testWebhookCommand,
  type CommandSuccess,
  type WebhookKind,
} from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand, type CommandTransaction } from '../../../cqrs/execute-command.js';
import {
  judgeWebhookAnswer,
  WebhookRefusedError,
  type WebhookAnswer,
  type WebhookOutcome,
} from '../../../domain/index.js';
import { decryptSecret } from '../../../security/secret-box.js';
import { authoriseWithinProject } from '../../projects/project-access.js';
import { findWebhook } from '../webhook-access.js';
import { sendWebhook } from '../webhook-client.js';

/** What a test says. Nothing anybody typed is in it, so there is nothing to escape. */
const TEST_TEXT =
  '👋 A test from LazyProjectManager: this webhook works. The cards its rules pick will be told about here.';

/**
 * Sends a test message through a webhook, now, to its channel, and answers
 * once the platform has.
 *
 * It is the only way a Slack or JSON webhook is proved, so a refusal is the
 * answer rather than a failure: it comes back on the spot, in the platform's
 * words, and is also kept as the webhook's last failure, as a real message's
 * would be. A message that went clears it.
 *
 * Sent whether or not the webhook is switched on, since finding out whether it
 * works before switching it on is the point.
 */
export const testWebhookHandler = defineCommandHandler({
  definition: testWebhookCommand,

  async execute(input, context): Promise<CommandSuccess> {
    const place = await findWebhook(context, testWebhookCommand.name, input.webhookId);
    const actor = await authoriseWithinProject({
      context,
      handlerName: testWebhookCommand.name,
      projectId: place.projectId,
      action: 'webhook.manage',
    });

    const webhook = await readTestedWebhook(context.database, place.webhookId);
    const now = new Date();
    const { APP_SECRET } = context.environment;
    const signingSecret =
      webhook.signingSecretEnc === null
        ? null
        : decryptSecret(webhook.signingSecretEnc, APP_SECRET);
    const deliveryId = randomUUID();

    const answer = await sendWebhook(context.fetch, {
      kind: webhook.kind,
      url: decryptSecret(webhook.urlEnc, APP_SECRET),
      threadId: null,
      body: testBody(webhook, now),
      signing:
        signingSecret === null
          ? null
          : { secret: signingSecret, event: 'webhook.test', deliveryId, now },
    });
    const outcome = judgeWebhookAnswer(answer, { kind: webhook.kind, attempts: 0, now });
    const failure =
      outcome.kind === 'sent' ? null : describeTestFailure(webhook.kind, answer, outcome);

    await executeCommand({
      database: context.database,
      commandName: testWebhookCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: (transaction) => recordTest(transaction, { webhook, failure, now }),
    });

    if (failure !== null) {
      throw new WebhookRefusedError(failure, 'webhookId');
    }

    return createCommandSuccess(webhook.id);
  },
});

interface TestedWebhook {
  readonly id: string;
  readonly accountId: string;
  readonly name: string;
  readonly kind: WebhookKind;
  readonly urlEnc: string;
  readonly signingSecretEnc: string | null;
  readonly projectId: string;
  readonly projectName: string;
  readonly projectSlug: string;
}

async function readTestedWebhook(database: Database, webhookId: string): Promise<TestedWebhook> {
  return database
    .selectFrom('webhook')
    .innerJoin('project', 'project.id', 'webhook.projectId')
    .select([
      'webhook.id',
      'webhook.accountId',
      'webhook.name',
      'webhook.kind',
      'webhook.urlEnc',
      'webhook.signingSecretEnc',
      'project.id as projectId',
      'project.name as projectName',
      'project.slug as projectSlug',
    ])
    .where('webhook.id', '=', webhookId)
    .executeTakeFirstOrThrow();
}

/** What came of the test, on the webhook, as a real message's outcome would be. */
async function recordTest(
  transaction: CommandTransaction,
  { webhook, failure, now }: { webhook: TestedWebhook; failure: string | null; now: Date },
): Promise<void> {
  await transaction.database
    .updateTable('webhook')
    .set(
      failure === null
        ? { lastSentAt: now, failedAt: null, failure: null, failedTarget: null }
        : { failedAt: now, failure, failedTarget: null },
    )
    .where('id', '=', webhook.id)
    .execute();

  transaction.appendEvent({
    accountId: webhook.accountId,
    aggregateType: 'project',
    aggregateId: webhook.projectId,
    name: 'webhooks.tested',
    payload: { projectId: webhook.projectId, webhookId: webhook.id, sent: failure === null },
  });
}

function testBody(webhook: TestedWebhook, now: Date): Record<string, unknown> {
  if (webhook.kind === 'discord') {
    return { content: TEST_TEXT, allowed_mentions: { parse: [] } };
  }

  if (webhook.kind === 'slack') {
    return { text: TEST_TEXT, unfurl_links: false, unfurl_media: false };
  }

  return {
    event: 'webhook.test',
    occurredAt: now.toISOString(),
    project: { id: webhook.projectId, name: webhook.projectName, slug: webhook.projectSlug },
    webhook: { id: webhook.id, name: webhook.name },
    text: TEST_TEXT,
  };
}

/**
 * Why a test did not go, in words for whoever pressed it.
 *
 * A refusal says what the platform said. Being asked to wait, or no answer at
 * all, is something a real message would be tried again for, so a test says to
 * try again rather than that it failed for good.
 */
function describeTestFailure(
  kind: WebhookKind,
  answer: WebhookAnswer,
  outcome: Exclude<WebhookOutcome, { kind: 'sent' }>,
): string {
  if (outcome.kind === 'failed') {
    return outcome.reason;
  }

  const name = kind === 'json' ? 'The webhook' : describeWebhookKind(kind);

  if (answer.status === 429) {
    return `${name} asked for a moment before the next message. Try the test again shortly.`;
  }

  return answer.status === null
    ? `${name} could not be reached. Try the test again shortly.`
    : `${name} answered ${String(answer.status)}. Try the test again shortly.`;
}
