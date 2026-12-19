import {
  clip,
  FIRST_BACKOFF_SECONDS,
  MOST_ATTEMPTS,
  readWait,
  secondsAfter,
  type WebhookAnswer,
  type WebhookOutcome,
} from './webhook-answer.js';

/**
 * What to do about Discord's answer to closing a forum post.
 *
 * Closing is the step after a message, done with the webhook's bot rather
 * than the webhook, so its answers mean different things: a 403 is a bot
 * missing a permission somebody can give it, not a webhook that is gone. Pure,
 * as judging a message is, so every answer is a test.
 */

export type CloseOutcome = { readonly kind: 'closed' } | Exclude<WebhookOutcome, { kind: 'sent' }>;

export interface CloseJudging {
  /** How many tries at closing have already failed and counted, not including this one. */
  readonly attempts: number;
  readonly now: Date;
}

/** Discord's code for something asked of a thread that is archived: closed already. */
const THREAD_ARCHIVED = 50_083;

/** Discord's code for a bot that cannot see the channel at all. */
const MISSING_ACCESS = 50_001;

/** Discord's code for a bot that can see the channel but may not do this in it. */
const MISSING_PERMISSIONS = 50_013;

/** What every 403 has in common: the two permissions closing a post needs. */
const PERMISSIONS = 'View Channel and Manage Threads on the forum channel';

export function judgeCloseAnswer(answer: WebhookAnswer, judging: CloseJudging): CloseOutcome {
  const { status, code } = answer;

  // Closed already, by somebody in Discord or by another rule a moment ago, is
  // what was wanted.
  if ((status !== null && status >= 200 && status < 300) || code === THREAD_ARCHIVED) {
    return { kind: 'closed' };
  }

  if (status === 429) {
    return {
      kind: 'retry',
      at: secondsAfter(judging.now, readWait(answer.retryAfterSeconds)),
      counts: false,
      reason: 'Discord asked for a moment before the post could be closed.',
    };
  }

  if (status === null || status >= 500) {
    return failedForNow(status, judging);
  }

  return refused(answer);
}

/** No answer, or Discord having a bad moment: worth trying again, for a while. */
function failedForNow(status: number | null, judging: CloseJudging): CloseOutcome {
  const tries = judging.attempts + 1;
  const what =
    status === null ? 'Discord could not be reached' : `Discord answered ${String(status)}`;

  if (tries >= MOST_ATTEMPTS) {
    return {
      kind: 'failed',
      reason: `${what} when the post was to be closed, ${String(tries)} times in a row, so it was left open.`,
      aboutTheTarget: true,
    };
  }

  return {
    kind: 'retry',
    at: secondsAfter(judging.now, FIRST_BACKOFF_SECONDS * 2 ** judging.attempts),
    counts: true,
    reason: `${what} when the post was to be closed. Trying again shortly.`,
  };
}

/** A 4xx: asking again will not change Discord's mind, so say what will. */
function refused(answer: WebhookAnswer): CloseOutcome {
  const { status } = answer;

  if (status === 401) {
    return {
      kind: 'failed',
      reason:
        "Discord no longer accepts the webhook's bot token, so the post was left open. Reset the token in the Developer Portal and give the webhook the new one.",
      aboutTheTarget: false,
    };
  }

  if (status === 403) {
    return {
      kind: 'failed',
      reason: `${whyForbidden(answer.code)}, so it was left open. Give the bot ${PERMISSIONS}.`,
      aboutTheTarget: true,
    };
  }

  if (status === 404) {
    return {
      kind: 'failed',
      reason: 'Discord could not find the post to close. It may have been deleted.',
      aboutTheTarget: true,
    };
  }

  const words =
    answer.message === null || answer.message.trim() === '' ? '.' : `: ${answer.message}`;

  return {
    kind: 'failed',
    reason: clip(`Discord would not close the post (${String(status)})${words}`),
    aboutTheTarget: true,
  };
}

function whyForbidden(code: number | null): string {
  if (code === MISSING_PERMISSIONS) {
    return 'The bot may not close posts in that forum';
  }

  if (code === MISSING_ACCESS) {
    return 'The bot cannot see that forum';
  }

  return 'Discord would not let the bot close that post';
}
