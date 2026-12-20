import {
  createCommandSuccess,
  editLayoutBlockCommand,
  NO_WORDS_BETWEEN,
  type CommandSuccess,
} from '@lpm/shared';
import type { z } from 'zod';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand, type CommandTransaction } from '../../../cqrs/execute-command.js';
import type { RequestActor } from '../../../cqrs/request-context.js';
import {
  InvariantViolatedError,
  LayoutBlockNotFoundError,
  ProjectArchivedError,
} from '../../../domain/index.js';
import { authoriseWithinProject, loadProjectForWrite } from '../../projects/project-access.js';
import { findLayoutBlock } from '../metric-access.js';
import { assertGoalIsOurs } from './layout-goal.js';

type Edit = z.output<typeof editLayoutBlockCommand.inputSchema>;

const GOAL_NEEDED = 'Say which figure the goal aims at, and how high.';
const GOAL_REFUSED = 'Only a goal aims at a figure.';

/**
 * Changes what a divider, heading, note or goal says, and what a goal aims at.
 *
 * `metric.manage`. Its kind stays what it was added as, and its cell and size
 * are the arrangement's. A goal is told what it aims at every time, so it can
 * never be left half-aimed; no other kind may be.
 */
export const editLayoutBlockHandler = defineCommandHandler({
  definition: editLayoutBlockCommand,

  async execute(input, context): Promise<CommandSuccess> {
    const place = await findLayoutBlock(context, editLayoutBlockCommand.name, input.blockId);
    const actor = await authoriseWithinProject({
      context,
      handlerName: editLayoutBlockCommand.name,
      projectId: place.projectId,
      action: 'metric.manage',
    });

    await executeCommand({
      database: context.database,
      commandName: editLayoutBlockCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: (transaction) => edit({ transaction, actor, input, projectId: place.projectId }),
    });

    return createCommandSuccess(input.blockId);
  },
});

async function edit(request: {
  readonly transaction: CommandTransaction;
  readonly actor: RequestActor;
  readonly input: Edit;
  readonly projectId: string;
}): Promise<void> {
  const { transaction, actor, input } = request;
  const { database } = transaction;
  const project = await loadProjectForWrite(database, actor, request.projectId);

  if (project.archivedAt !== null) {
    throw new ProjectArchivedError();
  }

  const block = await database
    .selectFrom('metricLayoutBlock')
    .select(['id', 'kind'])
    .where('id', '=', input.blockId)
    .forUpdate()
    .executeTakeFirst();

  if (block === undefined) {
    throw new LayoutBlockNotFoundError();
  }

  assertFitsTheKind(block.kind, input);

  if (input.goal !== undefined) {
    await assertGoalIsOurs(database, { goal: input.goal, projectId: project.id });
  }

  await database
    .updateTable('metricLayoutBlock')
    .set({
      text: input.text,
      metricId: input.goal?.metricId ?? null,
      figure: input.goal?.figure ?? null,
      target: input.goal?.target ?? null,
    })
    .where('id', '=', block.id)
    .execute();

  transaction.appendEvent({
    accountId: actor.accountId,
    aggregateType: 'project',
    aggregateId: project.id,
    name: 'metrics.layoutBlockEdited',
    payload: { projectId: project.id, blockId: block.id, kind: block.kind },
  });
}

/** What the add command's own checks say, asked again of a kind only the stored block knows. */
function assertFitsTheKind(kind: string, input: Edit): void {
  if (kind === 'goal' && input.goal === undefined) {
    throw new InvariantViolatedError(GOAL_NEEDED, { goal: GOAL_NEEDED });
  }

  if (kind !== 'goal' && input.goal !== undefined) {
    throw new InvariantViolatedError(GOAL_REFUSED, { goal: GOAL_REFUSED });
  }

  if (kind === 'heading' && input.text === '') {
    throw new InvariantViolatedError('Write the heading.', { text: 'Write the heading.' });
  }

  if (kind === 'verticalDivider' && input.text !== '') {
    throw new InvariantViolatedError(NO_WORDS_BETWEEN, { text: NO_WORDS_BETWEEN });
  }
}
