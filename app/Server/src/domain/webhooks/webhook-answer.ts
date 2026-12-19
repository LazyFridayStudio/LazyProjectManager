import type { WebhookKind } from '@lpm/shared';

/**
 * What to do about the answer to a message a webhook sent.
 *
 * Pure, so every answer Discord, Slack or a JSON receiver can give is a test
 * rather than something found out in production: sent, wait and try again, or
 * give up and say why.
 */

/** What came back, read out of the response. Null status is no answer at all. */
export interface WebhookAnswer {
  readonly status: number | null;
  /** Discord's own error code, from the body, when it sent one. */
  readonly code: number | null;
  /** The platform's own words: Discord's message, or the text Slack answers with. */
  readonly message: string | null;
  /** How long a 429 asked to be left, in seconds, from the body or the header. */
  readonly retryAfterSeconds: number | null;
}

export type WebhookOutcome =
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
       * Whether it was about where it was going rather than the webhook. A post
       * that is gone is one post; a webhook that is gone is everything it sends.
       */
      readonly aboutTheTarget: boolean;
    };

export interface Judging {
  readonly kind: WebhookKind;
  /** How many tries have already failed and counted, not including this one. */
  readonly attempts: number;
  readonly now: Date;
}

/** Tries before a webhook that keeps failing is given up on. */
export const MOST_ATTEMPTS = 6;

/** The first wait after a failure, doubled each time after. */
export const FIRST_BACKOFF_SECONDS = 30;

/** A 429 with no time on it is waited out for this long. */
const DEFAULT_RETRY_AFTER_SECONDS = 5;

/** Nothing a platform says makes a message wait longer than an hour. */
const LONGEST_WAIT_SECONDS = 60 * 60;

/** Discord's code for a webhook that no longer exists. */
const UNKNOWN_WEBHOOK = 10_015;

/** Discord's codes for a post that is archived and locked, or locked. */
const POST_LOCKED = new Set([50_083, 160_005]);

/**
 * What Slack answers when the webhook itself will not take anything any more.
 *
 * Its documentation lists these as errors not to retry without changing
 * something, and every one of them is about the webhook or its channel rather
 * than the message.
 */
const SLACK_WEBHOOK_GONE = new Set([
  'no_service',
  'invalid_token',
  'no_team',
  'team_disabled',
  'channel_not_found',
  'channel_is_archived',
  'action_prohibited',
  'posting_to_general_channel_denied',
  'no_active_hooks',
]);

const LONGEST_REASON = 200;

const PLATFORM_NAMES: Readonly<Record<WebhookKind, string>> = {
  discord: 'Discord',
  slack: 'Slack',
  json: 'The webhook',
};

/** Judges one answer. */
export function judgeWebhookAnswer(answer: WebhookAnswer, judging: Judging): WebhookOutcome {
  const { status } = answer;

  if (status !== null && status >= 200 && status < 300) {
    return { kind: 'sent' };
  }

  if (status === 429) {
    return {
      kind: 'retry',
      at: secondsAfter(judging.now, readWait(answer.retryAfterSeconds)),
      counts: false,
      reason: `${PLATFORM_NAMES[judging.kind]} asked for a moment before the next message.`,
    };
  }

  if (status === null || status >= 500) {
    return failedForNow(status, judging);
  }

  if (judging.kind === 'discord') {
    return refusedByDiscord(answer);
  }

  return judging.kind === 'slack' ? refusedBySlack(answer) : refusedByJson(answer);
}

/** No answer, or a platform having a bad moment: worth trying again, for a while. */
function failedForNow(status: number | null, judging: Judging): WebhookOutcome {
  const tries = judging.attempts + 1;
  const name = PLATFORM_NAMES[judging.kind];
  const what =
    status === null ? `${name} could not be reached` : `${name} answered ${String(status)}`;

  if (tries >= MOST_ATTEMPTS) {
    return {
      kind: 'failed',
      reason: `${what}, ${String(tries)} times in a row, so this message was given up on.`,
      aboutTheTarget: false,
    };
  }

  return {
    kind: 'retry',
    at: secondsAfter(judging.now, FIRST_BACKOFF_SECONDS * 2 ** judging.attempts),
    counts: true,
    reason: `${what}. Trying again shortly.`,
  };
}

/** A 4xx from Discord: it said no, and asking again will not change its mind. */
function refusedByDiscord(answer: WebhookAnswer): WebhookOutcome {
  const { status, code } = answer;

  if (status === 401 || (status === 404 && code === UNKNOWN_WEBHOOK)) {
    return webhookGone(
      'Discord no longer knows this webhook: it was deleted, or its URL was changed. Make a new one and give this webhook its URL.',
    );
  }

  if (code !== null && POST_LOCKED.has(code)) {
    return postRefused('That post is locked, so nothing can be posted in it.');
  }

  if (status === 403) {
    return webhookGone(
      'Discord refused the webhook (403). It may no longer be allowed to post in that channel.',
    );
  }

  if (status === 404) {
    return postRefused('Discord could not find that post. It may have been deleted.');
  }

  return postRefused(saidNo('Discord', answer));
}

/** A 4xx from Slack, which answers in a word rather than a code. */
function refusedBySlack(answer: WebhookAnswer): WebhookOutcome {
  const word = answer.message?.trim() ?? '';

  if (SLACK_WEBHOOK_GONE.has(word) || answer.status === 401 || answer.status === 410) {
    return webhookGone(
      clip(
        `Slack no longer takes messages from this webhook (${word === '' ? String(answer.status) : word}). Make a new one and give this webhook its URL.`,
      ),
    );
  }

  if (word.includes('thread')) {
    return postRefused(`Slack would not reply in that thread (${word}).`);
  }

  if (answer.status === 403 || answer.status === 404) {
    return webhookGone(
      `Slack refused the webhook (${String(answer.status)}). Make a new one and give this webhook its URL.`,
    );
  }

  return postRefused(saidNo('Slack', answer));
}

/** A 4xx from anything else: an address that is gone, or a receiver that said no. */
function refusedByJson(answer: WebhookAnswer): WebhookOutcome {
  const { status } = answer;

  if (status === 401 || status === 403 || status === 404 || status === 410) {
    return webhookGone(
      `The webhook's address answered ${String(status)}. Check it is still the right address, and that it accepts the signature.`,
    );
  }

  return postRefused(saidNo('The webhook', answer));
}

function webhookGone(reason: string): WebhookOutcome {
  return { kind: 'failed', reason, aboutTheTarget: false };
}

function postRefused(reason: string): WebhookOutcome {
  return { kind: 'failed', reason, aboutTheTarget: true };
}

function saidNo(name: string, answer: WebhookAnswer): string {
  const words =
    answer.message === null || answer.message.trim() === '' ? '.' : `: ${answer.message}`;

  return clip(`${name} refused the message (${String(answer.status)})${words}`);
}

/** How long a 429 is waited out: as long as it asked, within reason. */
export function readWait(seconds: number | null): number {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) {
    return DEFAULT_RETRY_AFTER_SECONDS;
  }

  return Math.min(seconds, LONGEST_WAIT_SECONDS);
}

export function secondsAfter(now: Date, seconds: number): Date {
  return new Date(now.getTime() + Math.ceil(seconds * 1000));
}

/** A reason cut to the length a webhook's failure is shown at. */
export function clip(text: string): string {
  return text.length > LONGEST_REASON ? `${text.slice(0, LONGEST_REASON - 1)}…` : text;
}
