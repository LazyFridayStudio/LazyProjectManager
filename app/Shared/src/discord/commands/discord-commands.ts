import { z } from 'zod';

import { defineCommand } from '../../envelope/command-definition.js';
import { discordWebhookUrlSchema } from '../discord-vocabulary.js';

/**
 * Gives a project a Discord webhook to post through.
 *
 * A forum channel's webhook, made in the channel's Integrations. It is checked
 * with Discord before anything is kept, so a typo is refused here rather than
 * found out the first time a card is finished.
 *
 * The URL is sent once and never returned: the token in it is all anybody needs
 * to post in the channel as the webhook. Connecting again replaces it, which is
 * how a leaked one is changed.
 */
export const connectDiscordCommand = defineCommand(
  'discord.connect',
  z.object({
    projectId: z.string().uuid(),
    webhookUrl: discordWebhookUrlSchema,
  }),
);

/**
 * Forgets the webhook.
 *
 * Messages still waiting to go are not sent. The links on cards stay, so
 * connecting again picks up where it left off.
 */
export const disconnectDiscordCommand = defineCommand(
  'discord.disconnect',
  z.object({ projectId: z.string().uuid() }),
);
