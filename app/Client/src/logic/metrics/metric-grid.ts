import {
  blocksOverlap,
  isBetweenColumns,
  LAYOUT_BLOCK_LIMITS,
  METRIC_BLOCK_LIMITS,
  type BlockLimits,
  type MetricsView,
} from '@lpm/shared';

/**
 * The Metrics tab's grid: columns at least this wide, as many as fit, and rows
 * this tall, with this much between them.
 *
 * Rows are short so a block can be stretched a little at a time; every block
 * starts four of them tall, which is a tile's picture, number, line and the
 * figures under it.
 */
export const GRID = { leastColumn: 240, row: 76, gap: 14 } as const;

export interface BlockSize {
  readonly width: number;
  readonly height: number;
}

/** A cell of the grid, counted from nought: where a block's top-left corner sits. */
export interface Cell {
  readonly column: number;
  readonly row: number;
}

/**
 * One block of the tab — a measure, or a divider, heading, note or goal — how
 * big it is, how big its kind may be, and where it was put, if it was.
 */
export interface Block extends BlockSize {
  readonly blockId: string;
  readonly limits: BlockLimits;
  /**
   * A vertical divider: it runs down the gap at its column's left edge and
   * covers no cell, so it pushes nothing and nothing pushes it.
   */
  readonly isBetween: boolean;
  readonly column: number | null;
  readonly row: number | null;
}

/** A block where the tab draws it. */
export interface PlacedBlock extends BlockSize, Cell {
  readonly blockId: string;
  readonly limits: BlockLimits;
  readonly isBetween: boolean;
}

/**
 * The blocks, as the project laid them out: its measures, then the blocks that
 * lay them out. The order only tells where a block not put anywhere yet goes.
 */
export function blocksOf(view: Pick<MetricsView, 'metrics' | 'layoutBlocks'>): Block[] {
  const toBlock = (
    block: {
      readonly id: string;
      readonly column: number | null;
      readonly row: number | null;
    } & BlockSize,
    limits: BlockLimits,
    isBetween = false,
  ): Block => ({
    blockId: block.id,
    limits,
    isBetween,
    width: block.width,
    height: block.height,
    column: block.column,
    row: block.row,
  });

  return [
    ...view.metrics.map((metric) => toBlock(metric, METRIC_BLOCK_LIMITS)),
    ...view.layoutBlocks.map((block) =>
      toBlock(block, LAYOUT_BLOCK_LIMITS[block.kind], isBetweenColumns(block.kind)),
    ),
  ];
}

/** How many columns fit across this many pixels: one at the least, on a phone. */
export function columnsAcross(pixels: number): number {
  return Math.max(1, Math.floor((pixels + GRID.gap) / (GRID.leastColumn + GRID.gap)));
}

/** The tab as a grid of some width draws it. */
export interface Layout {
  readonly blocks: readonly PlacedBlock[];
  /**
   * Whether every block put somewhere is where it was put. False on a screen
   * too narrow for the layout, which draws the blocks as near to it as it can,
   * and on which it is not rearranged: saving that would undo the layout for
   * every wider screen.
   */
  readonly isAsLaidOut: boolean;
}

/**
 * Where every block is drawn on a grid this many columns wide.
 *
 * A block that was put somewhere sits there, gaps and all. One not put
 * anywhere yet — every block, on a tab nobody has arranged — is laid after
 * them, in the first gap it fits, so the tab is never drawn with a hole where
 * a new block could have gone.
 *
 * Two blocks that came to share a cell — one put back from the bin where
 * another has gone since — are drawn with the later one pushed down, in the
 * order they read, so nothing is ever drawn on top of anything.
 *
 * A vertical divider stays on the column edge it was put on, beside whatever
 * is there. One not put anywhere yet runs down the first edge at the foot of
 * the tab, to be dragged where it is wanted.
 *
 * On a grid too narrow for the layout, each block is pulled in from the right
 * edge and the ones it then lands on are pushed down, which on a phone is
 * every block, one under another, in the order they read. Vertical dividers
 * are left out there: the columns they ran between are not.
 */
