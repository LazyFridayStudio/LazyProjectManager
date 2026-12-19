import { discordConnectionQuery, type DiscordConnection } from '@lpm/shared';

import { defineQueryHandler } from '../../../cqrs/query-registry.js';
import { authoriseWithinProject } from '../../projects/project-access.js';

/**
 * The Discord webhook a project posts through, and how it is doing.
 *
 * The URL is never read here: not selected, so not even in memory on the way
 * to being left out. A screen that could show it would let anybody who can open
 * the project post in the channel as the webhook.
 */
export const discordConnectionHandler = defineQueryHandler({
  definition: discordConnectionQuery,

  async execute(
    params: { projectId: string },
    context,
  ): Promise<{ connection: DiscordConnection | null }> {
    const actor = await authoriseWithinProject({
      context,
      handlerName: discordConnectionQuery.name,
      projectId: params.projectId,
      action: 'project.view',
    });

    const row = await context.database
      .selectFrom('discordWebhook')
      .select([
        'name',
        'channelId',
        'guildId',
        'connectedAt',
        'lastPostedAt',
        'failedAt',
        'failure',
        'failedPostUrl',
      ])
      .where('projectId', '=', params.projectId)
      .where('accountId', '=', actor.accountId)
      .executeTakeFirst();

    if (row === undefined) {
      return { connection: null };
    }

    const waiting = await context.database
      .selectFrom('discordDelivery')
      .select((builder) => builder.fn.countAll<string>().as('total'))
      .where('projectId', '=', params.projectId)
      .where('state', '=', 'pending')
      .executeTakeFirst();

    return {
      connection: {
        name: row.name,
        channelId: row.channelId,
        guildId: row.guildId,
        connectedAt: row.connectedAt.toISOString(),
        lastPostedAt: row.lastPostedAt?.toISOString() ?? null,
        waiting: Number(waiting?.total ?? 0),
        // Recorded and cleared together, so either being set says there is one.
        lastFailure:
          row.failedAt === null || row.failure === null
            ? null
            : { at: row.failedAt.toISOString(), reason: row.failure, postUrl: row.failedPostUrl },
      },
    };
  },
});
