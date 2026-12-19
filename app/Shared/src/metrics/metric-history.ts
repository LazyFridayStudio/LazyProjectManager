import { z } from 'zod';

import { metricFiguresSchema, type MetricFigure } from './metric-vocabulary.js';

const MILLISECONDS_PER_DAY = 86_400_000;

/**
 * What one item read as on one day: the day's last reading.
 *
 * A day rather than an hour, because the question is how a mod is going this
 * week, and a line of hourly steps answers it no better and costs twenty-four
 * times the rows. The day is UTC, as every other day here is.
 */
export const metricReadingSchema = z.object({
  /** `2026-12-19`. */
  day: z.string(),
  figures: metricFiguresSchema,
});

export type MetricReading = z.infer<typeof metricReadingSchema>;

/** One figure's value on one day: a point on its line. */
export interface FigurePoint {
  readonly day: string;
  readonly value: number;
}

/**
 * How much a figure moved across a window of days.
 *
 * `since` says where it was measured from, because history only starts the
 * day tracking does: a mod tracked on Tuesday has a "7 days" that is really
 * three, and a number that quietly means something smaller than its label is
 * worse than one that says so.
 */
export const figureChangeSchema = z.object({
  change: z.number().int(),
  /** The day the change is measured from. */
  since: z.string(),
  /** False while there is less history than the window asks for. */
  isWholeWindow: z.boolean(),
});

export type FigureChange = z.infer<typeof figureChangeSchema>;

/** Today, as the day readings are kept under. */
export function readingDayOf(moment: Date): string {
  return moment.toISOString().slice(0, 10);
}

/** The day `days` after this one, or before it for a negative `days`. */
export function shiftDay(day: string, days: number): string {
  return readingDayOf(new Date(Date.parse(`${day}T00:00:00Z`) + days * MILLISECONDS_PER_DAY));
}

/** One figure across the readings, oldest first, leaving out the days it was not read. */
export function seriesOf(
  readings: readonly MetricReading[],
  figure: MetricFigure,
): readonly FigurePoint[] {
  return readings.flatMap((reading) => {
    const value = reading.figures[figure];

    return value === undefined ? [] : [{ day: reading.day, value }];
  });
}

export interface ChangeRequest {
  /** Oldest first, one a day. */
  readonly readings: readonly MetricReading[];
  readonly figure: MetricFigure;
  /** How far back to look: 7 for a week. */
  readonly days: number;
  readonly today: string;
}

/**
 * How much a figure has moved over the last `days` days.
 *
 * Measured from the reading on the day the window opens, or from the first one
 * inside it when the history is shorter than the window — and `since` says
 * which. Null while there is nothing to measure against: a figure read only
 * today has not moved yet, it has only been seen.
 *
 * The latest reading is the end of the window rather than today, so an item
 * the worker could not reach this morning still answers with yesterday's
 * change rather than none.
 */
export function changeOver(request: ChangeRequest): FigureChange | null {
  const series = seriesOf(request.readings, request.figure);
  const latest = series.at(-1);

  if (latest === undefined) {
    return null;
  }

  const opens = shiftDay(request.today, -request.days);
  const from = series.find((point) => point.day >= opens && point.day < latest.day);

  if (from === undefined) {
    return null;
  }

  return {
    change: latest.value - from.value,
    since: from.day,
    isWholeWindow: from.day <= opens,
  };
}
