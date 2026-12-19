import type { Database } from '@lpm/database';

import type { WebhookOutcome } from '../../../domain/index.js';

/** One message through one webhook, taken by a worker to send. */
export interface HeldDelivery {
  readonly id: string;
  readonly webhookId: string;
  readonly domainEventId: string;
  readonly event: string;
  /** `channel`, or the URL of the post it replies in. */
  readonly target: string;
  readonly threadId: string | null;
  readonly body: Record<string, unknown>;
  readonly attempts: number;
}

/** How long messages wait for a worker that cannot read the webhook to be given its key. */
const KEY_WAIT_MS = 5 * 60 * 1000;

interface Outcome {
  readonly delivery: HeldDelivery;
  readonly outcome: WebhookOutcome;
  readonly now: Date;
}

/**
 * Writes down what came of one message.
 *
 * Sent, and the webhook stops showing whatever failed last: the failure shown
 * is the current state, as the repository's sync failure is, not a scar. Told
 * to wait, and everything the webhook has waiting waits too, because a platform
 * limits a webhook rather than one post. Failed, and the reason goes on the
 * webhook, where somebody will see it.
 */
export async function recordOutcome(
  database: Database,
  { delivery, outcome, now }: Outcome,
): Promise<void> {
  if (outcome.kind === 'sent') {
    await database.transaction().execute(async (transaction) => {
      await transaction
        .updateTable('webhookDelivery')
        .set({ state: 'sent', sentAt: now, failure: null })
        .where('id', '=', delivery.id)
        .execute();
      await transaction
        .updateTable('webhook')
        .set({ lastSentAt: now, failedAt: null, failure: null, failedTarget: null })
        .where('id', '=', delivery.webhookId)
        .execute();
    });
    return;
  }

  if (outcome.kind === 'failed') {
    await recordFailure(database, {
      delivery,
      now,
      reason: outcome.reason,
      target: outcome.aboutTheTarget ? delivery.target : null,
    });
    return;
  }

  await database
    .updateTable('webhookDelivery')
    .set({
      nextAttemptAt: outcome.at,
      attempts: delivery.attempts + (outcome.counts ? 1 : 0),
      failure: outcome.reason,
    })
    .where('id', '=', delivery.id)
    .execute();

  if (!outcome.counts) {
    await database
      .updateTable('webhookDelivery')
      .set({ nextAttemptAt: outcome.at })
      .where('webhookId', '=', delivery.webhookId)
      .where('state', '=', 'pending')
      .where('nextAttemptAt', '<', outcome.at)
      .execute();
  }
}

interface Failure {
  readonly delivery: HeldDelivery;
  readonly now: Date;
  readonly reason: string;
  /** Where it was going, when it was there that could not take it. */
  readonly target?: string | null;
}

/** A message given up on, and said so where somebody will see it. */
export async function recordFailure(
  database: Database,
  { delivery, now, reason, target = null }: Failure,
): Promise<void> {
  await database.transaction().execute(async (transaction) => {
    await transaction
      .updateTable('webhookDelivery')
      .set({ state: 'failed', attempts: delivery.attempts + 1, failure: reason })
      .where('id', '=', delivery.id)
      .execute();
    await transaction
      .updateTable('webhook')
      .set({ failedAt: now, failure: reason, failedTarget: target })
      .where('id', '=', delivery.webhookId)
      .execute();
  });
}

/**
 * A worker that cannot open the webhook: the message waits, and says why.
 *
 * Not a try, and never given up on. The fix is an operator putting the key
 * back, and the messages should still go when they do.
 */
export async function waitForTheKey(
  database: Database,
  { delivery, now, reason }: Failure,
): Promise<void> {
  await database.transaction().execute(async (transaction) => {
    await transaction
      .updateTable('webhookDelivery')
      .set({ nextAttemptAt: new Date(now.getTime() + KEY_WAIT_MS), failure: reason })
      .where('id', '=', delivery.id)
      .execute();
    await transaction
      .updateTable('webhook')
      .set({ failedAt: now, failure: reason, failedTarget: null })
      .where('id', '=', delivery.webhookId)
      .execute();
  });
}
