import { sql } from '@lpm/database';
import {
  createCommandSuccess,
  setMetricReadIntervalCommand,
  type CommandSuccess,
} from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand, type CommandTransaction } from '../../../cqrs/execute-command.js';
import type { RequestActor } from '../../../cqrs/request-context.js';
import { ProjectArchivedError } from '../../../domain/index.js';
import { authoriseWithinProject, loadProjectForWrite } from '../../projects/project-access.js';

/**
 * Chooses how often a project's metrics are read.
 *
 * `metric.manage`. Every block is made due again one new interval after its
 * last reading — or straight away, for one never read — so a shorter interval
 * is felt at once, and a longer one leaves a block that was just read alone
 * until it has waited out the difference.
 */
export const setMetricReadIntervalHandler = defineCommandHandler({
  definition: setMetricReadIntervalCommand,

  async execute(input, context): Promise<CommandSuccess> {
    const actor = await authoriseWithinProject({
      context,
      handlerName: setMetricReadIntervalCommand.name,
      projectId: input.projectId,
      action: 'metric.manage',
    });

    await executeCommand({
      database: context.database,
      commandName: setMetricReadIntervalCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: (transaction) =>
        chooseInterval({
          transaction,
          actor,
          projectId: input.projectId,
          minutes: input.minutes,
        }),
    });

    return createCommandSuccess(input.projectId);
  },
});

interface IntervalRequest {
  readonly transaction: CommandTransaction;
  readonly actor: RequestActor;
  readonly projectId: string;
  readonly minutes: number;
}

async function chooseInterval(request: IntervalRequest): Promise<void> {
  const { transaction, actor, minutes } = request;
  const { database } = transaction;
  const project = await loadProjectForWrite(database, actor, request.projectId);

  if (project.archivedAt !== null) {
    throw new ProjectArchivedError();
  }

  await database
    .insertInto('projectMetricSchedule')
    .values({
      projectId: project.id,
      accountId: actor.accountId,
      readEveryMinutes: minutes,
      setBy: actor.userId,
    })
    .onConflict((conflict) =>
      conflict
        .column('projectId')
        .doUpdateSet({ readEveryMinutes: minutes, setBy: actor.userId, setAt: new Date() }),
    )
    .execute();

  // Raw, so the columns are snake_case: the plugin does not reach inside it.
  await sql`
    update metric
    set next_read_at = coalesce(read_at, now()) + make_interval(mins => ${minutes})
    where project_id = ${project.id}
  `.execute(database);

  transaction.appendEvent({
    accountId: actor.accountId,
    aggregateType: 'project',
    aggregateId: project.id,
    name: 'metrics.readIntervalSet',
    payload: { projectId: project.id, minutes },
  });
}
