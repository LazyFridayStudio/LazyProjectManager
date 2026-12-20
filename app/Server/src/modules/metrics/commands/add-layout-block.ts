import {
  addLayoutBlockCommand,
  createCommandSuccess,
  LAYOUT_BLOCK_LIMITS,
  LAYOUT_BLOCK_SIZES,
  type CommandSuccess,
} from '@lpm/shared';
import type { z } from 'zod';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand, type CommandTransaction } from '../../../cqrs/execute-command.js';
import type { RequestActor } from '../../../cqrs/request-context.js';
import { ProjectArchivedError } from '../../../domain/index.js';
import { authoriseWithinProject, loadProjectForWrite } from '../../projects/project-access.js';
import { nextPlace } from '../metric-access.js';
import { assertGoalIsOurs } from './layout-goal.js';

type Addition = z.output<typeof addLayoutBlockCommand.inputSchema>;

/**
 * Puts a divider, a heading, a note or a goal on a project's Metrics tab.
 *
 * `metric.manage`, as everything else on the tab is: the layout is the
 * project's. It goes at the foot of the tab, at the size its kind starts at,
 * as wide as asked within what its kind may be — so a divider can be added
 * already spanning the screen it was added from. A goal aims at a block this
 * project measures; any other is refused as not being there.
 */
export const addLayoutBlockHandler = defineCommandHandler({
  definition: addLayoutBlockCommand,

  async execute(input, context): Promise<CommandSuccess> {
    const actor = await authoriseWithinProject({
      context,
      handlerName: addLayoutBlockCommand.name,
      projectId: input.projectId,
      action: 'metric.manage',
    });

    const outcome = await executeCommand({
      database: context.database,
      commandName: addLayoutBlockCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: (transaction) => add({ transaction, actor, input }),
    });

    return createCommandSuccess(outcome.applied ? outcome.result : undefined);
  },
});

async function add(request: {
  readonly transaction: CommandTransaction;
  readonly actor: RequestActor;
  readonly input: Addition;
}): Promise<string> {
  const { transaction, actor, input } = request;
  const { database } = transaction;
  const project = await loadProjectForWrite(database, actor, input.projectId);

  if (project.archivedAt !== null) {
    throw new ProjectArchivedError();
  }

  if (input.goal !== undefined) {
    await assertGoalIsOurs(database, { goal: input.goal, projectId: project.id });
  }

  const size = LAYOUT_BLOCK_SIZES[input.kind];
  const limits = LAYOUT_BLOCK_LIMITS[input.kind];
  const added = await database
    .insertInto('metricLayoutBlock')
    .values({
      accountId: actor.accountId,
      projectId: project.id,
      kind: input.kind,
      text: input.text,
      metricId: input.goal?.metricId ?? null,
      figure: input.goal?.figure ?? null,
      target: input.goal?.target ?? null,
      place: await nextPlace(database, project.id),
      width: Math.min(Math.max(input.width ?? size.width, limits.width.least), limits.width.most),
      height: size.height,
      createdBy: actor.userId,
    })
    .returning('id')
    .executeTakeFirstOrThrow();

  transaction.appendEvent({
    accountId: actor.accountId,
    aggregateType: 'project',
    aggregateId: project.id,
    name: 'metrics.layoutBlockAdded',
    payload: { projectId: project.id, blockId: added.id, kind: input.kind },
  });

  return added.id;
}
