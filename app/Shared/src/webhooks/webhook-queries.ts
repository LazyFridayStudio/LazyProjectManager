import { z } from 'zod';

import { defineQuery } from '../envelope/query-definition.js';
import { webhookRuleFiltersSchema } from './webhook-rules.js';
import {
  webhookEventSchema,
  webhookKindSchema,
  webhookTargetSchema,
} from './webhook-vocabulary.js';

/** One rule, as the settings screen and an agent read it back. */
export const webhookRuleViewSchema = z.object({
  id: z.string().uuid(),
  event: webhookEventSchema,
  filters: webhookRuleFiltersSchema,
  target: webhookTargetSchema,
  /** Null when the rule uses the event's default, which `defaultTemplate` gives. */
  template: z.string().nullable(),
  enabled: z.boolean(),
  /** Whether the post is closed once everything in it is done. */
  closePost: z.boolean(),
});

export type WebhookRuleView = z.infer<typeof webhookRuleViewSchema>;

/**
 * One webhook, as anybody who can open the project may read it.
 *
 * Its URL is not here and never will be, and neither is a JSON webhook's
 * signing secret or a Discord webhook's bot token. A Discord or Slack URL is all anybody needs to post as the
 * webhook, so a screen that could show one again would hand that to everybody
 * on the project. `host` says where it goes without saying how to get in.
 */
export const webhookViewSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  kind: webhookKindSchema,
  enabled: z.boolean(),
  /** Where it sends: `discord.com`, `hooks.slack.com`, or the JSON webhook's own host. */
  host: z.string(),
  /** What Discord calls the webhook, when it said. */
  remoteName: z.string().nullable(),
  /** The channel it posts in, when that is known: Discord says, and Slack is told. */
  channelId: z.string().nullable(),
  /** Whether it signs what it sends. True for every JSON webhook. */
  signed: z.boolean(),
  /**
   * The name of the Discord bot that closes its posts, as Discord gave it when
   * the token was checked. Null when it has no bot, and so closes nothing.
   */
  botName: z.string().nullable(),
  createdAt: z.string(),
  /** Null until a message has gone, which is how "is this working?" is answered. */
  lastSentAt: z.string().nullable(),
  /** Messages waiting to go, so a platform that is slow to answer is visible. */
  waiting: z.number().int(),
  /**
   * Why the last message that could not go did not, until one goes.
   *
   * `target` is the post it was for, or null when the webhook itself was
   * refused and no post could have taken it.
   */
  lastFailure: z
    .object({ at: z.string(), reason: z.string(), target: z.string().nullable() })
    .nullable(),
  rules: z.array(webhookRuleViewSchema),
});

export type WebhookView = z.infer<typeof webhookViewSchema>;

/** A project's webhooks, in the order they were made, each with its rules in order. */
export const webhooksQuery = defineQuery(
  'webhooks.list',
  z.object({ projectId: z.string().uuid() }),
  z.object({ webhooks: z.array(webhookViewSchema) }),
);
