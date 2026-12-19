import { z } from 'zod';

import { defineCommand } from '../envelope/command-definition.js';
import { webhookRuleInputSchema } from './webhook-rules.js';
import {
  describeWebhookAddress,
  discordBotTokenSchema,
  readWebhookAddress,
  slackChannelIdSchema,
  webhookKindSchema,
} from './webhook-vocabulary.js';

const webhookIdSchema = z.string().uuid();

/** What a webhook is called on the settings screen. Unique in its project, ignoring case. */
export const webhookNameSchema = z.string().trim().min(1, 'Name the webhook.').max(80);

/** A webhook's address as pasted. Which kinds it is one of is checked against the kind. */
const webhookUrlSchema = z.string().trim().min(1, "Paste the webhook's URL.").max(2_000);

/** Why a webhook other than Discord's is refused a bot token. */
export const ONLY_DISCORD_HAS_A_BOT =
  'Only a Discord webhook takes a bot token: it is what closes Discord forum posts.';

/**
 * Gives a project a webhook: somewhere it tells about its cards.
 *
 * The URL is sent once and never returned — for Discord and Slack it is all
 * anybody needs to post as the webhook. A Discord webhook is checked with
 * Discord before anything is kept. A JSON webhook is given a signing secret,
 * made here and returned once, in `secret`.
 *
 * `rules` may be given here as well, so a webhook and what it is told can be
 * made in one call.
 *
 * `botToken` is for a Discord webhook that is to close posts: a webhook can
 * post in a forum post but not close it. It is checked with Discord, kept
 * encrypted as the URL is, and never returned; the bot's name is shown instead.
 */
export const createWebhookCommand = defineCommand(
  'webhooks.create',
  z
    .object({
      projectId: z.string().uuid(),
      name: webhookNameSchema,
      kind: webhookKindSchema,
      url: webhookUrlSchema,
      /**
       * Slack only: the channel the webhook posts in, from any message's link
       * there. Slack does not say, and without it a Slack webhook cannot know
       * which threads it can reply in.
       */
      channelId: slackChannelIdSchema.nullable().default(null),
      /** Discord only: a bot with Manage Threads on the forum, to close posts with. */
      botToken: discordBotTokenSchema.nullable().default(null),
      enabled: z.boolean().default(true),
      rules: z.array(webhookRuleInputSchema).max(20).default([]),
    })
    .superRefine((input, context) => {
      if (readWebhookAddress(input.kind, input.url) === null) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['url'],
          message: describeWebhookAddress(input.kind),
        });
      }

      if (input.channelId !== null && input.kind !== 'slack') {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['channelId'],
          message: 'Only a Slack webhook is told its channel.',
        });
      }

      if (input.botToken !== null && input.kind !== 'discord') {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['botToken'],
          message: ONLY_DISCORD_HAS_A_BOT,
        });
      }
    }),
);

/**
 * Changes a webhook. Only what is sent changes.
 *
 * A new URL is checked as one of the webhook's own kind; a kind cannot be
 * changed, since every rule's template is written in that kind's markup.
 * `botToken` gives a Discord webhook a bot, or a new one, checked with Discord
 * as it is saved; null takes it away.
 */
export const updateWebhookCommand = defineCommand(
  'webhooks.update',
  z.object({
    webhookId: webhookIdSchema,
    name: webhookNameSchema.optional(),
    url: webhookUrlSchema.optional(),
    channelId: slackChannelIdSchema.nullable().optional(),
    botToken: discordBotTokenSchema.nullable().optional(),
    enabled: z.boolean().optional(),
  }),
);

/** Takes a webhook away, its rules with it and whatever it had waiting to send. */
export const removeWebhookCommand = defineCommand(
  'webhooks.remove',
  z.object({ webhookId: webhookIdSchema }),
);

/**
 * Sends a test message through a webhook, now, to its channel.
 *
 * Answers once the platform has: refused on the spot with the platform's reason
 * when it does not take it, which is the point of pressing it.
 */
export const testWebhookCommand = defineCommand(
  'webhooks.test',
  z.object({ webhookId: webhookIdSchema }),
);

/**
 * Makes a JSON webhook a new signing secret, returned once in `secret`.
 *
 * The old one stops working at once: whatever checks the signature needs the
 * new one before the next message.
 */
export const rotateWebhookSecretCommand = defineCommand(
  'webhooks.rotateSecret',
  z.object({ webhookId: webhookIdSchema }),
);

/** Adds a rule to a webhook. It goes after the ones it already has. */
export const addWebhookRuleCommand = defineCommand(
  'webhooks.addRule',
  z.object({ webhookId: webhookIdSchema, rule: webhookRuleInputSchema }),
);

/** Replaces a rule with the one sent, whole. */
export const updateWebhookRuleCommand = defineCommand(
  'webhooks.updateRule',
  z.object({ ruleId: z.string().uuid(), rule: webhookRuleInputSchema }),
);

export const removeWebhookRuleCommand = defineCommand(
  'webhooks.removeRule',
  z.object({ ruleId: z.string().uuid() }),
);
