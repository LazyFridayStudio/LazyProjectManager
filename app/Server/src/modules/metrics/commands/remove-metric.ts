import { createCommandSuccess, removeMetricCommand, type CommandSuccess } from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand } from '../../../cqrs/execute-command.js';
import { MetricNotFoundError, ProjectArchivedError } from '../../../domain/index.js';
import { authoriseWithinProject, loadProjectForWrite } from '../../projects/project-access.js';
import { binIt, howMany } from '../../recovery/recycle-bin.js';
import { findMetric } from '../metric-access.js';

/**
 * Stops tracking an item, sending it to the bin with every reading it had.
 *
 * Binned rather than deleted because the readings are the one part of it that
 * cannot be had again: Steam keeps no history, so a month of subscribers thrown
 * away by the wrong button is a month nobody can ask for twice. Put back from
 * the bin, it is read again on the worker's next pass and its line carries on
 * from where it stopped.
 */
export const removeMetricHandler = defineCommandHandler({
  definition: removeMetricCommand,

  async execute(input, context): Promise<CommandSuccess> {
    const place = await findMetric(context, removeMetricCommand.name, input.metricId);
    const actor = await authoriseWithinProject({
      context,
      handlerName: removeMetricCommand.name,
      projectId: place.projectId,
      action: 'metric.manage',
    });

    await executeCommand({
      database: context.database,
      commandName: removeMetricCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: async (transaction) => {
        const { database } = transaction;
        const project = await loadProjectForWrite(database, actor, place.projectId);

        if (project.archivedAt !== null) {
          throw new ProjectArchivedError();
        }

        const metric = await database
          .selectFrom('metric')
          .select(['id', 'title', 'source'])
          .select((builder) =>
            builder
              .selectFrom('metricReading')
              .select((count) => count.fn.countAll<string>().as('days'))
              .whereRef('metricReading.metricId', '=', 'metric.id')
              .as('days'),
          )
          .where('id', '=', place.metricId)
          .forUpdate()
          .executeTakeFirst();

        if (metric === undefined) {
          throw new MetricNotFoundError();
        }

        await binIt({
          transaction,
          kind: 'metric',
          accountId: actor.accountId,
          actorId: actor.userId,
          subjectId: metric.id,
          name: metric.title,
          // The overview keeps no readings: its history is the items', and stays with them.
          about:
            metric.source === 'steamOverview'
              ? `In ${project.name}`
              : `${howMany(Number(metric.days ?? 0), 'day', 'days')} of readings, in ${project.name}`,
          projectId: project.id,
        });

        await database.deleteFrom('metric').where('id', '=', metric.id).execute();

        transaction.appendEvent({
          accountId: actor.accountId,
          aggregateType: 'project',
          aggregateId: project.id,
          name: 'metrics.removed',
          payload: { projectId: project.id, metricId: metric.id, title: metric.title },
        });
      },
    });

    return createCommandSuccess(input.metricId);
  },
});
