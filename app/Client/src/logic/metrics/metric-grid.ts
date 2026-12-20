import {
  blocksOverlap,
  isBetweenColumns,
  LAYOUT_BLOCK_LIMITS,
  METRIC_BLOCK_LIMITS,
  MOST_GRID_COLUMNS,
  type BlockLimits,
  type MetricsView,
} from '@lpm/shared';

/**
 * The Metrics tab's grid at full size, on a screen as wide as it was made for:
 * twelve columns this wide, rows this tall, and this much between them.
 *
 * Every screen has the same twelve columns, so a layout is the same on all of
 * them. The grid is drawn at whatever width the tab has, and its columns, rows
 * and gaps grow or shrink with it, so every block keeps its shape and is only
 * bigger or smaller. The gap stops shrinking at `leastGap`, so blocks never
 * run into each other.
 *
 * Rows are short so a block can be stretched a little at a time; every block
 * starts four of them tall, which is a tile's picture, number, line and the
 * figures under it.
 *
 * A tab narrower than `stackBelow`, a phone's, has no room for twelve columns a
 * tile can be read in, so its blocks go one under another at its full width,
 * each with its rows at full size.
 */
export const GRID = {
  columns: MOST_GRID_COLUMNS,
  column: 252,
  row: 76,
  gap: 14,
  leastGap: 6,
  stackBelow: 700,
} as const;

/** How wide the grid is at full size: its columns and the gaps between them. */
const FULL_WIDTH = GRID.columns * GRID.column + (GRID.columns - 1) * GRID.gap;

/** The grid as it is drawn at some width, in pixels. */
export interface GridSize {
  readonly columns: number;
  readonly column: number;
  readonly row: number;
  readonly gap: number;
  /** Too narrow for the grid: its blocks one under another, and not arranged there. */
  readonly isStacked: boolean;
}

/** The grid drawn this many pixels wide. */
export function gridAt(width: number): GridSize {
  if (width < GRID.stackBelow) {
    return {
      columns: 1,
      column: Math.max(0, width),
      row: GRID.row,
      gap: GRID.gap,
      isStacked: true,
    };
  }

  const gap = Math.max(GRID.leastGap, (GRID.gap * width) / FULL_WIDTH);
  const column = (width - gap * (GRID.columns - 1)) / GRID.columns;

  return {
    columns: GRID.columns,
    column,
    row: (column * GRID.row) / GRID.column,
    gap,
    isStacked: false,
  };
}

/** One cell and the gap after it, across and down: how far a block travels to move a cell. */
export function stepOf(grid: GridSize): { readonly across: number; readonly down: number } {
  return { across: grid.column + grid.gap, down: grid.row + grid.gap };
}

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

/**
 * Where every block is drawn on a grid this many columns wide.
 *
 * A block that was put somewhere sits there, gaps and all. One not put
 * anywhere yet, which is every block on a tab nobody has arranged, is laid after
 * them, in the first gap it fits, so the tab is never drawn with a hole where
 * a new block could have gone.
 *
 * Two blocks that came to share a cell (one put back from the bin where
 * another has gone since) are drawn with the later one pushed down, in the
 * order they read, so nothing is ever drawn on top of anything.
 *
 * A vertical divider stays on the column edge it was put on, beside whatever
 * is there. One not put anywhere yet runs down the first edge at the foot of
 * the tab, to be dragged where it is wanted.
 *
 * A block past the grid's right edge, which the server never saves, is pulled
 * in to it, and cut to it if it is wider.
 */
export function layOut(blocks: readonly Block[], columns: number): PlacedBlock[] {
  const put = blocks.filter(isPut);
  const placed = settled(
    put.filter((block) => !block.isBetween).map((block) => insideOf(block, columns)),
  );
  const notYet = blocks.filter((block) => !isPut(block));
  const laid = packAfter(
    placed,
    notYet.filter((block) => !block.isBetween),
    columns,
  );
  const hasEdges = columns > 1;
  const lines = hasEdges ? put.filter((block) => block.isBetween && block.column < columns) : [];
  const newLines = hasEdges
    ? notYet
        .filter((block) => block.isBetween)
        .map((block) => ({ ...block, column: 1, row: bottomOf(placed) }))
    : [];

  return inReadingOrder([...laid, ...lines, ...newLines]);
}

/**
 * The blocks one under another across a tab too narrow for the grid, in the
 * order they read, each as tall as it is. Those not put anywhere yet come
 * last, and a vertical divider, with no columns to run between, is left out.
 */
export function stackUp(blocks: readonly Block[]): PlacedBlock[] {
  const covering = blocks.filter((block) => !block.isBetween);
  const inOrder = [
    ...inReadingOrder(covering.filter(isPut)),
    ...covering.filter((block) => !isPut(block)),
  ];
  let row = 0;

  return inOrder.map((block) => {
    const stacked = { ...block, column: 0, row, width: 1 };

    row += block.height;

    return stacked;
  });
}

/** Where every block is drawn at the grid's size: on its twelve columns, or one under another on a phone. */
export function drawnOn(blocks: readonly Block[], grid: GridSize): PlacedBlock[] {
  return grid.isStacked ? stackUp(blocks) : layOut(blocks, grid.columns);
}

/** A block pulled in from past the grid's right edge, and cut to the grid if it is wider. */
function insideOf(block: PlacedBlock, columns: number): PlacedBlock {
  const width = Math.min(block.width, columns);

  return { ...block, width, column: Math.min(block.column, columns - width) };
}

function isPut(block: Block): block is Block & PlacedBlock {
  return block.column !== null && block.row !== null;
}

/** Each block, in the order they read, pushed down off any that came to share its cells. */
function settled(blocks: readonly PlacedBlock[]): PlacedBlock[] {
  const done: PlacedBlock[] = [];

  for (const block of inReadingOrder(blocks)) {
    done.push(clearOf(block, done));
  }

  return done;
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
  /** The gap between two columns, as the grid is drawn now. */
  readonly gap: number;
  readonly columns: number;
  readonly lastRow: number;
}): Cell {
  const { offset, step, gap, columns, lastRow } = carried;
  // The gap before column n starts a gap short of n steps across.
  const edge = Math.round((offset.x + gap) / step.across);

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
