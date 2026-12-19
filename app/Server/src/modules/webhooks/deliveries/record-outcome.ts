import type { Database } from '@lpm/database';

import type { CloseOutcome, WebhookOutcome } from '../../../domain/index.js';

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
  /** Tries at the step it is on: the message, or once that went, closing the post. */
  readonly attempts: number;
  /** Whether the post is closed after the message. */
  readonly closePost: boolean;
  /** When the message went, for one still waiting to close its post; otherwise null. */
  readonly sentAt: Date | null;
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

/**
 * A message that went, and whose post is closed next.
 *
 * Written down before the post is closed, so however closing goes, the message
 * is never sent again. The tries start again at nought, for closing.
 */
export async function recordSentBeforeClosing(
  database: Database,
  { delivery, now }: { readonly delivery: HeldDelivery; readonly now: Date },
): Promise<void> {
  await database.transaction().execute(async (transaction) => {
    await transaction
      .updateTable('webhookDelivery')
      .set({ sentAt: now, attempts: 0, failure: null })
      .where('id', '=', delivery.id)
      .execute();
    await transaction
      .updateTable('webhook')
      .set({ lastSentAt: now, failedAt: null, failure: null, failedTarget: null })
      .where('id', '=', delivery.webhookId)
      .execute();
  });
}

interface CloseRecord {
  readonly delivery: HeldDelivery;
  readonly outcome: CloseOutcome;
  readonly now: Date;
}

/**
 * Writes down what came of closing a post.
 *
 * Closed, and the delivery is done. Told to wait, or Discord having a bad
 * moment, and closing is tried again later, by itself: Discord limits closing
 * one post at a time, so nothing else the webhook has waiting is held up.
 * Refused, and the reason goes on the webhook, saying what to fix; the message
 * stays sent.
 */
export async function recordCloseOutcome(
  database: Database,
  { delivery, outcome, now }: CloseRecord,
): Promise<void> {
  if (outcome.kind === 'closed') {
    await database.transaction().execute(async (transaction) => {
      await transaction
        .updateTable('webhookDelivery')
        .set({ state: 'sent', closedAt: now, failure: null })
        .where('id', '=', delivery.id)
        .execute();
      await transaction
        .updateTable('webhook')
        .set({ failedAt: null, failure: null, failedTarget: null })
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
}

/**
 * A post that was to be closed and now cannot be, because the webhook's bot was
 * taken away after the message was written. The message went, and that is all:
 * nothing went wrong that anybody needs telling about.
 */
export async function recordLeftOpen(
  database: Database,
  { delivery, reason }: { readonly delivery: HeldDelivery; readonly reason: string },
): Promise<void> {
  await database
    .updateTable('webhookDelivery')
    .set({ state: 'sent', failure: reason })
    .where('id', '=', delivery.id)
    .execute();
}