export function layOut(blocks: readonly Block[], columns: number): Layout {
  const put = blocks.filter(isPut);
  const isAsLaidOut = put.every((block) => block.column + block.width <= columns);
  // Pulling in moves nothing on a grid wide enough; settling still does.
  const placed = fitted(
    put.filter((block) => !block.isBetween),
    columns,
  );
  const notYet = blocks.filter((block) => !isPut(block));
  const laid = packAfter(
    placed,
    notYet.filter((block) => !block.isBetween),
    columns,
  );
  const hasEdges = isAsLaidOut && columns > 1;
  const lines = hasEdges ? put.filter((block) => block.isBetween) : [];
  const newLines = hasEdges
    ? notYet
        .filter((block) => block.isBetween)
        .map((block) => ({ ...block, column: 1, row: bottomOf(placed) }))
    : [];

  return { blocks: inReadingOrder([...laid, ...lines, ...newLines]), isAsLaidOut };
}

function isPut(block: Block): block is Block & PlacedBlock {
  return block.column !== null && block.row !== null;
}

function fitted(blocks: readonly PlacedBlock[], columns: number): PlacedBlock[] {
  const settled: PlacedBlock[] = [];

  for (const block of inReadingOrder(blocks)) {
    const width = Math.min(block.width, columns);
    const pulledIn = { ...block, width, column: Math.min(block.column, columns - width) };

    settled.push(clearOf(pulledIn, settled));
  }

  return settled;
}

/** Blocks laid after the ones already placed, each in the first gap it fits. */
function packAfter(
  placed: readonly PlacedBlock[],
  blocks: readonly Block[],
  columns: number,
): PlacedBlock[] {
  const laid = [...placed];
  const firstRow = bottomOf(placed);

  for (const block of blocks) {
    laid.push(firstGap(block, { laid, firstRow, columns }));
  }

  return laid;
}

/** The first cell from this row on, across each row in turn, where the block covers nothing. */
function firstGap(
  block: Block,
  grid: {
    readonly laid: readonly PlacedBlock[];
    readonly firstRow: number;
    readonly columns: number;
  },
): PlacedBlock {
  const width = Math.min(block.width, grid.columns);

  // A row below every block is always clear, so this ends.
  for (let row = grid.firstRow; ; row += 1) {
    for (let column = 0; column + width <= grid.columns; column += 1) {
      const here = { ...block, width, column, row };

      if (!grid.laid.some((other) => blocksOverlap(here, other))) {
        return here;
      }
    }
  }
}

/** The row under the lowest block: where a grid of these ends. */
export function bottomOf(blocks: readonly PlacedBlock[]): number {
  return Math.max(0, ...blocks.map((block) => block.row + block.height));
}

/** Across each row, top to bottom: the order a reader and the keyboard take them in. */
export function inReadingOrder<TBlock extends Cell>(blocks: readonly TBlock[]): TBlock[] {
  return [...blocks].sort(
    (first, second) => first.row - second.row || first.column - second.column,
  );
}

/** A block moved down until it covers none of these. */
function clearOf(block: PlacedBlock, others: readonly PlacedBlock[]): PlacedBlock {
  let row = block.row;
  let covered = others.filter((other) => blocksOverlap({ ...block, row }, other));

  while (covered.length > 0) {
    row = bottomOf(covered);
    covered = others.filter((other) => blocksOverlap({ ...block, row }, other));
  }

  return { ...block, row };
}

/**
 * The blocks with one held where it is, and every block it then covers pushed
 * down out of its way, and any those land on pushed down in turn.
 *
 * Nothing is pulled up into the room a block leaves: a gap is kept as it was
 * left, which is what lets a block be parked anywhere.
 */
function settledAround(blocks: readonly PlacedBlock[], heldId: string): PlacedBlock[] {
  const held = blocks.filter((block) => block.blockId === heldId);
  const settled = [...held];

  for (const block of inReadingOrder(blocks.filter((each) => each.blockId !== heldId))) {
    settled.push(
      block.isBetween
        ? block
        : clearOf(
            block,
            settled.filter((other) => !other.isBetween),
          ),
    );
  }

  return inReadingOrder(settled);
}

/** A block put in another cell, the blocks it lands on pushed down out of its way. */
export function moveTo(blocks: readonly PlacedBlock[], blockId: string, cell: Cell): PlacedBlock[] {
  return settledAround(
    blocks.map((block) => (block.blockId === blockId ? { ...block, ...cell } : block)),
    blockId,
  );
}

/**
 * A block at a new size, never past the grid's right edge, the blocks it now
 * covers pushed down out of its way.
 */
