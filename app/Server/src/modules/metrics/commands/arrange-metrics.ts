import {
  arrangeMetricsCommand,
  blocksOverlap,
  createCommandSuccess,
  isBetweenColumns,
  isWithinLimits,
  LAYOUT_BLOCK_LIMITS,
  METRIC_BLOCK_LIMITS,
  type BlockLimits,
  type CommandSuccess,
} from '@lpm/shared';
import type { z } from 'zod';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand, type CommandTransaction } from '../../../cqrs/execute-command.js';
import type { RequestActor } from '../../../cqrs/request-context.js';
import {
  InvariantViolatedError,
  MetricNotFoundError,
  ProjectArchivedError,
} from '../../../domain/index.js';
import { authoriseWithinProject, loadProjectForWrite } from '../../projects/project-access.js';

type Arrangement = z.output<typeof arrangeMetricsCommand.inputSchema>;

type Placed = Arrangement['blocks'][number];

/** A block on the tab, from whichever table holds it, with how big its kind may be. */
interface Held {
  readonly id: string;
  readonly table: 'metric' | 'metricLayoutBlock';
  readonly limits: BlockLimits;
  /** A vertical divider: down the gap at its column's left edge, covering no cell. */
  readonly isBetween: boolean;
}

const TOO_BIG = 'That block cannot be that size.';
const ON_TOP = 'Two blocks cover the same cell.';
const NO_EDGE = 'A vertical divider runs between two columns.';

/**
 * Lays out a project's Metrics tab: where every block sits on the grid and how
 * much of it the block covers.
 *
 * `metric.manage`, because the layout is the project's — everybody who opens
 * the tab reads it the way it was arranged — not each reader's own.
 *
 * The blocks listed — measures and layout blocks alike — sit where they were
 * put, and read across the grid row by row. Each is held to the sizes its kind
 * may be: a divider one row, a measure two to eight. A vertical divider runs
 * down a column's left edge, the first column's excepted, and covers nothing,
 * so it is the one block another may sit beside in the same cell. Any the list
 * left out are taken off it, to be laid at the foot of the tab after the rest
 * in the order they had, so a block tracked in another tab a moment before the
 * drag is neither lost nor laid on top of another. A block that is not this
 * project's refuses the whole arrangement.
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

  const held = await loadHeld(transaction, project.id);
  const ours = new Map(held.map((block) => [block.id, block]));

  for (const block of input.blocks) {
    assertMayBe(ours.get(block.blockId), block);
  }

  assertNoneOnTop(input.blocks.filter((block) => ours.get(block.blockId)?.isBetween === false));

  const listed = new Set(input.blocks.map((block) => block.blockId));
  const leftOut = held.filter((block) => !listed.has(block.id));
  // Across each row, top to bottom: the order a reader, a screen reader, and a
  // screen too narrow for the layout all take them in.
  const readingOrder = [...input.blocks].sort(
    (first, second) => first.row - second.row || first.column - second.column,
  );

  for (const [place, block] of readingOrder.entries()) {
    await database
      .updateTable(ours.get(block.blockId)?.table ?? 'metric')
      .set({
        place,
        width: block.width,
        height: block.height,
        gridColumn: block.column,
        gridRow: block.row,
      })
      .where('id', '=', block.blockId)
      .execute();
  }

  for (const [index, block] of leftOut.entries()) {
    await database
      .updateTable(block.table)
      .set({
        place: input.blocks.length + index,
        gridColumn: null,
        gridRow: null,
      })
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

/**
 * Every block on the project's tab, locked for the arrangement, in the order
 * the tab had them: measures and layout blocks merged by their places.
 */
async function loadHeld(transaction: CommandTransaction, projectId: string): Promise<Held[]> {
  const { database } = transaction;
  const measures = await database
    .selectFrom('metric')
    .select(['id', 'place'])
    .where('projectId', '=', projectId)
    .orderBy('place')
    .orderBy('createdAt')
    .orderBy('title')
    .orderBy('id')
    .forUpdate()
    .execute();
  const layout = await database
    .selectFrom('metricLayoutBlock')
    .select(['id', 'place', 'kind'])
    .where('projectId', '=', projectId)
    .orderBy('place')
    .orderBy('createdAt')
    .orderBy('id')
    .forUpdate()
    .execute();

  return [
    ...measures.map((block) => ({
      id: block.id,
      place: block.place,
      table: 'metric' as const,
      limits: METRIC_BLOCK_LIMITS,
      isBetween: false,
    })),
    ...layout.map((block) => ({
      id: block.id,
      place: block.place,
      table: 'metricLayoutBlock' as const,
      limits: LAYOUT_BLOCK_LIMITS[block.kind],
      isBetween: isBetweenColumns(block.kind),
    })),
  ]
    .sort((first, second) => first.place - second.place)
    .map(({ id, table, limits, isBetween }) => ({ id, table, limits, isBetween }));
}

/** Refuses a block that is not this project's, and one stretched past what its kind may be. */
function assertMayBe(block: Held | undefined, placed: Placed): void {
  if (block === undefined) {
    throw new MetricNotFoundError();
  }

  if (!isWithinLimits(placed, block.limits)) {
    throw new InvariantViolatedError(TOO_BIG, { blocks: TOO_BIG });
  }

  // The grid's own left edge has nothing on the other side of it to divide.
  if (block.isBetween && placed.column === 0) {
    throw new InvariantViolatedError(NO_EDGE, { blocks: NO_EDGE });
  }
}

/** Refuses two blocks that cover a cell between them. */
function assertNoneOnTop(blocks: readonly Placed[]): void {
  const isOnTop = blocks.some((block, index) =>
    blocks.slice(index + 1).some((other) => blocksOverlap(block, other)),
  );

  if (isOnTop) {
    throw new InvariantViolatedError(ON_TOP, { blocks: ON_TOP });
  }
}
