import type { Database } from '@lpm/database';
import { createCommandSuccess, readMetricNowCommand, type CommandSuccess } from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand } from '../../../cqrs/execute-command.js';
import type { RequestContext } from '../../../cqrs/request-context.js';
import { InvariantViolatedError, ProjectArchivedError } from '../../../domain/index.js';
import { authoriseWithinProject, loadProjectForWrite } from '../../projects/project-access.js';
import { findMetric } from '../metric-access.js';
import { readBlocks, type MetricToRead } from '../reading/read-due-metrics.js';

/**
 * Reads a block again now, rather than when its project's clock next comes
 * round: a lead's refresh.
 *
 * `metric.manage`, because it spends a request on the project's Steam key, as
 * tracking does. A Workshop item asks Steam about itself; the overview, which
 * is added up from the items, asks about every one of them in one request; a
 * measure of the board is counted again. Each is written down as the worker
 * writes a reading, its next one due an interval from now.
 *
 * Steam is asked before anything is held open, so nothing waits on it. A block
 * Steam would not answer for has that written on it, as a pass would, and the
 * refresh is refused with Steam's own words, so whoever pressed it is told.
 */
export const readMetricNowHandler = defineCommandHandler({
  definition: readMetricNowCommand,

  async execute(input, context): Promise<CommandSuccess> {
    const place = await findMetric(context, readMetricNowCommand.name, input.metricId);
    const actor = await authoriseWithinProject({
      context,
      handlerName: readMetricNowCommand.name,
      projectId: place.projectId,
      action: 'metric.manage',
    });

    await assertNotArchived(context.database, place.projectId);

    const metrics = await blocksToRead(context.database, place);
    const now = new Date();

    await readBlocks(passOf(context, now), { projectId: place.projectId, metrics });

    const failure = await failureOf(context.database, { metrics, at: now });

    await executeCommand({
      database: context.database,
      commandName: readMetricNowCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: async (transaction) => {
        const project = await loadProjectForWrite(transaction.database, actor, place.projectId);

        transaction.appendEvent({
          accountId: actor.accountId,
          aggregateType: 'project',
          aggregateId: project.id,
          name: 'metrics.readNow',
          payload: { projectId: project.id, metricId: place.metricId, read: failure === null },
        });
      },
    });

    if (failure !== null) {
      throw new InvariantViolatedError(failure, { metricId: failure });
    }

    return createCommandSuccess(place.metricId);
  },
});

function passOf(context: RequestContext, now: Date) {
  return {
    database: context.database,
    appSecret: context.environment.APP_SECRET,
    fetch: context.fetch,
    now,
  };
}

async function assertNotArchived(database: Database, projectId: string): Promise<void> {
  const project = await database
    .selectFrom('project')
    .select('archivedAt')
    .where('id', '=', projectId)
    .executeTakeFirstOrThrow();

  if (project.archivedAt !== null) {
    throw new ProjectArchivedError();
  }
}

/** The block itself, or — for the overview, which is never read — every item it adds up. */
async function blocksToRead(
  database: Database,
  place: { readonly metricId: string; readonly projectId: string },
): Promise<MetricToRead[]> {
  const columns = ['id', 'projectId', 'source', 'externalId'] as const;
  const metric = await database
    .selectFrom('metric')
    .select(columns)
    .where('id', '=', place.metricId)
    .executeTakeFirstOrThrow();

  if (metric.source !== 'steamOverview') {
    return [metric];
  }

  return database
    .selectFrom('metric')
    .select(columns)
    .where('projectId', '=', place.projectId)
    .where('source', '=', 'steamWorkshop')
    .execute();
}

/** Why the reading just taken failed, for the first block it failed for, or null when none did. */
async function failureOf(
  database: Database,
  read: { readonly metrics: readonly MetricToRead[]; readonly at: Date },
): Promise<string | null> {
  if (read.metrics.length === 0) {
    return null;
  }

  const failed = await database
    .selectFrom('metric')
    .select('failure')
    .where(
      'id',
      'in',
      read.metrics.map((metric) => metric.id),
    )
    .where('failedAt', '=', read.at)
    .where('failure', 'is not', null)
    .orderBy('id')
    .executeTakeFirst();

  return failed?.failure ?? null;
}
