import { BLOCK_HEIGHT, BLOCK_WIDTH, type MetricSummary } from '@lpm/shared';

/**
 * The Metrics tab's grid: columns at least this wide, as many as fit, and rows
 * this tall, with this much between them.
 *
 * Rows are short so a block can be stretched a little at a time; every block
 * starts four of them tall, which is a tile's picture, number, line and the
 * figures under it.
 */
export const GRID = { leastColumn: 240, row: 76, gap: 14 } as const;

/** One block of the tab: which metric, and how many columns and rows it covers. */
export interface Block {
  readonly metricId: string;
  readonly width: number;
  readonly height: number;
}

export interface BlockSize {
  readonly width: number;
  readonly height: number;
}

/** The blocks, as the project laid them out. */
export function blocksOf(metrics: readonly MetricSummary[]): Block[] {
  return metrics.map((metric) => ({
    metricId: metric.id,
    width: metric.width,
    height: metric.height,
  }));
}

/** Whether two layouts are the same blocks, in the same order, at the same sizes. */
export function isSameLayout(first: readonly Block[], second: readonly Block[]): boolean {
  return (
    first.length === second.length &&
    first.every((block, index) => {
      const other = second[index];

      return (
        other?.metricId === block.metricId &&
        other.width === block.width &&
        other.height === block.height
      );
    })
  );
}

/** How many columns fit across this many pixels: one at the least, on a phone. */
export function columnsAcross(pixels: number): number {
  return Math.max(1, Math.floor((pixels + GRID.gap) / (GRID.leastColumn + GRID.gap)));
}

/**
 * The columns a block spans on a grid this many columns wide.
 *
 * Never more than there are: a block stretched to four on a wide screen is the
 * whole width of a narrow one rather than a grid that runs off the edge.
 */
export function spanAcross(block: BlockSize, columns: number): number {
  return Math.min(block.width, columns);
}

/** A block moved to where another one is, every other block keeping its order. */
export function moveBlock(blocks: readonly Block[], movedId: string, toId: string): Block[] {
  const from = blocks.findIndex((block) => block.metricId === movedId);
  const to = blocks.findIndex((block) => block.metricId === toId);
  const moved = blocks[from];

  if (moved === undefined || to === -1 || from === to) {
    return [...blocks];
  }

  const without = blocks.filter((block) => block.metricId !== movedId);

  return [...without.slice(0, to), moved, ...without.slice(to)];
}

/** One block at a new size, the rest as they were. */
export function resizeBlock(blocks: readonly Block[], metricId: string, size: BlockSize): Block[] {
  return blocks.map((block) => (block.metricId === metricId ? { ...block, ...size } : block));
}

/** A size kept inside what the grid allows. */
export function withinTheGrid(size: BlockSize): BlockSize {
  return {
    width: Math.min(Math.max(size.width, BLOCK_WIDTH.least), BLOCK_WIDTH.most),
    height: Math.min(Math.max(size.height, BLOCK_HEIGHT.least), BLOCK_HEIGHT.most),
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
  /** As many as the grid has now: a block cannot be stretched past its edge. */
  readonly columns: number;
}): BlockSize {
  const { from, moved, step, columns } = stretch;
  const across = Math.round(moved.x / step.across);

  return withinTheGrid({
    // Not stretched across, it keeps the width it was given: four columns on a
    // wide screen stays four, though a narrow one draws it as two.
    width: across === 0 ? from.width : Math.min(spanAcross(from, columns) + across, columns),
    height: from.height + Math.round(moved.y / step.down),
  });
}

/** The keys that stretch a block from its corner, a cell at a time. */
const KEY_STRETCH: Readonly<Record<string, { readonly x: number; readonly y: number }>> = {
  ArrowRight: { x: 1, y: 0 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowDown: { x: 0, y: 1 },
  ArrowUp: { x: 0, y: -1 },
};

/** The size an arrow key on a block's corner makes it, or null for any other key. */
export function sizeAfterKey(size: BlockSize, key: string): BlockSize | null {
  const change = KEY_STRETCH[key];

  if (change === undefined) {
    return null;
  }

  return withinTheGrid({ width: size.width + change.x, height: size.height + change.y });
}
