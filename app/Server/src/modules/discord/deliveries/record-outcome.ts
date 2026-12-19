import type { Database } from '@lpm/database';

import type { DiscordOutcome } from '../../../domain/index.js';

/** One message to one post, taken by a worker to send. */
export interface HeldDelivery {
  readonly id: string;
  readonly projectId: string;
  readonly threadId: string;
  readonly postUrl: string;
  readonly content: string;
  readonly attempts: number;
}

/** How long messages wait for a worker that cannot read the webhook to be given its key. */
const KEY_WAIT_MS = 5 * 60 * 1000;

interface Outcome {
  readonly delivery: HeldDelivery;
  readonly outcome: DiscordOutcome;
  readonly now: Date;
}

/**
 * Writes down what came of one message.
 *
 * Sent, and the project's setting stops showing whatever failed last: the
 * failure shown is the current state, as the repository's sync failure is,
 * not a scar. Told to wait, and every message the project has waiting waits
 * too, because Discord limits a webhook rather than one post. Failed, and the
 * reason goes on the setting, where somebody will see it.
 */
export async function recordOutcome(
  database: Database,
  { delivery, outcome, now }: Outcome,
): Promise<void> {
  if (outcome.kind === 'sent') {
    await database.transaction().execute(async (transaction) => {
      await transaction
        .updateTable('discordDelivery')
        .set({ state: 'sent', sentAt: now, failure: null })
        .where('id', '=', delivery.id)
        .execute();
      await transaction
        .updateTable('discordWebhook')
        .set({ lastPostedAt: now, failedAt: null, failure: null, failedPostUrl: null })
        .where('projectId', '=', delivery.projectId)
        .execute();
    });
    return;
  }

  if (outcome.kind === 'failed') {
    await recordFailure(database, {
      delivery,
      now,
      reason: outcome.reason,
      postUrl: outcome.aboutThePost ? delivery.postUrl : null,
    });
    return;
  }

  await database
    .updateTable('discordDelivery')
    .set({
      nextAttemptAt: outcome.at,
      attempts: delivery.attempts + (outcome.counts ? 1 : 0),
      failure: outcome.reason,
    })
    .where('id', '=', delivery.id)
    .execute();

  if (!outcome.counts) {
    await database
      .updateTable('discordDelivery')
      .set({ nextAttemptAt: outcome.at })
      .where('projectId', '=', delivery.projectId)
      .where('state', '=', 'pending')
      .where('nextAttemptAt', '<', outcome.at)
      .execute();
  }
}

interface Failure {
  readonly delivery: HeldDelivery;
  readonly now: Date;
  readonly reason: string;
  /** The post it was for, when it was the post that could not take it. */
  readonly postUrl?: string | null;
}

/** A message given up on, and said so where somebody will see it. */
export async function recordFailure(
  database: Database,
  { delivery, now, reason, postUrl = null }: Failure,
): Promise<void> {
  await database.transaction().execute(async (transaction) => {
    await transaction
      .updateTable('discordDelivery')
      .set({ state: 'failed', attempts: delivery.attempts + 1, failure: reason })
      .where('id', '=', delivery.id)
      .execute();
    await transaction
      .updateTable('discordWebhook')
      .set({ failedAt: now, failure: reason, failedPostUrl: postUrl })
      .where('projectId', '=', delivery.projectId)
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
      .updateTable('discordDelivery')
      .set({ nextAttemptAt: new Date(now.getTime() + KEY_WAIT_MS), failure: reason })
      .where('id', '=', delivery.id)
      .execute();
    await transaction
      .updateTable('discordWebhook')
      .set({ failedAt: now, failure: reason, failedPostUrl: null })
      .where('projectId', '=', delivery.projectId)
      .execute();
  });
}
