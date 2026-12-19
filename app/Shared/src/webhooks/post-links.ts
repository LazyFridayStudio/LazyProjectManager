import { z } from 'zod';

/**
 * Where a conversation about a card can happen: a Discord forum post, or a
 * Slack thread.
 *
 * A card is linked to the posts it answers, so a webhook can reply in them
 * rather than in a channel where nobody asked.
 */
export const POST_PLATFORMS = ['discord', 'slack'] as const;

export type PostPlatform = (typeof POST_PLATFORMS)[number];

/** A post a card answers, read out of the link somebody pasted. */
export interface PostLink {
  readonly platform: PostPlatform;
  /** The Discord server, or the Slack workspace's own name in its address. */
  readonly space: string;
  /**
   * The Slack channel the thread is in.
   *
   * Null for Discord, where a forum post is a channel of its own and its id is
   * the thread's.
   */
  readonly channelId: string | null;
  /**
   * What a webhook replies to: the Discord post's id, or the Slack thread's
   * `ts`, with its dot put back.
   */
  readonly threadId: string;
  /** The link written one way, whichever way it was pasted. */
  readonly url: string;
}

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

/** A Slack workspace's address: `northwind.slack.com`, or an Enterprise Grid one. */
const SLACK_HOST = /^([a-z0-9][a-z0-9-]*)(?:\.enterprise)?\.slack\.com$/;

/** A Slack channel, private channel or conversation id. */
const SLACK_CHANNEL = /^[CDG][A-Z0-9]{6,}$/;

/** A message's place in Slack's link: `p` and its `ts` without the dot. */
const SLACK_PERMALINK_TS = /^p([0-9]{10})([0-9]{6})$/;

/** A Slack `ts`, as it is written in a query string and in the API. */
const SLACK_TS = /^[0-9]{10}\.[0-9]{6}$/;

/** The post a link names, or null when it names neither kind. */
export function readPostLink(text: string): PostLink | null {
  const address = readAddress(text);

  if (address === null) {
    return null;
  }

  return readDiscordPost(address) ?? readSlackThread(address);
}

/**
 * A Discord forum post: the server, then the post.
 *
 * A link copied from one message in the post has that message's id on the end,
 * and it still means the post.
 */
function readDiscordPost(address: URL): PostLink | null {
  if (!DISCORD_HOSTS.has(address.hostname)) {
    return null;
  }

  const [channels, guildId, threadId, messageId, ...rest] = pathParts(address);

  if (
    channels !== 'channels' ||
    !isSnowflake(guildId) ||
    !isSnowflake(threadId) ||
    (messageId !== undefined && !isSnowflake(messageId)) ||
    rest.length > 0
  ) {
    return null;
  }

  return {
    platform: 'discord',
    space: guildId,
    channelId: null,
    threadId,
    url: `https://discord.com/channels/${guildId}/${threadId}`,
  };
}

/**
 * A Slack thread, from the link Copy link gives on any message in it.
 *
 * A link to a reply carries the thread it is in as `thread_ts`, and that is the
 * thread meant: a webhook replies to the thread's first message, never to a
 * reply.
 */
function readSlackThread(address: URL): PostLink | null {
  const message = readSlackMessage(address);

  if (message === null) {
    return null;
  }

  const inThread = address.searchParams.get('thread_ts');
  const threadId = inThread !== null && SLACK_TS.test(inThread) ? inThread : message.ts;
  const { workspace, channelId } = message;

  return {
    platform: 'slack',
    space: workspace,
    channelId,
    threadId,
    url: `https://${address.hostname}/archives/${channelId}/p${threadId.replace('.', '')}`,
  };
}

/** The workspace, channel and message a Slack link names, or null when it names none. */
function readSlackMessage(
  address: URL,
): { workspace: string; channelId: string; ts: string } | null {
  const workspace = SLACK_HOST.exec(address.hostname)?.[1];
  const [archives, channelId, permalink, ...rest] = pathParts(address);
  const stamp = SLACK_PERMALINK_TS.exec(permalink ?? '');
  const isMessage =
    archives === 'archives' && SLACK_CHANNEL.test(channelId ?? '') && rest.length === 0;

  if (workspace === undefined || channelId === undefined || stamp === null || !isMessage) {
    return null;
  }

  return { workspace, channelId, ts: `${stamp[1] ?? ''}.${stamp[2] ?? ''}` };
}

/** A link to a post or a thread, checked to be one. */
export const postUrlSchema = z
  .string()
  .trim()
  .min(1, "Paste the post's link.")
  .max(500)
  .refine((value) => readPostLink(value) !== null, {
    message:
      "That is not a link to a Discord post or a Slack thread. In Discord, right-click the post's title and choose Copy Link; in Slack, choose Copy link on the thread's first message.",
  });

/** What a post is called in a sentence. */
export function describePostPlatform(platform: PostPlatform): string {
  return platform === 'discord' ? 'Discord post' : 'Slack thread';
}

/** Read as https, with a missing scheme supplied, and the host lower-cased. */
export function readAddress(text: string): URL | null {
  const trimmed = text.trim();
  const written = /^[a-z]+:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  try {
    const address = new URL(written);

    return address.protocol === 'https:' ? address : null;
  } catch {
    return null;
  }
}

function pathParts(address: URL): string[] {
  return address.pathname.split('/').filter((part) => part !== '');
}

/** Whether something is a Discord id. */
export function isSnowflake(value: string | undefined): value is string {
  return value !== undefined && SNOWFLAKE.test(value);
}
