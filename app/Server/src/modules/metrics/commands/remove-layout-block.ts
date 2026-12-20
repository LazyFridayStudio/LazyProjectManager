import { createCommandSuccess, removeLayoutBlockCommand, type CommandSuccess } from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand } from '../../../cqrs/execute-command.js';
import { LayoutBlockNotFoundError, ProjectArchivedError } from '../../../domain/index.js';
import { authoriseWithinProject, loadProjectForWrite } from '../../projects/project-access.js';
import { findLayoutBlock } from '../metric-access.js';

/**
 * Takes a divider, heading, note or goal off a project's Metrics tab.
 *
 * Deleted outright, not binned: it holds a few words and a number, all of it
 * on the screen the moment before, and nothing that cannot be written again.
 */
export const removeLayoutBlockHandler = defineCommandHandler({
  definition: removeLayoutBlockCommand,

  async execute(input, context): Promise<CommandSuccess> {
    const place = await findLayoutBlock(context, removeLayoutBlockCommand.name, input.blockId);
    const actor = await authoriseWithinProject({
      context,
      handlerName: removeLayoutBlockCommand.name,
      projectId: place.projectId,
      action: 'metric.manage',
    });

    await executeCommand({
      database: context.database,
      commandName: removeLayoutBlockCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: async (transaction) => {
        const { database } = transaction;
        const project = await loadProjectForWrite(database, actor, place.projectId);

        if (project.archivedAt !== null) {
          throw new ProjectArchivedError();
        }

        const removed = await database
          .deleteFrom('metricLayoutBlock')
          .where('id', '=', place.blockId)
          .returning(['id', 'kind'])
          .executeTakeFirst();

        if (removed === undefined) {
          throw new LayoutBlockNotFoundError();
        }

        transaction.appendEvent({
          accountId: actor.accountId,
          aggregateType: 'project',
          aggregateId: project.id,
          name: 'metrics.layoutBlockRemoved',
          payload: { projectId: project.id, blockId: removed.id, kind: removed.kind },
        });
      },
    });

    return createCommandSuccess(input.blockId);
  },
});
