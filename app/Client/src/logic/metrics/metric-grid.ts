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
 * On a grid too narrow for the layout, each band of it — the blocks whose rows
 * run into each other — that is too wide wraps: the blocks past the right edge
 * go on a new row under the rest, in the order and with the gaps they had, and
 * everything under the band moves down to make room. A band that fits is drawn
 * as it was laid out. A band never breaks through a block, nor between blocks
 * that share a column, and one block wider than the grid is cut to it. On a
 * phone that is every block, one under another.
 *
 * A vertical divider stays where its edge is still between two of its
 * columns, and is left out where the wrap broke the row it ran down.
 */
export function layOut(blocks: readonly Block[], columns: number): Layout {
  const put = blocks.filter(isPut);
  const isAsLaidOut = put.every((block) => block.column + block.width <= columns);
  const bands = wrapped(settled(put.filter((block) => !block.isBetween)), columns);
  const placed = bands.flatMap((band) => band.blocks);
  const notYet = blocks.filter((block) => !isPut(block));
  const laid = packAfter(
    placed,
    notYet.filter((block) => !block.isBetween),
    columns,
  );
  const hasEdges = columns > 1;
  const lines = hasEdges
    ? put.flatMap((block) => (block.isBetween ? lineAfterWrap(block, { bands, columns }) : []))
    : [];
  const newLines =
    hasEdges && isAsLaidOut
      ? notYet
          .filter((block) => block.isBetween)
          .map((block) => ({ ...block, column: 1, row: bottomOf(placed) }))
      : [];

  return { blocks: inReadingOrder([...laid, ...lines, ...newLines]), isAsLaidOut };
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

/** A band as it was laid out: blocks whose rows run into each other. */
interface LaidBand {
  readonly top: number;
  readonly bottom: number;
  readonly blocks: readonly PlacedBlock[];
}

/**
 * A band as it is drawn: from `top` down to `bottom`, on one shelf where it
 * fits and more where it wrapped.
 */
interface Band {
  readonly laid: LaidBand;
  readonly top: number;
  readonly bottom: number;
  readonly shelves: readonly Shelf[];
  readonly blocks: readonly PlacedBlock[];
}

/**
 * One row a band is drawn as: the band's columns it holds, from `start` up to
 * `end`, the row its blocks' tops were laid out from (`laidTop`), and where it
 * is drawn.
 */
interface Shelf {
  readonly start: number;
  readonly end: number;
  readonly laidTop: number;
  readonly top: number;
  readonly height: number;
  /** Whether a block wider than the grid was cut to fit it: nothing is between its columns then. */
  readonly isCut: boolean;
}

/** Blocks that share a column: a band breaks between these and never through one. */
interface Run {
  readonly start: number;
  readonly end: number;
  readonly blocks: readonly PlacedBlock[];
}

/** The layout cut into bands, each wrapped to the grid and pushed down by the wrapping above it. */
function wrapped(blocks: readonly PlacedBlock[], columns: number): Band[] {
  const bands: Band[] = [];
  let pushedDown = 0;

  for (const laid of bandsOf(blocks)) {
    const band = drawnOnShelves(laid, { columns, top: laid.top + pushedDown });

    bands.push(band);
    pushedDown = band.bottom - laid.bottom;
  }

  return bands;
}

/** The blocks gathered into bands, top to bottom. */
function bandsOf(blocks: readonly PlacedBlock[]): LaidBand[] {
  const bands: { top: number; bottom: number; blocks: PlacedBlock[] }[] = [];

  for (const block of [...blocks].sort((first, second) => first.row - second.row)) {
    const last = bands.at(-1);

    if (last !== undefined && block.row < last.bottom) {
      last.bottom = Math.max(last.bottom, block.row + block.height);
      last.blocks.push(block);
    } else {
      bands.push({ top: block.row, bottom: block.row + block.height, blocks: [block] });
    }
  }

  return bands;
}

/** A band's blocks, left to right, gathered where they share a column. */
function runsOf(blocks: readonly PlacedBlock[]): Run[] {
  const runs: { start: number; end: number; blocks: PlacedBlock[] }[] = [];

  for (const block of [...blocks].sort((first, second) => first.column - second.column)) {
    const last = runs.at(-1);

    if (last !== undefined && block.column < last.end) {
      last.end = Math.max(last.end, block.column + block.width);
      last.blocks.push(block);
    } else {
      runs.push({ start: block.column, end: block.column + block.width, blocks: [block] });
    }
  }

  return runs;
}

/**
 * A band's runs set along a shelf until the next would pass the grid's right
 * edge, which starts a shelf under it.
 *
 * The first shelf keeps the columns the band was laid out in, gap on the left
 * and all; one under it starts at its first block.
 */
function shelvedRuns(band: LaidBand, columns: number): Run[][] {
  const shelves: Run[][] = [];

  for (const run of runsOf(band.blocks)) {
    const shelf = shelves.at(-1);
    const start = shelves.length === 1 ? 0 : (shelf?.[0]?.start ?? 0);

    if (shelf !== undefined && run.end - start <= columns) {
      shelf.push(run);
    } else {
      shelves.push([run]);
    }
  }

  return shelves;
}

/** A band drawn from this row down, a shelf under another until all of it is drawn. */
function drawnOnShelves(
  laid: LaidBand,
  grid: { readonly columns: number; readonly top: number },
): Band {
  const shelves: Shelf[] = [];
  const blocks: PlacedBlock[] = [];
  let top = grid.top;

  for (const [index, runs] of shelvedRuns(laid, grid.columns).entries()) {
    const start = index === 0 ? 0 : (runs[0]?.start ?? 0);
    const end = Math.max(...runs.map((run) => run.end));
    const onShelf = runs.flatMap((run) => run.blocks);
    const laidTop = Math.min(...onShelf.map((block) => block.row));
    const isCut = end - start > grid.columns;
    const moved = onShelf.map((block) => ({
      ...block,
      column: block.column - start,
      row: top + block.row - laidTop,
    }));
    const drawn = isCut ? cutToFit(moved, grid.columns) : moved;
    const height = bottomOf(drawn) - top;

    shelves.push({ start, end, laidTop, top, height, isCut });
    blocks.push(...drawn);
    top += height;
  }

  return { laid, top: grid.top, bottom: top, shelves, blocks };
}

/** Blocks wider than the grid cut to it and pulled in from its right edge, then pushed down off each other. */
function cutToFit(blocks: readonly PlacedBlock[], columns: number): PlacedBlock[] {
  return settled(
    blocks.map((block) => {
      const width = Math.min(block.width, columns);

      return { ...block, width, column: Math.min(block.column, columns - width) };
    }),
  );
}

function isWrapped(band: Band): boolean {
  return band.shelves.length > 1 || band.shelves.some((shelf) => shelf.isCut);
}

/**
 * Where a vertical divider is drawn once the bands are wrapped, if anywhere.
 *
 * Beside bands drawn as they were laid out, it stays on its edge, moved down
 * with them, while that edge is still inside the grid. Down a band that
 * wrapped, it stays only where its edge is inside one shelf, cut to that
 * shelf's rows. Down more than one band, where any of them wrapped, it is left
 * out.
 */
function lineAfterWrap(
  line: PlacedBlock,
  layout: { readonly bands: readonly Band[]; readonly columns: number },
): PlacedBlock[] {
  const { bands, columns } = layout;
  const lineBottom = line.row + line.height;
  const crossed = bands.filter((band) => band.laid.top < lineBottom && band.laid.bottom > line.row);

  if (!crossed.some(isWrapped)) {
    // How far the bands above it, or the ones it runs down, were pushed.
    const first = crossed[0] ?? bands.filter((band) => band.laid.bottom <= line.row).at(-1);
    const pushedDown =
      first === undefined
        ? 0
        : crossed.length > 0
          ? first.top - first.laid.top
          : first.bottom - first.laid.bottom;

    return line.column < columns ? [{ ...line, row: line.row + pushedDown }] : [];
  }

  const shelf =
    crossed.length === 1
      ? crossed[0]?.shelves.find(
          (each) => !each.isCut && each.start < line.column && line.column < each.end,
        )
      : undefined;

  if (shelf === undefined) {
    return [];
  }

  const top = Math.max(shelf.top, shelf.top + line.row - shelf.laidTop);
  const bottom = Math.min(shelf.top + shelf.height, shelf.top + lineBottom - shelf.laidTop);

  return bottom > top
    ? [{ ...line, column: line.column - shelf.start, row: top, height: bottom - top }]
    : [];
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
