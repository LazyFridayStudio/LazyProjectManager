/**
 * What to do about Discord's answer to a message.
 *
 * Pure, so every answer Discord can give is a test rather than something found
 * out in production: posted, wait and try again, or give up and say why.
 */

/** What came back, read out of the response. Null status is no answer at all. */
export interface DiscordAnswer {
  readonly status: number | null;
  /** Discord's own error code, from the body, when it sent one. */
  readonly code: number | null;
  /** Discord's own words, from the body, when it sent any. */
  readonly message: string | null;
  /** How long a 429 asked to be left, in seconds, from the body or the header. */
  readonly retryAfterSeconds: number | null;
}

export type DiscordOutcome =
  | { readonly kind: 'sent' }
  | {
      readonly kind: 'retry';
      readonly at: Date;
      /** Whether this counts as a try. Being told to wait is not a failure. */
      readonly counts: boolean;
      readonly reason: string;
    }
  | {
      readonly kind: 'failed';
      readonly reason: string;
      /**
       * Whether it was the post that could not take it, rather than the webhook.
       * A post that is gone is one post; a webhook that is gone is all of them.
       */
      readonly aboutThePost: boolean;
    };

/** Tries before a Discord that keeps failing is given up on. */
export const MOST_ATTEMPTS = 6;

/** The first wait after a failure, doubled each time after. */
const FIRST_BACKOFF_SECONDS = 30;

/** A 429 with no time on it is waited out for this long. */
const DEFAULT_RETRY_AFTER_SECONDS = 5;

/** Nothing Discord says makes a message wait longer than an hour. */
const LONGEST_WAIT_SECONDS = 60 * 60;

/** Discord's code for a webhook that no longer exists. */
const UNKNOWN_WEBHOOK = 10_015;

/** Discord's codes for a post that is archived and locked, or locked. */
const POST_LOCKED = new Set([50_083, 160_005]);

const LONGEST_REASON = 200;

/**
 * Judges one answer.
 *
 * `attempts` is how many tries have already failed and counted, not including
 * this one.
 */
export function judgeDiscordAnswer(
  answer: DiscordAnswer,
  when: { readonly attempts: number; readonly now: Date },
): DiscordOutcome {
  const { status } = answer;

  if (status !== null && status >= 200 && status < 300) {
    return { kind: 'sent' };
  }

  if (status === 429) {
    return {
      kind: 'retry',
      at: secondsAfter(when.now, readWait(answer.retryAfterSeconds)),
      counts: false,
      reason: 'Discord asked for a moment before the next message.',
    };
  }

  if (status === null || status >= 500) {
    return failedForNow(status, when);
  }

  return refused(answer);
}

/** No answer, or Discord having a bad moment: worth trying again, for a while. */
function failedForNow(
  status: number | null,
  when: { readonly attempts: number; readonly now: Date },
): DiscordOutcome {
  const tries = when.attempts + 1;
  const what =
    status === null ? 'Discord could not be reached' : `Discord answered ${String(status)}`;

  if (tries >= MOST_ATTEMPTS) {
    return {
      kind: 'failed',
      reason: `${what}, ${String(tries)} times in a row, so this message was given up on.`,
      aboutThePost: false,
    };
  }

  return {
    kind: 'retry',
    at: secondsAfter(when.now, FIRST_BACKOFF_SECONDS * 2 ** when.attempts),
    counts: true,
    reason: `${what}. Trying again shortly.`,
  };
}

/** A 4xx: Discord said no, and asking again will not change its mind. */
function refused(answer: DiscordAnswer): DiscordOutcome {
  const { status, code } = answer;

  if (status === 401 || (status === 404 && code === UNKNOWN_WEBHOOK)) {
    return {
      kind: 'failed',
      reason:
        'Discord no longer knows this webhook: it was deleted, or its URL was changed. Make a new one and connect it again.',
      aboutThePost: false,
    };
  }

  if (code !== null && POST_LOCKED.has(code)) {
    return {
      kind: 'failed',
      reason: 'That post is locked, so nothing can be posted in it.',
      aboutThePost: true,
    };
  }

  if (status === 403) {
    return {
      kind: 'failed',
      reason:
        'Discord refused the webhook (403). It may no longer be allowed to post in that channel.',
      aboutThePost: false,
    };
  }

  if (status === 404) {
    return {
      kind: 'failed',
      reason: 'Discord could not find that post. It may have been deleted.',
      aboutThePost: true,
    };
  }

  return {
    kind: 'failed',
    reason: clip(
      `Discord refused the message (${String(status)})${answer.message === null ? '.' : `: ${answer.message}`}`,
    ),
    aboutThePost: true,
  };
}

function readWait(seconds: number | null): number {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) {
    return DEFAULT_RETRY_AFTER_SECONDS;
  }

  return Math.min(seconds, LONGEST_WAIT_SECONDS);
}

function secondsAfter(now: Date, seconds: number): Date {
  return new Date(now.getTime() + Math.ceil(seconds * 1000));
}

function clip(text: string): string {
  return text.length > LONGEST_REASON ? `${text.slice(0, LONGEST_REASON - 1)}…` : text;
}
