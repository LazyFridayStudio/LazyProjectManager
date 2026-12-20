import {
  addWorkshopOverviewCommand,
  createCommandSuccess,
  describeMetricSource,
  EVERY_ITEM,
  type CommandSuccess,
} from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand, type CommandTransaction } from '../../../cqrs/execute-command.js';
import type { RequestActor } from '../../../cqrs/request-context.js';
import { ProjectArchivedError } from '../../../domain/index.js';
import { authoriseWithinProject, loadProjectForWrite } from '../../projects/project-access.js';
import { nextPlace } from '../metric-access.js';

/**
 * Puts the Workshop overview on a project's Metrics tab: every Workshop item it
 * tracks, added up.
 *
 * `metric.manage`, as tracking an item is. Nothing is read or kept for it: its
 * figures and its history are the items', added up whenever it is asked for,
 * so it has a whole history the moment it is added. One a project; asking
 * again answers the one already there.
 */
export const addWorkshopOverviewHandler = defineCommandHandler({
  definition: addWorkshopOverviewCommand,

  async execute(input, context): Promise<CommandSuccess> {
    const actor = await authoriseWithinProject({
      context,
      handlerName: addWorkshopOverviewCommand.name,
      projectId: input.projectId,
      action: 'metric.manage',
    });

    const outcome = await executeCommand({
      database: context.database,
      commandName: addWorkshopOverviewCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: (transaction) => add({ transaction, actor, projectId: input.projectId }),
    });

    return createCommandSuccess(outcome.applied ? outcome.result : undefined);
  },
});

async function add(request: {
  readonly transaction: CommandTransaction;
  readonly actor: RequestActor;
  readonly projectId: string;
}): Promise<string> {
  const { transaction, actor } = request;
  const { database } = transaction;
  const project = await loadProjectForWrite(database, actor, request.projectId);

  if (project.archivedAt !== null) {
    throw new ProjectArchivedError();
  }

  const title = describeMetricSource('steamOverview');
  const added = await database
    .insertInto('metric')
    .values({
      accountId: actor.accountId,
      projectId: project.id,
      source: 'steamOverview',
      externalId: EVERY_ITEM,
      title,
      trackedBy: actor.userId,
      place: await nextPlace(database, project.id),
    })
    .onConflict((conflict) => conflict.columns(['projectId', 'source', 'externalId']).doNothing())
    .returning('id')
    .executeTakeFirst();

  if (added === undefined) {
    return (
      await database
        .selectFrom('metric')
        .select('id')
        .where('projectId', '=', project.id)
        .where('source', '=', 'steamOverview')
        .executeTakeFirstOrThrow()
    ).id;
  }

  transaction.appendEvent({
    accountId: actor.accountId,
    aggregateType: 'project',
    aggregateId: project.id,
    name: 'metrics.tracked',
    payload: { projectId: project.id, metricIds: [added.id], titles: [title] },
  });

  return added.id;
}
