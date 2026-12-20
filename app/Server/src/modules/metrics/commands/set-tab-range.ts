import { createCommandSuccess, setTabRangeCommand, type CommandSuccess } from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand } from '../../../cqrs/execute-command.js';
import { ProjectArchivedError } from '../../../domain/index.js';
import { authoriseWithinProject, loadProjectForWrite } from '../../projects/project-access.js';

/**
 * Chooses the range every card on a project's Metrics tab shows, unless a card
 * was given its own.
 *
 * `metric.manage`, as the read interval is: it is how the tab looks for
 * everybody. A range shorter than the project is read is kept as chosen and
 * shown as the shortest one the interval allows, so reading more often later
 * brings it back.
 */
export const setTabRangeHandler = defineCommandHandler({
  definition: setTabRangeCommand,

  async execute(input, context): Promise<CommandSuccess> {
    const actor = await authoriseWithinProject({
      context,
      handlerName: setTabRangeCommand.name,
      projectId: input.projectId,
      action: 'metric.manage',
    });

    await executeCommand({
      database: context.database,
      commandName: setTabRangeCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: async (transaction) => {
        const { database } = transaction;
        const project = await loadProjectForWrite(database, actor, input.projectId);

        if (project.archivedAt !== null) {
          throw new ProjectArchivedError();
        }

        await database
          .insertInto('projectMetricRange')
          .values({
            projectId: project.id,
            accountId: actor.accountId,
            tileRange: input.range,
            setBy: actor.userId,
          })
          .onConflict((conflict) =>
            conflict
              .column('projectId')
              .doUpdateSet({ tileRange: input.range, setBy: actor.userId, setAt: new Date() }),
          )
          .execute();

        transaction.appendEvent({
          accountId: actor.accountId,
          aggregateType: 'project',
          aggregateId: project.id,
          name: 'metrics.tabRangeSet',
          payload: { projectId: project.id, range: input.range },
        });
      },
    });

    return createCommandSuccess(input.projectId);
  },
});
