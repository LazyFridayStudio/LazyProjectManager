import { arrangeMetricsCommand, createCommandSuccess, type CommandSuccess } from '@lpm/shared';
import type { z } from 'zod';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand, type CommandTransaction } from '../../../cqrs/execute-command.js';
import type { RequestActor } from '../../../cqrs/request-context.js';
import { MetricNotFoundError, ProjectArchivedError } from '../../../domain/index.js';
import { authoriseWithinProject, loadProjectForWrite } from '../../projects/project-access.js';

type Arrangement = z.output<typeof arrangeMetricsCommand.inputSchema>;

/**
 * Lays out a project's Metrics tab: every block's place on the grid and how
 * much of it the block covers.
 *
 * `metric.manage`, because the layout is the project's — everybody who opens
 * the tab reads it the way it was arranged — not each reader's own.
 *
 * The blocks listed take the first places, in the order listed; any the list
 * left out follow them in the order they had, so a block tracked in another tab
 * a moment before the drag is not lost or dropped on top of another. A block
 * that is not this project's refuses the whole arrangement.
 */
export const arrangeMetricsHandler = defineCommandHandler({
  definition: arrangeMetricsCommand,

  async execute(input, context): Promise<CommandSuccess> {
    const actor = await authoriseWithinProject({
      context,
      handlerName: arrangeMetricsCommand.name,
      projectId: input.projectId,
      action: 'metric.manage',
    });

    await executeCommand({
      database: context.database,
      commandName: arrangeMetricsCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: (transaction) => arrange({ transaction, actor, input }),
    });

    return createCommandSuccess(input.projectId);
  },
});

async function arrange(request: {
  readonly transaction: CommandTransaction;
  readonly actor: RequestActor;
  readonly input: Arrangement;
}): Promise<void> {
  const { transaction, actor, input } = request;
  const { database } = transaction;
  const project = await loadProjectForWrite(database, actor, input.projectId);

  if (project.archivedAt !== null) {
    throw new ProjectArchivedError();
  }

  const blocks = await database
    .selectFrom('metric')
    .select('id')
    .where('projectId', '=', project.id)
    .orderBy('place')
    .orderBy('createdAt')
    .orderBy('title')
    .orderBy('id')
    .forUpdate()
    .execute();
  const ours = new Set(blocks.map((block) => block.id));

  if (input.blocks.some((block) => !ours.has(block.metricId))) {
    throw new MetricNotFoundError();
  }

  const listed = new Set(input.blocks.map((block) => block.metricId));
  const leftOut = blocks.filter((block) => !listed.has(block.id));

  for (const [place, block] of input.blocks.entries()) {
    await database
      .updateTable('metric')
      .set({ place, width: block.width, height: block.height })
      .where('id', '=', block.metricId)
      .execute();
  }

  for (const [index, block] of leftOut.entries()) {
    await database
      .updateTable('metric')
      .set({ place: input.blocks.length + index })
      .where('id', '=', block.id)
      .execute();
  }

  transaction.appendEvent({
    accountId: actor.accountId,
    aggregateType: 'project',
    aggregateId: project.id,
    name: 'metrics.arranged',
    payload: { projectId: project.id, blocks: input.blocks.length },
  });
}