export function resizeTo(
  blocks: readonly PlacedBlock[],
  stretched: { readonly blockId: string; readonly size: BlockSize },
  columns: number,
): PlacedBlock[] {
  const { blockId, size } = stretched;

  return settledAround(
    blocks.map((block) =>
      block.blockId === blockId
        ? { ...block, ...size, width: Math.max(1, Math.min(size.width, columns - block.column)) }
        : block,
    ),
    blockId,
  );
}

/**
 * The cell a block carried this far from the grid's top-left corner would land
 * in: the nearest, kept on the grid, and no lower than the row under every
 * other block, so it is never dropped into a void.
 *
 * `step` is one cell and the gap after it, across and down.
 */
export function cellUnder(carried: {
  readonly offset: { readonly x: number; readonly y: number };
  readonly step: { readonly across: number; readonly down: number };
  readonly width: number;
  readonly columns: number;
  readonly lastRow: number;
}): Cell {
  const { offset, step, width, columns, lastRow } = carried;

  return {
    column: Math.min(Math.max(0, Math.round(offset.x / step.across)), Math.max(0, columns - width)),
    row: Math.min(Math.max(0, Math.round(offset.y / step.down)), lastRow),
  };
}

/**
 * The column edge a vertical divider carried this far would land on: the
 * nearest one inside the grid, never its own outer edges, and no lower than the
 * row under every other block.
 *
 * `offset` is where the carried line's own left side is: the gap before the
 * column it lands at.
 */
export function edgeUnder(carried: {
  readonly offset: { readonly x: number; readonly y: number };
  readonly step: { readonly across: number; readonly down: number };
  readonly columns: number;
  readonly lastRow: number;
}): Cell {
  const { offset, step, columns, lastRow } = carried;
  // The gap before column n starts a gap short of n steps across.
  const edge = Math.round((offset.x + GRID.gap) / step.across);

  return {
    column: Math.min(Math.max(1, edge), Math.max(1, columns - 1)),
    row: Math.min(Math.max(0, Math.round(offset.y / step.down)), lastRow),
  };
}

/** Whether two layouts put the same blocks in the same cells at the same sizes. */
export function isSameLayout(first: readonly Block[], second: readonly Block[]): boolean {
  const others = new Map(second.map((block) => [block.blockId, block]));

  return (
    first.length === second.length &&
    first.every((block) => {
      const other = others.get(block.blockId);

      return (
        other?.column === block.column &&
        other.row === block.row &&
        other.width === block.width &&
        other.height === block.height
      );
    })
  );
}

/** A size kept inside what a block of its kind may be. */
export function withinTheGrid(size: BlockSize, limits: BlockLimits): BlockSize {
  return {
    width: Math.min(Math.max(size.width, limits.width.least), limits.width.most),
    height: Math.min(Math.max(size.height, limits.height.least), limits.height.most),
  };
}

/**
 * The size a block is stretched to by dragging its corner: the size it had,
 * and however many whole cells the pointer has travelled, rounded to the
 * nearest, so it snaps to the grid as it goes.
 *
 * `step` is one cell and the gap after it, across and down.
 */
export function sizeAfterStretch(stretch: {
  readonly from: BlockSize;
  readonly moved: { readonly x: number; readonly y: number };
  readonly step: { readonly across: number; readonly down: number };
  /** The columns from the block's left edge to the grid's right one: it stops there. */
  readonly room: number;
  readonly limits: BlockLimits;
}): BlockSize {
  const { from, moved, step, room, limits } = stretch;

  return withinTheGrid(
    {
      width: Math.min(from.width + Math.round(moved.x / step.across), room),
      height: from.height + Math.round(moved.y / step.down),
    },
    limits,
  );
}

/** The arrow keys, and the cell each one steps to: what moves and stretches a block from the keyboard. */
const ARROW_STEPS: Readonly<Record<string, { readonly x: number; readonly y: number }>> = {
  ArrowRight: { x: 1, y: 0 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowDown: { x: 0, y: 1 },
  ArrowUp: { x: 0, y: -1 },
};

/** The cell an arrow key steps to, across and down, or null for any other key. */
export function arrowStep(key: string): { readonly x: number; readonly y: number } | null {
  return ARROW_STEPS[key] ?? null;
}

/** The size an arrow key on a block's corner makes it, or null for any other key. */
export function sizeAfterKey(
  block: BlockSize & { readonly limits: BlockLimits },
  key: string,
): BlockSize | null {
  const change = arrowStep(key);

  if (change === null) {
    return null;
  }

  return withinTheGrid(
    { width: block.width + change.x, height: block.height + change.y },
    block.limits,
  );
}
