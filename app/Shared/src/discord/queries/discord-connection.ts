import { z } from 'zod';

import { defineQuery } from '../../envelope/query-definition.js';

/**
 * What a project's Discord setting shows.
 *
 * The webhook's URL is not here and never will be. It carries the token, and a
 * screen that could show it again would let anybody who can open the project
 * post in the channel as the webhook.
 */
export const discordConnectionSchema = z.object({
  /** What the webhook is called in Discord, as it was when it was connected. */
  name: z.string(),
  /** The forum channel it posts in. */
  channelId: z.string(),
  /** The server the channel is in, when Discord said. */
  guildId: z.string().nullable(),
  connectedAt: z.string(),
  /** Null until a message has gone, which is how "is this working?" is answered. */
  lastPostedAt: z.string().nullable(),
  /** Messages waiting to go, so a Discord that is slow to answer is visible. */
  waiting: z.number().int(),
  /**
   * Why the last message that could not go did not, when nothing has gone since.
   *
   * Null once a message goes through, so this is the current state rather than a
   * scar, as the repository's sync failure is. `postUrl` is the post it was for,
   * or null when the webhook itself was refused and no post could have taken it.
   */
  lastFailure: z
    .object({
      at: z.string(),
      reason: z.string(),
      postUrl: z.string().nullable(),
    })
    .nullable(),
});

export type DiscordConnection = z.infer<typeof discordConnectionSchema>;

/**
 * The Discord webhook a project posts through, or nothing.
 *
 * Null rather than a 404: a project with no webhook is a normal answer.
 */
export const discordConnectionQuery = defineQuery(
  'discord.connection',
  z.object({ projectId: z.string().uuid() }),
  z.object({ connection: discordConnectionSchema.nullable() }),
);
