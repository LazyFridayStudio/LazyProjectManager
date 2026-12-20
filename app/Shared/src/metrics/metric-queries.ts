import { z } from 'zod';

import { defineQuery } from '../envelope/query-definition.js';
import { projectSlugSchema } from '../projects/project-vocabulary.js';
import {
  blockColumnSchema,
  blockHeightSchema,
  blockRowSchema,
  blockWidthSchema,
} from './metric-blocks.js';
import { layoutBlockSchema } from './layout-blocks.js';
import { figureChangeSchema, metricReadingSchema, metricSampleSchema } from './metric-history.js';
import { metricRangeIdSchema } from './metric-ranges.js';
import { metricFiguresSchema, metricSourceSchema } from './metric-vocabulary.js';

/**
 * A card behind a board measure's number: the one that has been in progress
 * longest, one that is blocked, one that is late.
 */
export const metricCardSchema = z.object({
  id: z.string().uuid(),
  /** `SLTM-BUG-12`. */
  key: z.string(),
  title: z.string(),
  /**
   * Whole days: in progress, late, or since it closed, whichever the measure
   * is about. Null for a measure that has no days to say, as blocked has not.
   */
  days: z.number().int().nonnegative().nullable(),
});

export type MetricCard = z.infer<typeof metricCardSchema>;

/**
 * One point of a tile's line: a day, `2026-12-19`, over a range of days, or a
 * moment, ISO 8601, over one of minutes.
 */
export const tilePointSchema = z.object({ at: z.string(), value: z.number() });

export type TilePoint = z.infer<typeof tilePointSchema>;

/**
 * One tracked item, as its tile draws it.
 *
 * Its latest figures, and enough of its history to say how it is going over
 * the range its tile shows: the headline as a line, and how far it moved. The
 * whole history is `metrics.history`, asked for when the tile is opened.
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
  /** Where a person opens it outside this app. Null for a board measure, which lives here. */
  url: z.string().nullable(),
  /**
   * The board a board measure covers, or null for every board, or for an item
   * that is not about the board at all.
   */
  boardId: z.string().uuid().nullable(),
  /**
   * What a board measure covers, as `Main board` or `All boards`, or how many
   * items the overview adds up, as `12 items`. Null for a Workshop item.
   */
  scope: z.string().nullable(),
  /**
   * The cards behind a board measure's number, at most five, the one it is
   * about first. Empty for a measure that is only a count, and for a reader
   * who may not open cards.
   */
  cards: z.array(metricCardSchema),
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
  /**
   * The range this tile was given, or null for the one the tab shows. What it
   * is drawn over is `rangeShown` of whichever that is, which is the same
   * range unless the project is read too seldom for it.
   */
  range: metricRangeIdSchema.nullable(),
  /** The headline figure over the range shown, oldest first. */
  line: z.array(tilePointSchema),
  /** How far the headline moved over it, or null with nothing to measure against yet. */
  change: figureChangeSchema.nullable(),
  /** How many columns of the tab's grid its block covers. */
  width: blockWidthSchema,
  /** And how many rows. */
  height: blockHeightSchema,
  /**
   * The column its block's left edge sits in, counted from nought, or null
   * until the tab is arranged: a block not yet put anywhere is laid after the
   * ones that were.
   */
  column: blockColumnSchema.nullable(),
  /** And the row its top sits in. */
  row: blockRowSchema.nullable(),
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
  /** How often its metrics are read, in minutes: 30, 60, 720 or 1440. */
  readEveryMinutes: z.number().int().positive(),
  /** The range every tile shows unless it was given its own: 30 days until the project chooses. */
  range: metricRangeIdSchema,
  /** The project's boards in use, for choosing what a board measure covers. */
  boards: z.array(z.object({ id: z.string().uuid(), name: z.string() })),
  /** In the order the project laid them out, as its blocks read across the grid. */
  metrics: z.array(metricSummarySchema),
  /** The dividers, headings, notes and goals laid among them, in the same order. */
  layoutBlocks: z.array(layoutBlockSchema),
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
  /**
   * Every reading of the last three days, oldest first, for the ranges shorter
   * than a week. A board measure's last one is now, as it is counted live.
   */
  samples: z.array(metricSampleSchema),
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
