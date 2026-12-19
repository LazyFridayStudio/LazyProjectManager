import { z } from 'zod';

import { isSnowflake, readAddress, type PostPlatform } from './post-links.js';

/**
 * Where a webhook sends, which decides how its messages are written.
 *
 * `discord` and `slack` are each one channel's incoming webhook, and get a line
 * of text in that platform's own markup. `json` is anything else — n8n, Zapier,
 * a server at home — and gets the whole happening as JSON, signed, with the
 * same text alongside.
 */
export const WEBHOOK_KINDS = ['discord', 'slack', 'json'] as const;

export type WebhookKind = (typeof WEBHOOK_KINDS)[number];

export const webhookKindSchema = z.enum(WEBHOOK_KINDS);

/**
 * What can happen to a card that a webhook can be told about.
 *
 * `card.finished` is not `card.moved` onto a list called Done. Every project
 * names its lists its own way, and finishing is reaching the board's last list
 * from anywhere else — so a rule about finishing works on every board without
 * knowing what any of them call the end.
 */
export const WEBHOOK_EVENTS = [
  'card.created',
  'card.moved',
  'card.finished',
  'card.updated',
] as const;

export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export const webhookEventSchema = z.enum(WEBHOOK_EVENTS);

/**
 * Where a rule's message goes.
 *
 * `channel` is wherever the webhook itself posts. `posts` is the card's linked
 * posts this webhook can reach, and nothing when it has none. `postsElseChannel`
 * is the posts when there are any, and the channel when there are not.
 */
export const WEBHOOK_TARGETS = ['channel', 'posts', 'postsElseChannel'] as const;

export type WebhookTarget = (typeof WEBHOOK_TARGETS)[number];

export const webhookTargetSchema = z.enum(WEBHOOK_TARGETS);

/**
 * The fields of a card an edit can change, as `board.cardUpdated` names them.
 *
 * A rule about updates can listen for some of these and not others: a typo in
 * a description is rarely news, and a change of priority often is.
 */
export const CARD_FIELDS = [
  'title',
  'description',
  'acceptanceCriteria',
  'cardTypeId',
  'priority',
  'points',
  'estimateMinutes',
  'assigneeId',
  'reporterId',
  'milestoneId',
  'discipline',
  'fixVersion',
  'dueOn',
  'blocked',
  'blockedReason',
] as const;

export type CardField = (typeof CARD_FIELDS)[number];

const CARD_FIELD_WORDS: Readonly<Record<CardField, string>> = {
  title: 'title',
  description: 'description',
  acceptanceCriteria: 'acceptance criteria',
  cardTypeId: 'type',
  priority: 'priority',
  points: 'points',
  estimateMinutes: 'estimate',
  assigneeId: 'assignee',
  reporterId: 'reporter',
  milestoneId: 'milestone',
  discipline: 'discipline',
  fixVersion: 'fix version',
  dueOn: 'due date',
  blocked: 'blocked',
  blockedReason: 'blocked reason',
};

/** A field as a sentence says it. A name this does not know is said as it is. */
export function describeCardField(field: string): string {
  return field in CARD_FIELD_WORDS ? CARD_FIELD_WORDS[field as CardField] : field;
}

const KIND_WORDS: Readonly<Record<WebhookKind, string>> = {
  discord: 'Discord',
  slack: 'Slack',
  json: 'JSON',
};

export function describeWebhookKind(kind: WebhookKind): string {
  return KIND_WORDS[kind];
}

const EVENT_WORDS: Readonly<Record<WebhookEvent, string>> = {
  'card.created': 'A card is made',
  'card.moved': 'A card moves list',
  'card.finished': 'A card is finished',
  'card.updated': 'A card is changed',
};

export function describeWebhookEvent(event: WebhookEvent): string {
  return EVENT_WORDS[event];
}

const TARGET_WORDS: Readonly<Record<WebhookTarget, string>> = {
  channel: "The webhook's channel",
  posts: "The card's linked posts",
  postsElseChannel: 'Linked posts, or else the channel',
};

export function describeWebhookTarget(target: WebhookTarget): string {
  return TARGET_WORDS[target];
}

/**
 * Which linked posts a kind of webhook can reply in.
 *
 * A Discord webhook replies in Discord posts and a Slack one in Slack threads.
 * A JSON webhook is sent every post, since what it does with one is its own
 * business.
 */
