import { z } from 'zod';

/**
 * The ranges a block can be looked at over, shortest first: the last half
 * hour, hour, 12 hours and day, drawn from every reading, then the last 7, 30
 * and 90 days and all of it, drawn from a reading a day.
 */
export const METRIC_RANGE_IDS = ['30m', '1h', '12h', '1d', '7d', '30d', '90d', 'all'] as const;

export const metricRangeIdSchema = z.enum(METRIC_RANGE_IDS);

export type MetricRangeId = z.infer<typeof metricRangeIdSchema>;

/** How far back a range looks: minutes of every reading, or days of one a day, null for all of them. */
export type MetricRangeSpan =
  | { readonly kind: 'minutes'; readonly minutes: number }
  | { readonly kind: 'days'; readonly days: number | null };

export const METRIC_RANGE_SPANS: Readonly<Record<MetricRangeId, MetricRangeSpan>> = {
  '30m': { kind: 'minutes', minutes: 30 },
  '1h': { kind: 'minutes', minutes: 60 },
  '12h': { kind: 'minutes', minutes: 720 },
  '1d': { kind: 'minutes', minutes: 1440 },
  '7d': { kind: 'days', days: 7 },
  '30d': { kind: 'days', days: 30 },
  '90d': { kind: 'days', days: 90 },
  all: { kind: 'days', days: null },
};

/** What a card shows on a tab that never chose: the last 30 days, as every card once did. */
export const DEFAULT_METRIC_RANGE: MetricRangeId = '30d';

/**
 * Whether a range is worth looking at for a project read this often.
 *
 * A range shorter than the interval would only ever hold one reading, so a
 * project read every hour has no "last 30 minutes", and one read once a day
 * starts at the last day.
 */
export function isRangeOffered(range: MetricRangeId, readEveryMinutes: number): boolean {
  const span = METRIC_RANGE_SPANS[range];

  return span.kind === 'days' || span.minutes >= readEveryMinutes;
}

/**
 * The range a card asked for this one is drawn over: itself, or, where the
 * project is read too seldom for it, the shortest one that is offered. A tab
 * set to the last half hour and then read only hourly shows the last hour
 * rather than a line of one point, and goes back to half an hour if the
 * interval does.
 */
export function rangeShown(range: MetricRangeId, readEveryMinutes: number): MetricRangeId {
  return (
    METRIC_RANGE_IDS.slice(METRIC_RANGE_IDS.indexOf(range)).find((each) =>
      isRangeOffered(each, readEveryMinutes),
    ) ?? range
  );
}
