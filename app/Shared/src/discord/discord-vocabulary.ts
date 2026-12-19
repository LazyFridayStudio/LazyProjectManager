import { z } from 'zod';

/**
 * The hosts a Discord link is written on.
 *
 * The app copies links from whichever build somebody runs — the stable client,
 * the public test build or canary — and older links still say discordapp.com.
 * They all name the same post, so all of them are read; anything else is not
 * Discord, whatever its path looks like.
 */
const DISCORD_HOSTS: ReadonlySet<string> = new Set([
  'discord.com',
  'ptb.discord.com',
  'canary.discord.com',
  'discordapp.com',
  'ptb.discordapp.com',
  'canary.discordapp.com',
]);

/** A Discord id: a number, written out, of about eighteen digits. */
const SNOWFLAKE = /^[0-9]{15,21}$/;

/** A webhook's token, as Discord hands it out. */
const WEBHOOK_TOKEN = /^[\w-]{20,200}$/;

/**
 * A Discord post a card answers.
 *
 * A forum post is a thread, and its link is the thread's: the server it is in,
 * then the thread. A link copied from one message in the post has that
 * message's id on the end, and it still means the post.
 */
export interface DiscordPost {
  readonly guildId: string;
  readonly threadId: string;
  /** The link written one way, whichever way it was pasted. */
  readonly url: string;
}

/** The webhook a project posts through, read out of the address Discord gave. */
export interface DiscordWebhookAddress {
  readonly webhookId: string;
  readonly token: string;
}

/** The post a link names, or null when it does not name one. */
export function readDiscordPost(text: string): DiscordPost | null {
  const address = readDiscordAddress(text);
  const parts = address?.pathname.split('/').filter((part) => part !== '') ?? [];
  const [channels, guildId, threadId, messageId, ...rest] = parts;

  if (
    channels !== 'channels' ||
    !isSnowflake(guildId) ||
    !isSnowflake(threadId) ||
    (messageId !== undefined && !isSnowflake(messageId)) ||
    rest.length > 0
  ) {
    return null;
  }

  return { guildId, threadId, url: `https://discord.com/channels/${guildId}/${threadId}` };
}

/**
 * The webhook an address names, or null when it does not name one.
 *
 * Only the id and the token are kept. Whoever sends to the webhook builds the
 * address again on Discord's own host, so a link that only looked like
 * Discord's could never be where a message goes.
 */
export function readDiscordWebhook(text: string): DiscordWebhookAddress | null {
  const address = readDiscordAddress(text);
  const parts = address?.pathname.split('/').filter((part) => part !== '') ?? [];
  const afterApi = parts[0] === 'api' ? parts.slice(/^v[0-9]+$/.test(parts[1] ?? '') ? 2 : 1) : [];
  const [webhooks, webhookId, token, ...rest] = afterApi;

  if (
    webhooks !== 'webhooks' ||
    !isSnowflake(webhookId) ||
    token === undefined ||
    !WEBHOOK_TOKEN.test(token) ||
    rest.length > 0
  ) {
    return null;
  }

  return { webhookId, token };
}

/** A link to a Discord post, checked to be one. */
export const discordPostUrlSchema = z
  .string()
  .trim()
  .min(1, "Paste the post's link.")
  .max(300)
  .refine((value) => readDiscordPost(value) !== null, {
    message:
      "That is not a link to a Discord post. Right-click the post's title, choose Copy Link and paste that.",
  });

/** A Discord webhook's address, checked to be one. */
export const discordWebhookUrlSchema = z
  .string()
  .trim()
  .min(1, "Paste the webhook's URL.")
  .max(500)
  .refine((value) => readDiscordWebhook(value) !== null, {
    message:
      "That is not a Discord webhook's URL. Copy it from the channel's Integrations, under Webhooks.",
  });

function readDiscordAddress(text: string): URL | null {
  const trimmed = text.trim();
  const written = /^[a-z]+:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  try {
    const address = new URL(written);

    return address.protocol === 'https:' && DISCORD_HOSTS.has(address.hostname.toLowerCase())
      ? address
      : null;
  } catch {
    return null;
  }
}

function isSnowflake(value: string | undefined): value is string {
  return value !== undefined && SNOWFLAKE.test(value);
}
