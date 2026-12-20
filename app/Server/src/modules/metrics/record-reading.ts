import { sql, type Database, type DatabaseTransaction } from '@lpm/database';
import { DEFAULT_METRIC_READ_INTERVAL, SAMPLES_KEPT_FOR_MINUTES, readingDayOf } from '@lpm/shared';

import type { WorkshopItem } from '../../domain/index.js';

/**
 * When a metric is next due: one of its project's intervals after `moment`.
 *
 * Read in the statement that writes it, from the row being written, so every
 * metric of a project keeps the project's choice without anybody passing it
 * along. A project that never chose reads every hour.
 */
export function dueAgainAfter(moment: Date) {
  // Raw, so the columns are snake_case: the plugin does not reach inside it.
  return sql<Date>`${moment.toISOString()}::timestamptz + make_interval(mins => coalesce(
    (select schedule.read_every_minutes from project_metric_schedule schedule
     where schedule.project_id = metric.project_id),
    ${DEFAULT_METRIC_READ_INTERVAL}
  ))`;
}

interface Reading {
  readonly metricId: string;
  readonly item: WorkshopItem;
  readonly at: Date;
}

/**
 * Writes down what an item read as, and when it is next due.
 *
 * The item's row takes the reading whole, so its tile is one row; the day's
 * row takes it too, replacing whatever was read earlier that day, so the
 * history keeps a day's last word; and a sample keeps it as it was taken, for
 * the ranges shorter than a week, dropping this item's samples too old for
 * any of them. The title and the picture are Steam's current ones: an item
 * renamed there is renamed here at its next reading.
 *
 * A reading clears the last failure, which is how a tile stops saying Steam
 * could not be reached.
 */
export async function recordReading(
  database: Database | DatabaseTransaction,
  reading: Reading,
): Promise<void> {
  const figures = JSON.stringify(reading.item.figures);

  await database
    .updateTable('metric')
    .set({
      title: reading.item.title,
      pictureUrl: reading.item.pictureUrl,
      figures,
      readAt: reading.at,
      nextReadAt: dueAgainAfter(reading.at),
      failedAt: null,
      failure: null,
    })
    .where('id', '=', reading.metricId)
    .execute();

  await database
    .insertInto('metricReading')
    .values({
      metricId: reading.metricId,
      day: readingDayOf(reading.at),
      figures,
      readAt: reading.at,
    })
    .onConflict((conflict) =>
      conflict.columns(['metricId', 'day']).doUpdateSet({
        figures: sql`excluded.figures`,
        readAt: sql`excluded.read_at`,
      }),
    )
    .execute();

  await keepSample(database, reading, figures);
}

/** One reading as it was taken, and none of this metric's older than the short ranges reach. */
async function keepSample(
  database: Database | DatabaseTransaction,
  reading: Reading,
  figures: string,
): Promise<void> {
  await database
    .insertInto('metricSample')
    .values({ metricId: reading.metricId, readAt: reading.at, figures })
    .onConflict((conflict) =>
      conflict.columns(['metricId', 'readAt']).doUpdateSet({ figures: sql`excluded.figures` }),
    )
    .execute();

  await database
    .deleteFrom('metricSample')
    .where('metricId', '=', reading.metricId)
    .where('readAt', '<', new Date(reading.at.getTime() - SAMPLES_KEPT_FOR_MINUTES * 60_000))
    .execute();
}

interface Failure {
  readonly metricIds: readonly string[];
  readonly reason: string;
  readonly at: Date;
}

/**
 * Writes down that items could not be read, and leaves them until they are next due.
 *
 * The figures and the history are left alone: an item Steam could not be asked
 * about still had the numbers it had an hour ago, and a tile reading nought
 * would be a claim nobody made.
 */
export async function recordFailure(
  database: Database | DatabaseTransaction,
  failure: Failure,
): Promise<void> {
  if (failure.metricIds.length === 0) {
    return;
  }

  await database
    .updateTable('metric')
    .set({
      failedAt: failure.at,
      failure: failure.reason,
      nextReadAt: dueAgainAfter(failure.at),
    })
    .where('id', 'in', [...failure.metricIds])
    .execute();
}
