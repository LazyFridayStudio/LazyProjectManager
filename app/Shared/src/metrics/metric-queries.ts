import { z } from 'zod';

import { defineQuery } from '../envelope/query-definition.js';
import { projectSlugSchema } from '../projects/project-vocabulary.js';
import { figureChangeSchema, metricReadingSchema } from './metric-history.js';
import { metricFiguresSchema, metricSourceSchema } from './metric-vocabulary.js';

/**
 * One tracked item, as its tile draws it.
 *
 * Its latest figures, and enough of its history to say how it is going: the
 * headline's last month as a line, and how far it moved in a week and in a
 * month. The whole history is `metrics.history`, asked for when the tile is
 * opened.
 */
export const metricSummarySchema = z.object({
  id: z.string().uuid(),
  source: metricSourceSchema,
  /** The item's id where it lives: a Workshop item's `publishedfileid`. */
  externalId: z.string(),
  /** What the source calls it, as of the last reading. */
  title: z.string(),
  /** Its preview picture, when the source has one. */
  pictureUrl: z.string().nullable(),
  /** Where a person opens it. */
  url: z.string(),
  trackedAt: z.string(),
  /** Null until it has been read once, which tracking does straight away. */
  readAt: z.string().nullable(),
  /**
   * Why the last reading did not happen, until one does.
   *
   * The figures and the history are left as they were: an item Steam could not
   * be asked about this hour still had the numbers it had an hour ago.
   */
  lastFailure: z.object({ at: z.string(), reason: z.string() }).nullable(),
  /** As of the last reading. A figure the source was not asked for is absent, not zero. */
  figures: metricFiguresSchema,
  /** The headline figure over the last 30 days, a point a day, oldest first. */
  trend: z.array(z.object({ day: z.string(), value: z.number() })),
  /** How far the headline moved over 7 days, or null with nothing to measure against yet. */
  weekChange: figureChangeSchema.nullable(),
  /** And over 30 days. */
  monthChange: figureChangeSchema.nullable(),
});

export type MetricSummary = z.infer<typeof metricSummarySchema>;

export const metricsViewSchema = z.object({
  project: z.object({
    id: z.string().uuid(),
    name: z.string(),
    slug: z.string(),
    archived: z.boolean(),
  }),
  /** Whether this reader may track, remove, and set the key, which decides what is offered. */
  canManage: z.boolean(),
  /**
   * Whether the project has a Steam key, and since when. Never the key: nothing
   * sends it back to anybody.
   */
  steamKey: z.object({ setAt: z.string(), setBy: z.string().nullable() }).nullable(),
  /** In the order they were tracked. The screen sorts them as its reader asks. */
  metrics: z.array(metricSummarySchema),
});

export type MetricsView = z.infer<typeof metricsViewSchema>;

/** Everything a project tracks on its Metrics tab, as tiles. */
export const metricsQuery = defineQuery(
  'metrics.list',
  z.object({ slug: projectSlugSchema }),
  metricsViewSchema,
);

export const metricHistoryViewSchema = z.object({
  metricId: z.string().uuid(),
  /** A reading a day, oldest first, from the day tracking started. */
  readings: z.array(metricReadingSchema),
});

export type MetricHistoryView = z.infer<typeof metricHistoryViewSchema>;

/**
 * Every reading one item has, for the panel it opens into.
 *
 * Its own query rather than part of the list, because the list is asked for by
 * every tile on the tab and only one of them is ever open.
 */
export const metricHistoryQuery = defineQuery(
  'metrics.history',
  z.object({ metricId: z.string().uuid() }),
  metricHistoryViewSchema,
);
