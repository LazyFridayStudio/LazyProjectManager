import { z } from 'zod';

import { metricFiguresSchema, type MetricFigure } from './metric-vocabulary.js';
import type { MetricRangeSpan } from './metric-ranges.js';

const MILLISECONDS_PER_DAY = 86_400_000;

/**
 * What one item read as on one day: the day's last reading.
 *
 * A day rather than an hour, because the question is how a mod is going this
 * week, and a line of hourly steps answers it no better and costs twenty-four
 * times the rows. The day is UTC, as every other day here is. The ranges
 * shorter than a week are drawn from the samples below instead.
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
  /**
   * Where the change is measured from: a day, `2026-12-19`, for a window of
   * days, or a moment, ISO 8601, for one of minutes.
   */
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

const MILLISECONDS_PER_MINUTE = 60_000;

/**
 * How long every reading is kept as it was taken, beside the day's last word.
 *
 * Three days, so the longest short range — the last day — always has the
 * reading it opens on, whichever interval the project reads at, and a worker
 * that was late by a few minutes does not leave it without one.
 */
export const SAMPLES_KEPT_FOR_MINUTES = 3 * 24 * 60;

/**
 * What an item read as at one moment.
 *
 * The days are a reading each, which is what a week or a year is drawn from.
 * The last half hour, hour, twelve hours and day need every reading, so these
 * are kept as well, for a few days only.
 */
export const metricSampleSchema = z.object({
  /** When it was read, ISO 8601. */
  at: z.string(),
  figures: metricFiguresSchema,
});

export type MetricSample = z.infer<typeof metricSampleSchema>;

/** One figure at one moment: a point on a short range's line. */
export interface MomentPoint {
  readonly at: string;
  readonly value: number;
}

/** One figure across the samples, oldest first, leaving out the readings it was not in. */
export function sampleSeriesOf(
  samples: readonly MetricSample[],
  figure: MetricFigure,
): readonly MomentPoint[] {
  return samples.flatMap((sample) => {
    const value = sample.figures[figure];

    return value === undefined ? [] : [{ at: sample.at, value }];
  });
}

/**
 * The last `minutes` of a series, and the reading the window opens on — the
 * last one at or before its start — so the line enters from the left edge
 * rather than starting part way across.
 *
 * Counted back from the latest reading rather than from now, as a change over
 * days runs to the last day read: an item read every half hour has a "last 30
 * minutes" whenever it is looked at, not only in the minutes after a reading.
 */
export function lastMinutesOf(
  series: readonly MomentPoint[],
  minutes: number,
): readonly MomentPoint[] {
  const latest = series.at(-1);

  if (latest === undefined) {
    return [];
  }

  const opens = Date.parse(latest.at) - minutes * MILLISECONDS_PER_MINUTE;
  const firstInside = series.findIndex((point) => Date.parse(point.at) > opens);

  return series.slice(Math.max(0, firstInside - 1));
}

export interface MomentChangeRequest {
  /** Oldest first, every reading. */
  readonly samples: readonly MetricSample[];
  readonly figure: MetricFigure;
  /** How far back to look: 30 for the last half hour. */
  readonly minutes: number;
}

/**
 * How much a figure has moved over the last `minutes` of readings: from the
 * one the window opens on, or from the first inside it while there is less
 * than that — and `since` says which. Null with nothing to measure against.
 */
export function changeAcross(request: MomentChangeRequest): FigureChange | null {
  const points = lastMinutesOf(sampleSeriesOf(request.samples, request.figure), request.minutes);
  const from = points[0];
  const latest = points.at(-1);

  if (from === undefined || latest === undefined || from === latest) {
    return null;
  }

  return {
    change: latest.value - from.value,
    since: from.at,
    isWholeWindow:
      Date.parse(from.at) <= Date.parse(latest.at) - request.minutes * MILLISECONDS_PER_MINUTE,
  };
}

/** Further back than any history: a change over all of it is from the first reading. */
const EVERY_DAY = 36_500;

export interface TileLineRequest {
  readonly span: MetricRangeSpan;
  /** A reading a day, oldest first, back at least as far as the span. */
  readonly readings: readonly MetricReading[];
  /** Every reading of the last few days, oldest first. */
  readonly samples: readonly MetricSample[];
  readonly figure: MetricFigure;
  readonly today: string;
}

/**
 * One figure over a range, as a tile draws it: its points, oldest first, a day
 * or a moment each, and how far it moved across them.
 *
 * Over days, from a reading a day; over minutes, from every reading, entering
 * from the reading the range opens on. The same points and change the opened
 * block draws over that range.
 */
export function tileLineOf(request: TileLineRequest): {
  readonly line: readonly { readonly at: string; readonly value: number }[];
  readonly change: FigureChange | null;
} {
  const { span, figure } = request;

  if (span.kind === 'minutes') {
    return {
      line: lastMinutesOf(sampleSeriesOf(request.samples, figure), span.minutes),
      change: changeAcross({ samples: request.samples, figure, minutes: span.minutes }),
    };
  }

  const opens = span.days === null ? null : shiftDay(request.today, -span.days);

  return {
    line: seriesOf(request.readings, figure)
      .filter((point) => opens === null || point.day >= opens)
      .map((point) => ({ at: point.day, value: point.value })),
    change: changeOver({
      readings: request.readings,
      figure,
      days: span.days ?? EVERY_DAY,
      today: request.today,
    }),
  };
}
