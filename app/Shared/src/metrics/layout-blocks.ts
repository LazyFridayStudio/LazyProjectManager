import { z } from 'zod';

import {
  BLOCK_HEIGHT,
  BLOCK_WIDTH,
  blockColumnSchema,
  blockRowSchema,
  MOST_GRID_COLUMNS,
} from './metric-blocks.js';
import { metricFigureSchema } from './metric-vocabulary.js';

/**
 * What else a Metrics tab can hold besides what it measures: blocks that lay
 * the measures out.
 *
 * - `divider`: a dashed line across the grid, with a label at its start if it
 *   is given one, splitting one part of the tab from the next.
 * - `verticalDivider`: a dashed line down the gap between two columns,
 *   splitting the blocks beside it. It covers no cell: its `column` is the
 *   column whose left edge it runs down, one to eleven.
 * - `heading`: a section's title, bigger than a divider's label, with no line.
 * - `note`: a few words of the project's own — a target, a reminder, what a
 *   part of the tab is for.
 * - `goal`: one figure of one tracked block against a number the project is
 *   aiming for.
 */
export const LAYOUT_BLOCK_KINDS = [
  'divider',
  'verticalDivider',
  'heading',
  'note',
  'goal',
] as const;

export const layoutBlockKindSchema = z.enum(LAYOUT_BLOCK_KINDS);

export type LayoutBlockKind = z.infer<typeof layoutBlockKindSchema>;

export const LAYOUT_BLOCK_LABELS: Readonly<Record<LayoutBlockKind, string>> = {
  divider: 'Divider',
  verticalDivider: 'Vertical divider',
  heading: 'Heading',
  note: 'Note',
  goal: 'Goal',
};

export function describeLayoutBlockKind(kind: LayoutBlockKind): string {
  return LAYOUT_BLOCK_LABELS[kind];
}

/** How small and how big a block may be, in cells of the grid. */
export interface BlockLimits {
  readonly width: { readonly least: number; readonly most: number };
  readonly height: { readonly least: number; readonly most: number };
}

/** Every block that measures something: one to four columns by two to eight rows. */
export const METRIC_BLOCK_LIMITS: BlockLimits = { width: BLOCK_WIDTH, height: BLOCK_HEIGHT };

/** The most rows a vertical divider runs down: the length of a tall tab, not of one block. */
export const MOST_VERTICAL_DIVIDER_ROWS = 40;

/**
 * How big each layout block may be. A divider is one row, a line with room
 * for its label, and as wide as the grid if wanted; a vertical divider one
 * column, which it does not cover, and as long as a tall tab; a heading one or
 * two rows; a note or a goal as small as one row.
 */
export const LAYOUT_BLOCK_LIMITS: Readonly<Record<LayoutBlockKind, BlockLimits>> = {
  divider: { width: { least: 1, most: MOST_GRID_COLUMNS }, height: { least: 1, most: 1 } },
  verticalDivider: {
    width: { least: 1, most: 1 },
    height: { least: 1, most: MOST_VERTICAL_DIVIDER_ROWS },
  },
  heading: { width: { least: 1, most: MOST_GRID_COLUMNS }, height: { least: 1, most: 2 } },
  note: { width: { least: 1, most: 6 }, height: { least: 1, most: 8 } },
  goal: { width: { least: 1, most: 4 }, height: { least: 1, most: 8 } },
};

/** The most any layout block may be, which is what the database holds it to. */
export const LAYOUT_BLOCK_MOST = {
  width: MOST_GRID_COLUMNS,
  height: MOST_VERTICAL_DIVIDER_ROWS,
} as const;

/** What each starts as, before anybody stretches it. */
export const LAYOUT_BLOCK_SIZES: Readonly<
  Record<LayoutBlockKind, { readonly width: number; readonly height: number }>
> = {
  divider: { width: 4, height: 1 },
  verticalDivider: { width: 1, height: 4 },
  heading: { width: 2, height: 1 },
  note: { width: 1, height: 2 },
  goal: { width: 1, height: 2 },
};

/**
 * Whether a kind of block runs down the gap between two columns rather than
 * sitting in cells, so it covers nothing and nothing pushes it.
 */
export function isBetweenColumns(kind: LayoutBlockKind): boolean {
  return kind === 'verticalDivider';
}

/** Why a vertical divider is refused words: it is only a line, and has nowhere to put them. */
export const NO_WORDS_BETWEEN = 'A vertical divider says nothing.';

/** Whether a size is one this kind of block may be. */
export function isWithinLimits(
  size: { readonly width: number; readonly height: number },
  limits: BlockLimits,
): boolean {
  return (
    size.width >= limits.width.least &&
    size.width <= limits.width.most &&
    size.height >= limits.height.least &&
    size.height <= limits.height.most
  );
}

/** The most a note may say: a few lines, not a document. */
export const MOST_LAYOUT_TEXT = 500;

export const layoutTextSchema = z.string().trim().max(MOST_LAYOUT_TEXT);

/** What a goal aims at: one figure of one tracked block, and the number it should reach. */
export const goalSchema = z.object({
  metricId: z.string().uuid(),
  figure: metricFigureSchema,
  target: z.number().int().positive().max(2_000_000_000),
});

export type Goal = z.infer<typeof goalSchema>;

/** A layout block as the tab draws it. */
export const layoutBlockSchema = z.object({
  id: z.string().uuid(),
  kind: layoutBlockKindSchema,
  /** A divider's label, a heading, a note's words, or what a goal is called. Empty when not given. */
  text: z.string(),
  /** What a goal aims at; null for every other kind. */
  goal: goalSchema.nullable(),
  width: z.number().int().min(1).max(LAYOUT_BLOCK_MOST.width),
  height: z.number().int().min(1).max(LAYOUT_BLOCK_MOST.height),
  /** Its cell, as a measure's is: null until the tab is arranged. */
  column: blockColumnSchema.nullable(),
  row: blockRowSchema.nullable(),
});

export type LayoutBlock = z.infer<typeof layoutBlockSchema>;
