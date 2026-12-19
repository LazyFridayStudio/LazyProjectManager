import type { DiscordWebhookAddress } from '@lpm/shared';
import { z } from 'zod';

import type { DiscordAnswer } from '../../domain/index.js';
import type { FetchLike } from '../scm/forge/github-app.js';

/**
 * The two things this server ever asks Discord: what a webhook is, and to post
 * a message in a post through it.
 *
 * The address is always built here, on Discord's own host, from the id and token
 * read out of what was pasted. Whatever host the paste said, a message only ever
 * goes to Discord.
 */
const DISCORD_API = 'https://discord.com/api/v10';

/** Long enough for a slow Discord, short enough that a hung one does not hold the worker. */
const TIMEOUT_MS = 10_000;

/** A webhook's address on Discord's own host. Holds the token, so it is never logged. */
function webhookEndpoint(address: DiscordWebhookAddress): string {
  return `${DISCORD_API}/webhooks/${address.webhookId}/${encodeURIComponent(address.token)}`;
}

/** What connecting a webhook keeps about it. */
export interface WebhookInfo {
  readonly name: string;
  readonly channelId: string;
  readonly guildId: string | null;
}

/** Why a webhook could not be connected, in words for whoever pasted it. */
export class DiscordWebhookError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DiscordWebhookError';
  }
}

const webhookSchema = z.object({
  name: z.string().nullish(),
  channel_id: z.string(),
  guild_id: z.string().nullish(),
});

/**
 * Asks Discord what a webhook is, which is also how it is proved to work.
 *
 * A GET with the token answers without any other credentials, and it is the
 * cheapest question that a deleted webhook or a mistyped token fails.
 */
export async function readWebhook(
  fetchImpl: FetchLike,
  address: DiscordWebhookAddress,
): Promise<WebhookInfo> {
  let response: Response;

  try {
    response = await fetchImpl(webhookEndpoint(address), {
      method: 'GET',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new DiscordWebhookError(
      'Discord could not be reached to check the webhook. Try again in a moment.',
    );
  }

  if (response.status === 401 || response.status === 403 || response.status === 404) {
    throw new DiscordWebhookError(
      "Discord does not know that webhook. Copy its URL again from the channel's Integrations, under Webhooks.",
    );
  }

  if (!response.ok) {
    throw new DiscordWebhookError(
      `Discord answered ${String(response.status)} when the webhook was checked. Try again in a moment.`,
    );
  }

  const webhook = webhookSchema.safeParse(await readJson(response));

  if (!webhook.success) {
    throw new DiscordWebhookError('Discord answered with something that is not a webhook.');
  }

  return {
    name: webhook.data.name ?? 'Webhook',
    channelId: webhook.data.channel_id,
    guildId: webhook.data.guild_id ?? null,
  };
}

export interface PostRequest {
  readonly address: DiscordWebhookAddress;
  /** The forum post, which Discord takes as a thread and reopens if it was closed. */
  readonly threadId: string;
  readonly content: string;
}

/**
 * Posts one message in one post, and says what Discord answered.
 *
 * Nobody is pinged, whatever the words say: `allowed_mentions` is empty, so a
 * title with `@everyone` in it is just text. The webhook's own name and picture
 * are used, as whoever made it in Discord chose them.
 *
 * Never throws for Discord's sake. No answer at all comes back as a null status,
 * so what to do about it is decided in one place, `judgeDiscordAnswer`.
 */
export async function postInThread(
  fetchImpl: FetchLike,
  request: PostRequest,
): Promise<DiscordAnswer> {
  const url = `${webhookEndpoint(request.address)}?wait=true&thread_id=${encodeURIComponent(request.threadId)}`;

  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: request.content, allowed_mentions: { parse: [] } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    return await readAnswer(response);
  } catch {
    return { status: null, code: null, message: null, retryAfterSeconds: null };
  }
}

const errorSchema = z.object({
  code: z.number().optional(),
  message: z.string().optional(),
  retry_after: z.number().optional(),
});

async function readAnswer(response: Response): Promise<DiscordAnswer> {
  const parsed = errorSchema.safeParse(await readJson(response));
  const body = parsed.success ? parsed.data : {};

  return {
    status: response.status,
    code: body.code ?? null,
    message: body.message ?? null,
    retryAfterSeconds: body.retry_after ?? readSeconds(response.headers.get('retry-after')),
  };
}

/** A body that is not JSON is no body, rather than a reason to throw. */
async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function readSeconds(header: string | null): number | null {
  const seconds = header === null ? Number.NaN : Number(header);

  return Number.isFinite(seconds) ? seconds : null;
}
