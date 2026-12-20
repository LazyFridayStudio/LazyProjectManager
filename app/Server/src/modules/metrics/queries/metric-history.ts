import type { Database } from '@lpm/database';
import {
  SAMPLES_KEPT_FOR_MINUTES,
  isBoardSource,
  metricHistoryQuery,
  readingDayOf,
  type MetricHistoryView,
  type MetricReading,
  type MetricSample,
  type MetricSource,
} from '@lpm/shared';

import { defineQueryHandler } from '../../../cqrs/query-registry.js';
import { authoriseWithinProject } from '../../projects/project-access.js';
import { measureBoard } from '../board/measure-board.js';
import { findMetric } from '../metric-access.js';
import { readFigures } from '../stored-figures.js';

/**
 * Every reading one item has, oldest first, for the panel it opens into: a
 * reading a day from the day tracking started, and every reading of the last
 * three days for the ranges shorter than a week.
 *
 * Unpaged: a reading a day is three hundred and sixty-five rows a year, and the
 * chart that draws them wants every one. The samples are at most three days
 * of the shortest interval, a hundred and forty-four.
 *
 * A board measure ends its lines on now, counted as the tile counts it, so the
 * number over the chart and the end of the line under it are the same number.
 */
export const metricHistoryHandler = defineQueryHandler({
  definition: metricHistoryQuery,

  async execute(params: { metricId: string }, context): Promise<MetricHistoryView> {
    const place = await findMetric(context, metricHistoryQuery.name, params.metricId);

    await authoriseWithinProject({
      context,
      handlerName: metricHistoryQuery.name,
      projectId: place.projectId,
      action: 'metric.view',
    });

    const now = new Date();
    const readings = await loadReadings(context.database, place.metricId);
    const samples = await loadSamples(context.database, place.metricId, now);
    const live = await measureLive(context.database, { ...place, now });

    if (live === null) {
      return { metricId: place.metricId, readings, samples };
    }

    const today = readingDayOf(now);

    return {
      metricId: place.metricId,
      readings: [
        ...readings.filter((reading) => reading.day !== today),
        { day: today, figures: live },
      ],
      samples: [...samples, { at: now.toISOString(), figures: live }],
    };
  },
});

async function loadReadings(database: Database, metricId: string): Promise<MetricReading[]> {
  const rows = await database
    .selectFrom('metricReading')
    .select(['day', 'figures'])
    .where('metricId', '=', metricId)
    .orderBy('day')
    .execute();

  return rows.map((row) => ({ day: row.day, figures: readFigures(row.figures) }));
}

/**
 * The samples the short ranges are drawn from. Those older than the ranges
 * reach are dropped as each reading is written; asked for by age here as well,
 * so a worker that has stopped does not leave a week-old line looking current.
 */
async function loadSamples(
  database: Database,
  metricId: string,
  now: Date,
): Promise<MetricSample[]> {
  const rows = await database
    .selectFrom('metricSample')
    .select(['readAt', 'figures'])
    .where('metricId', '=', metricId)
    .where('readAt', '>=', new Date(now.getTime() - SAMPLES_KEPT_FOR_MINUTES * 60_000))
    .orderBy('readAt')
    .execute();

  return rows.map((row) => ({ at: row.readAt.toISOString(), figures: readFigures(row.figures) }));
}

/** A board measure's figures as the board stands now, or null for anything else. */
async function measureLive(
  database: Database,
  place: { readonly metricId: string; readonly projectId: string; readonly now: Date },
): Promise<MetricReading['figures'] | null> {
  const metric = await database
    .selectFrom('metric')
    .select(['source', 'externalId'])
    .where('id', '=', place.metricId)
    .executeTakeFirstOrThrow();
  const source: MetricSource = metric.source;

  if (!isBoardSource(source)) {
    return null;
  }

  const live = await measureBoard(database, {
    projectId: place.projectId,
    source,
    scope: metric.externalId,
    now: place.now,
  });

  return live?.figures ?? null;
}
