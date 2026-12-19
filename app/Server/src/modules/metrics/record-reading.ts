import { sql, type Database, type DatabaseTransaction } from '@lpm/database';
import { readingDayOf } from '@lpm/shared';

import type { WorkshopItem } from '../../domain/index.js';

/** How long an item waits after a reading, or a failed one, before it is read again. */
export const READ_EVERY_MS = 60 * 60 * 1000;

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
 * history keeps a day's last word. The title and the picture are Steam's
 * current ones: an item renamed there is renamed here within the hour.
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
      nextReadAt: new Date(reading.at.getTime() + READ_EVERY_MS),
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
}

interface Failure {
  readonly metricIds: readonly string[];
  readonly reason: string;
  readonly at: Date;
}

/**
 * Writes down that items could not be read, and leaves them until the next hour.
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
      nextReadAt: new Date(failure.at.getTime() + READ_EVERY_MS),
    })
    .where('id', 'in', [...failure.metricIds])
    .execute();
}
