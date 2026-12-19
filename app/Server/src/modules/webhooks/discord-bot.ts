import { z } from 'zod';

import type { WebhookAnswer } from '../../domain/index.js';
import type { FetchLike } from '../scm/forge/github-app.js';
import { readDiscordAnswer, readJson, TIMEOUT_MS, WebhookCheckError } from './webhook-client.js';

/**
 * Everything this server asks of a Discord bot: who it is, whether it can see
 * the webhook's channel, and closing a forum post.
 *
 * A webhook can post in a forum post but has no permissions of its own, so it
 * cannot close one. A bot can, with Manage Threads, and a Discord webhook that
 * is to close posts is given one. Every address here is built on Discord's own
 * host from ids Discord gave, and redirects are never followed.
 */

const DISCORD_API = 'https://discord.com/api/v10';

/** Discord asks every bot to say what it is, in this shape. */
const USER_AGENT = 'DiscordBot (https://github.com/LazyFridayStudio/LazyProjectManager, 1)';

/** What Discord's audit log says closed a post, so a moderator can tell. */
const CLOSE_REASON = 'LazyProjectManager: everything this post asked for is done';

/** What checking a bot keeps about it. */
export interface DiscordBotInfo {
  readonly name: string;
}

const discordUserSchema = z.object({
  username: z.string(),
  bot: z.boolean().optional(),
});

/**
 * Asks Discord who a bot token belongs to, and then whether that bot can see
 * the webhook's channel.
 *
 * The cheapest two questions a wrong token or a bot never added to the server
 * fails. Whether it may close posts there is not something Discord answers
 * without reading every role on the server, so that shows the first time it
 * tries, on the webhook, saying which permission to give it.
 */
export async function readDiscordBot(
  fetchImpl: FetchLike,
  request: { readonly token: string; readonly channelId: string | null },
): Promise<DiscordBotInfo> {
  const self = await askDiscord(fetchImpl, request.token, '/users/@me');

  if (self?.status === 401 || self?.status === 403) {
    throw new WebhookCheckError(
      'Discord does not know that bot token. In the Discord Developer Portal: the application, Bot, Reset Token, and paste the new one.',
    );
  }

  const user = discordUserSchema.safeParse(await readJson(answerOf(self)));

  if (!user.success || user.data.bot !== true) {
    throw new WebhookCheckError(
      "That token is not a bot's. Use the token from the application's Bot page.",
    );
  }

  if (request.channelId !== null) {
    const channel = await askDiscord(
      fetchImpl,
      request.token,
      `/channels/${encodeURIComponent(request.channelId)}`,
    );

    if (channel?.status === 403 || channel?.status === 404) {
      throw new WebhookCheckError(
        `${user.data.username} cannot see the webhook's channel. Add the bot to the server, and give it View Channel and Manage Threads on that channel.`,
      );
    }

    answerOf(channel);
  }

  return { name: user.data.username };
}

/** Discord's answer, or null when there was none. */
async function askDiscord(
  fetchImpl: FetchLike,
  token: string,
  path: string,
): Promise<Response | null> {
  try {
    return await fetchImpl(`${DISCORD_API}${path}`, {
      method: 'GET',
      headers: { authorization: `Bot ${token}`, 'user-agent': USER_AGENT },
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return null;
  }
}

/** The answer when it is one worth reading, or why the bot could not be checked. */
function answerOf(response: Response | null): Response {
  if (response === null) {
    throw new WebhookCheckError(
      'Discord could not be reached to check the bot. Try again in a moment.',
    );
  }

  if (!response.ok) {
    throw new WebhookCheckError(
      `Discord answered ${String(response.status)} when the bot was checked. Try again in a moment.`,
    );
  }

  return response;
}

/**
 * Closes a forum post: archived, not locked, so a player who replies opens it
 * again, as Discord always does. The audit log says LPM did it.
 *
 * Never throws for Discord's sake: no answer comes back as a null status, and
 * what to do about it is decided in one place, `judgeCloseAnswer`.
 */
export async function closeDiscordPost(
  fetchImpl: FetchLike,
  request: { readonly token: string; readonly threadId: string },
): Promise<WebhookAnswer> {
  try {
    const response = await fetchImpl(
      `${DISCORD_API}/channels/${encodeURIComponent(request.threadId)}`,
      {
        method: 'PATCH',
        headers: {
          authorization: `Bot ${request.token}`,
          'content-type': 'application/json',
          'user-agent': USER_AGENT,
          // Discord reads the reason URL-encoded.
          'x-audit-log-reason': encodeURIComponent(CLOSE_REASON),
        },
        body: JSON.stringify({ archived: true }),
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );

    return await readDiscordAnswer(response);
  } catch {
    return { status: null, code: null, message: null, retryAfterSeconds: null };
  }
}