export function webhookReachesPlatform(kind: WebhookKind, platform: PostPlatform): boolean {
  return kind === 'json' || kind === platform;
}

/** A Discord webhook's token, as Discord hands it out. */
const DISCORD_TOKEN = /^[\w-]{20,200}$/;

/** One part of a Slack incoming webhook's path. */
const SLACK_PART = /^[A-Za-z0-9]{6,64}$/;

/**
 * A webhook's address, read and written one way, or null when it is not one of
 * the kind's.
 *
 * Discord's is rebuilt on Discord's own host from the id and token, so a link
 * that only looked like Discord's can never be where a message goes. Slack's
 * has to be on `hooks.slack.com`. A JSON webhook can be anywhere that speaks
 * HTTP, including a server on the studio's own network that has no
 * certificate.
 */
export function readWebhookAddress(kind: WebhookKind, text: string): string | null {
  if (kind === 'discord') {
    return readDiscordWebhookAddress(text);
  }

  if (kind === 'slack') {
    return readSlackWebhookAddress(text);
  }

  return readJsonWebhookAddress(text);
}

function readDiscordWebhookAddress(text: string): string | null {
  const address = readAddress(text);

  if (address === null || !/^(?:(?:ptb|canary)\.)?discord(?:app)?\.com$/.test(address.hostname)) {
    return null;
  }

  const parts = address.pathname.split('/').filter((part) => part !== '');
  const afterApi = parts[0] === 'api' ? parts.slice(/^v[0-9]+$/.test(parts[1] ?? '') ? 2 : 1) : [];
  const [webhooks, webhookId, token, ...rest] = afterApi;

  if (
    webhooks !== 'webhooks' ||
    !isSnowflake(webhookId) ||
    token === undefined ||
    !DISCORD_TOKEN.test(token) ||
    rest.length > 0
  ) {
    return null;
  }

  return `https://discord.com/api/webhooks/${webhookId}/${token}`;
}

function readSlackWebhookAddress(text: string): string | null {
  const address = readAddress(text);
  const parts = address?.pathname.split('/').filter((part) => part !== '') ?? [];
  const [services, team, bot, token, ...rest] = parts;

  if (
    address?.hostname !== 'hooks.slack.com' ||
    services !== 'services' ||
    ![team, bot, token].every((part) => part !== undefined && SLACK_PART.test(part)) ||
    rest.length > 0
  ) {
    return null;
  }

  return `https://hooks.slack.com/services/${team ?? ''}/${bot ?? ''}/${token ?? ''}`;
}

function readJsonWebhookAddress(text: string): string | null {
  try {
    const address = new URL(text.trim());

    return (address.protocol === 'https:' || address.protocol === 'http:') &&
      address.hostname !== '' &&
      address.username === '' &&
      address.password === ''
      ? address.toString()
      : null;
  } catch {
    return null;
  }
}

/** What to paste, said for each kind, when what was pasted is not one. */
export function describeWebhookAddress(kind: WebhookKind): string {
  if (kind === 'discord') {
    return "That is not a Discord webhook's URL. In Discord: the channel's settings, Integrations, Webhooks, Copy Webhook URL.";
  }

  if (kind === 'slack') {
    return "That is not a Slack incoming webhook's URL. It starts https://hooks.slack.com/services/.";
  }

  return 'That is not an address a webhook can be sent to. It starts http:// or https://, with no user name or password in it.';
}

/** A Slack channel's id, as it appears in a message's link: `C0123ABCD`. */
export const slackChannelIdSchema = z
  .string()
  .trim()
  .regex(/^[CDG][A-Z0-9]{6,}$/, "That is not a Slack channel's id. It looks like C0123ABCD.");

/**
 * A Discord bot's token: three parts with dots between, as the Developer
 * Portal shows it once on the application's Bot page.
 *
 * Only a bot can close a forum post. A webhook can post in one but has no
 * permissions of its own, so a Discord webhook that is to close posts is given
 * a bot's token beside its URL.
 */
export const discordBotTokenSchema = z
  .string()
  .trim()
  .min(1, "Paste the bot's token.")
  .max(200)
  .regex(
    /^[\w-]+\.[\w-]+\.[\w-]+$/,
    "That is not a Discord bot's token. In the Discord Developer Portal: the application, Bot, Reset Token.",
  );
