import { createHmac } from 'node:crypto';

import type { WebhookKind } from '@lpm/shared';
import { z } from 'zod';

import type { WebhookAnswer } from '../../domain/index.js';
import type { FetchLike } from '../scm/forge/github-app.js';

/**
 * Everything this server ever says to a webhook: asking Discord what a webhook
 * is, and sending a message through any kind.
 *
 * The addresses come from `readWebhookAddress`, which rebuilt Discord's on
 * Discord's own host and only took Slack's on `hooks.slack.com`. Redirects are
 * never followed: an address answers for itself, rather than sending a message,
 * and its signature, on somewhere nobody chose.
 */

/** Long enough for a slow platform, short enough that a hung one does not hold the worker. */
export const TIMEOUT_MS = 10_000;

/** The most of an answer's text kept as its reason. */
const LONGEST_ANSWER = 200;

/** The header a JSON webhook's signature is sent in, and the ones it signs over. */
export const SIGNATURE_HEADER = 'X-LPM-Signature';
export const TIMESTAMP_HEADER = 'X-LPM-Timestamp';
export const EVENT_HEADER = 'X-LPM-Event';
export const DELIVERY_HEADER = 'X-LPM-Delivery';

/** Discord's API, pinned to a version, for a webhook address read without one. */
function discordEndpoint(url: string): string {
  return url.replace('https://discord.com/api/webhooks/', 'https://discord.com/api/v10/webhooks/');
}

/** What connecting a Discord webhook keeps about it. */
export interface DiscordWebhookInfo {
  readonly name: string;
  readonly channelId: string;
  readonly guildId: string | null;
}

/** Why a webhook could not be checked, in words for whoever pasted it. */
export class WebhookCheckError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WebhookCheckError';
  }
}

const discordWebhookSchema = z.object({
  name: z.string().nullish(),
  channel_id: z.string(),
  guild_id: z.string().nullish(),
});

/**
 * Asks Discord what a webhook is, which is also how it is proved to work.
 *
 * A GET with the token answers without any other credentials, and it is the
 * cheapest question that a deleted webhook or a mistyped token fails. Slack and
 * JSON webhooks have no such question: they are proved by sending a test.
 */
export async function readDiscordWebhook(
  fetchImpl: FetchLike,
  url: string,
): Promise<DiscordWebhookInfo> {
  let response: Response;

  try {
    response = await fetchImpl(discordEndpoint(url), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new WebhookCheckError(
      'Discord could not be reached to check the webhook. Try again in a moment.',
    );
  }

  if (response.status === 401 || response.status === 403 || response.status === 404) {
    throw new WebhookCheckError(
      "Discord does not know that webhook. Copy its URL again from the channel's Integrations, under Webhooks.",
    );
  }

  if (!response.ok) {
    throw new WebhookCheckError(
      `Discord answered ${String(response.status)} when the webhook was checked. Try again in a moment.`,
    );
  }

  const webhook = discordWebhookSchema.safeParse(await readJson(response));

  if (!webhook.success) {
    throw new WebhookCheckError('Discord answered with something that is not a webhook.');
  }

  return {
    name: webhook.data.name ?? 'Webhook',
    channelId: webhook.data.channel_id,
    guildId: webhook.data.guild_id ?? null,
  };
}

/** How a JSON webhook's message is signed. */
export interface Signing {
  readonly secret: string;
  readonly event: string;
  readonly deliveryId: string;
  readonly now: Date;
}

export interface SendRequest {
  readonly kind: WebhookKind;
  readonly url: string;
  readonly body: Readonly<Record<string, unknown>>;
  /** A Discord post to send in, as Discord's `thread_id`. Slack's goes in the body. */
  readonly threadId: string | null;
  /** A JSON webhook's secret; null for one made before it had one, which is then unsigned. */
  readonly signing: Signing | null;
}

/**
 * Sends one message, and says what came back.
 *
 * Never throws for the platform's sake. No answer at all comes back as a null
 * status, so what to do about it is decided in one place, `judgeWebhookAnswer`.
 */
export async function sendWebhook(
  fetchImpl: FetchLike,
  request: SendRequest,
): Promise<WebhookAnswer> {
  const body = JSON.stringify(request.body);

  try {
    const response = await fetchImpl(addressFor(request), {
      method: 'POST',
      headers: headersFor(request, body),
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    return request.kind === 'discord'
      ? await readDiscordAnswer(response)
      : await readTextAnswer(response);
  } catch {
    return { status: null, code: null, message: null, retryAfterSeconds: null };
  }
}

function addressFor(request: SendRequest): string {
  if (request.kind !== 'discord') {
    return request.url;
  }

  const thread =
    request.threadId === null ? '' : `&thread_id=${encodeURIComponent(request.threadId)}`;

  return `${discordEndpoint(request.url)}?wait=true${thread}`;
}

function headersFor(request: SendRequest, body: string): Record<string, string> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };

  if (request.kind !== 'json') {
    return headers;
  }

  headers['user-agent'] = 'LazyProjectManager-Webhooks';

  if (request.signing === null) {
    return headers;
  }

  const timestamp = String(Math.floor(request.signing.now.getTime() / 1000));

  headers[EVENT_HEADER] = request.signing.event;
  headers[DELIVERY_HEADER] = request.signing.deliveryId;
  headers[TIMESTAMP_HEADER] = timestamp;
  headers[SIGNATURE_HEADER] = signBody(request.signing.secret, timestamp, body);

  return headers;
}

/**
 * The signature a JSON webhook's receiver checks: an HMAC-SHA256, with the
 * webhook's secret, of the timestamp, a dot and the body exactly as sent.
 *
 * The timestamp is signed with it so a message cannot be sent again later and
 * still pass; a receiver that cares refuses one more than five minutes old.
 */
export function signBody(secret: string, timestamp: string, body: string): string {
  return `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;
}

const discordErrorSchema = z.object({
  code: z.number().optional(),
  message: z.string().optional(),
  retry_after: z.number().optional(),
});

/** Discord's answer: its status, and its own code, words and wait from the body. */
export async function readDiscordAnswer(response: Response): Promise<WebhookAnswer> {
  const parsed = discordErrorSchema.safeParse(await readJson(response));
  const body = parsed.success ? parsed.data : {};

  return {
    status: response.status,
    code: body.code ?? null,
    message: body.message ?? null,
    retryAfterSeconds: body.retry_after ?? readSeconds(response.headers.get('retry-after')),
  };
}

/** Slack answers in a word, `ok` or what was wrong; a JSON receiver in whatever it likes. */
async function readTextAnswer(response: Response): Promise<WebhookAnswer> {
  const text = await readText(response);

  return {
    status: response.status,
    code: null,
    message: text === '' ? null : text.slice(0, LONGEST_ANSWER),
    retryAfterSeconds: readSeconds(response.headers.get('retry-after')),
  };
}

/** A body that is not JSON is no body, rather than a reason to throw. */
export async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function readText(response: Response): Promise<string> {
  try {
    return (await response.text()).trim();
  } catch {
    return '';
  }
}

function readSeconds(header: string | null): number | null {
  const seconds = header === null ? Number.NaN : Number(header);

  return Number.isFinite(seconds) ? seconds : null;
}
