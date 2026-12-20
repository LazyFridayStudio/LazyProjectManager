import {
  addBoardMeasureCommand,
  createCommandSuccess,
  describeMetricSource,
  EVERY_BOARD,
  type BoardSource,
  type CommandSuccess,
} from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand, type CommandTransaction } from '../../../cqrs/execute-command.js';
import type { RequestActor } from '../../../cqrs/request-context.js';
import { BoardNotFoundError, ProjectArchivedError } from '../../../domain/index.js';
import { authoriseWithinProject, loadProjectForWrite } from '../../projects/project-access.js';
import { measureBoard } from '../board/measure-board.js';
import { nextPlace } from '../metric-access.js';
import { recordReading } from '../record-reading.js';

/**
 * Puts a measure of the project's own board on its Metrics tab.
 *
 * `metric.manage`, as tracking a Workshop item is: what is on the tab is what
 * the whole project reads there. Measured straight away and kept as the day's
 * first reading, so its tile has a number at once and its line starts today.
 *
 * The same measure of the same board twice is the one already there, and its
 * id is the answer either way.
 */
export const addBoardMeasureHandler = defineCommandHandler({
  definition: addBoardMeasureCommand,

  async execute(input, context): Promise<CommandSuccess> {
    const actor = await authoriseWithinProject({
      context,
      handlerName: addBoardMeasureCommand.name,
      projectId: input.projectId,
      action: 'metric.manage',
    });

    const outcome = await executeCommand({
      database: context.database,
      commandName: addBoardMeasureCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: (transaction) =>
        add({
          transaction,
          actor,
          projectId: input.projectId,
          measure: input.measure,
          scope: input.boardId ?? EVERY_BOARD,
        }),
    });

    return createCommandSuccess(outcome.applied ? outcome.result : undefined);
  },
});

interface AddRequest {
  readonly transaction: CommandTransaction;
  readonly actor: RequestActor;
  readonly projectId: string;
  readonly measure: BoardSource;
  readonly scope: string;
}

async function add(request: AddRequest): Promise<string> {
  const { transaction, actor, measure, scope } = request;
  const { database } = transaction;
  const project = await loadProjectForWrite(database, actor, request.projectId);

  if (project.archivedAt !== null) {
    throw new ProjectArchivedError();
  }

  const now = new Date();
  const measured = await measureBoard(database, {
    projectId: project.id,
    source: measure,
    scope,
    now,
  });

  if (measured === null) {
    throw new BoardNotFoundError();
  }

  const title = describeMetricSource(measure);
  const added = await database
    .insertInto('metric')
    .values({
      accountId: actor.accountId,
      projectId: project.id,
      source: measure,
      externalId: scope,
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
        .where('source', '=', measure)
        .where('externalId', '=', scope)
        .executeTakeFirstOrThrow()
    ).id;
  }

  await recordReading(database, {
    metricId: added.id,
    item: { title, pictureUrl: null, figures: measured.figures },
    at: now,
  });

  transaction.appendEvent({
    accountId: actor.accountId,
    aggregateType: 'project',
    aggregateId: project.id,
    name: 'metrics.tracked',
    payload: { projectId: project.id, metricIds: [added.id], titles: [title] },
  });

  return added.id;
}
