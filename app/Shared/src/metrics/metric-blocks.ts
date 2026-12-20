import { z } from 'zod';

import type { MetricReading, MetricSample } from './metric-history.js';
import { METRIC_FIGURES, type MetricFigure, type MetricFigures } from './metric-vocabulary.js';

/**
 * How big a block on the Metrics tab may be, in cells of its grid: one to four
 * columns across, and two to eight rows down.
 *
 * A row is a short step, so a block can be stretched a little at a time; two
 * of them is the least a tile still says anything in.
 */
export const BLOCK_WIDTH = { least: 1, most: 4 } as const;
export const BLOCK_HEIGHT = { least: 2, most: 8 } as const;

/** What every block starts as, so a tab of them stands level until somebody stretches one. */
export const DEFAULT_BLOCK_SIZE = { width: 1, height: 4 } as const;

export const blockWidthSchema = z.number().int().min(BLOCK_WIDTH.least).max(BLOCK_WIDTH.most);
export const blockHeightSchema = z.number().int().min(BLOCK_HEIGHT.least).max(BLOCK_HEIGHT.most);

/**
 * The Metrics tab's columns: every screen draws the grid twelve columns wide,
 * scaled to the width it has, so a layout is the same on all of them. No block
 * reaches past the last column.
 */
export const MOST_GRID_COLUMNS = 12;

/**
 * Where a block may sit, counted from nought: its left column, and its top
 * row. A block is put anywhere on the grid, gaps and all, not packed up
 * against the one before it.
 */
export const BLOCK_COLUMN = { least: 0, most: MOST_GRID_COLUMNS - 1 } as const;
export const BLOCK_ROW = { least: 0, most: 999 } as const;

export const blockColumnSchema = z.number().int().min(BLOCK_COLUMN.least).max(BLOCK_COLUMN.most);
export const blockRowSchema = z.number().int().min(BLOCK_ROW.least).max(BLOCK_ROW.most);

/** A block where it sits on the grid, and how much of it it covers. */
export interface BlockSpot {
  readonly column: number;
  readonly row: number;
  readonly width: number;
  readonly height: number;
}

/** Whether two blocks cover a cell in common. */
export function blocksOverlap(first: BlockSpot, second: BlockSpot): boolean {
  return (
    first.column < second.column + second.width &&
    second.column < first.column + first.width &&
    first.row < second.row + second.height &&
    second.row < first.row + first.height
  );
}

/** Every figure in any of these, added up. A figure none of them has is absent, not nought. */
export function addUpFigures(every: readonly MetricFigures[]): MetricFigures {
  const total: MetricFigures = {};

  for (const figures of every) {
    for (const figure of METRIC_FIGURES) {
      const value = figures[figure];

      if (value !== undefined) {
        total[figure] = (total[figure] ?? 0) + value;
      }
    }
  }

  return total;
}

/**
 * Several items' readings, added up a day at a time: what the overview draws.
 *
 * On a day an item was not read, it counts as it last was. Before its first
 * reading it counts as that first reading, so tracking another item is not
 * drawn as a leap of growth on the day it was added: the line moves by what
 * the items gained, and ends on their total.
 */
export function addUpReadings(histories: readonly (readonly MetricReading[])[]): MetricReading[] {
  return addUp(
    histories.map((history) => history.map(({ day, figures }) => ({ at: day, figures }))),
  ).map(({ at, figures }) => ({ day: at, figures }));
}

/** Several items' samples, added up a moment at a time, as `addUpReadings` adds up days. */
export function addUpSamples(histories: readonly (readonly MetricSample[])[]): MetricSample[] {
  return addUp(histories);
}

interface Moment {
  /** A day or an ISO moment: either sorts as text in the order it happened. */
  readonly at: string;
  readonly figures: MetricFigures;
}

/**
 * One figure of one item, every time it was read, oldest first, and how far
 * along them the adding up has come.
 *
 * Figure by figure, since a figure can start later than its item: likes arrive
 * with a Steam key.
 */
interface Track {
  readonly figure: MetricFigure;
  readonly points: readonly { readonly at: string; readonly value: number }[];
  passed: number;
}

/**
 * Walks every track once, moment by moment, rather than searching each item's
 * history at every moment: a year of days over fifty items is otherwise
 * millions of steps.
 */
function addUp(histories: readonly (readonly Moment[])[]): Moment[] {
  const moments = [
    ...new Set(histories.flatMap((history) => history.map((point) => point.at))),
  ].sort();
  const tracks = histories.flatMap((history) => tracksOf(history));

  return moments.map((moment) => {
    const figures: MetricFigures = {};

    for (const track of tracks) {
      while (isAtOrBefore(track.points[track.passed], moment)) {
        track.passed += 1;
      }

      // Its last reading at or before the moment, or its first for a moment before any.
      const point = track.points[Math.max(0, track.passed - 1)];

      if (point !== undefined) {
        figures[track.figure] = (figures[track.figure] ?? 0) + point.value;
      }
    }

    return { at: moment, figures };
  });
}

/** Compared as text, code point by code point, which is time order for a day or an ISO moment. */
function isAtOrBefore(point: { readonly at: string } | undefined, moment: string): boolean {
  return point !== undefined && point.at <= moment;
}

function tracksOf(history: readonly Moment[]): Track[] {
  const inOrder = [...history].sort((first, second) =>
    first.at === second.at ? 0 : first.at < second.at ? -1 : 1,
  );

  return METRIC_FIGURES.flatMap((figure) => {
    const points = inOrder.flatMap((moment) => {
      const value = moment.figures[figure];

      return value === undefined ? [] : [{ at: moment.at, value }];
    });

    return points.length === 0 ? [] : [{ figure, points, passed: 0 }];
  });
}
