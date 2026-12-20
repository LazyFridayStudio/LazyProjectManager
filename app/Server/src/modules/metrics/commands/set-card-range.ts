import { createCommandSuccess, setCardRangeCommand, type CommandSuccess } from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand } from '../../../cqrs/execute-command.js';
import { ProjectArchivedError } from '../../../domain/index.js';
import { authoriseWithinProject, loadProjectForWrite } from '../../projects/project-access.js';
import { findMetric } from '../metric-access.js';

/**
 * Chooses the range one card shows, whatever the tab's is, or — given null —
 * lets it follow the tab again.
 *
 * `metric.manage`: the card is the project's, and looks the same to everybody.
 * Any block that measures can be given one: a Workshop item, the overview, a
 * measure of the board.
 */
export const setCardRangeHandler = defineCommandHandler({
  definition: setCardRangeCommand,

  async execute(input, context): Promise<CommandSuccess> {
    const place = await findMetric(context, setCardRangeCommand.name, input.metricId);
    const actor = await authoriseWithinProject({
      context,
      handlerName: setCardRangeCommand.name,
      projectId: place.projectId,
      action: 'metric.manage',
    });

    await executeCommand({
      database: context.database,
      commandName: setCardRangeCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: async (transaction) => {
        const { database } = transaction;
        const project = await loadProjectForWrite(database, actor, place.projectId);

        if (project.archivedAt !== null) {
          throw new ProjectArchivedError();
        }

        await database
          .updateTable('metric')
          .set({ tileRange: input.range })
          .where('id', '=', place.metricId)
          .execute();

        transaction.appendEvent({
          accountId: actor.accountId,
          aggregateType: 'project',
          aggregateId: project.id,
          name: 'metrics.cardRangeSet',
          payload: { projectId: project.id, metricId: place.metricId, range: input.range },
        });
      },
    });

    return createCommandSuccess(place.metricId);
  },
});
