import { sql, type Kysely } from 'kysely';

/**
 * Every reading of a metric is kept for a few days, as it was taken.
 *
 * `metric_reading` keeps one a day, the day's last, which is what a week or a
 * year is drawn from. The last half hour, hour, twelve hours and day need every
 * reading, so `metric_sample` keeps those, keyed on the metric and the moment.
 * Whoever writes one drops that metric's samples older than three days, so the
 * table never holds more than a few days of any metric.
 *
 * Each metric's latest reading becomes its first sample, so the short ranges
 * have a line as soon as the next reading lands rather than a day later.
 *
 * As in every migration, identifiers are snake_case by hand.
 */
export async function up(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .createTable('metric_sample')
    .addColumn('metric_id', 'uuid', (column) =>
      column.notNull().references('metric.id').onDelete('cascade'),
    )
    .addColumn('read_at', 'timestamptz', (column) => column.notNull())
    .addColumn('figures', 'jsonb', (column) => column.notNull())
    .addPrimaryKeyConstraint('metric_sample_one_a_moment', ['metric_id', 'read_at'])
    .execute();

  await sql`
    insert into metric_sample (metric_id, read_at, figures)
    select id, read_at, figures from metric where read_at is not null
  `.execute(database);
}

/** Only the day's last reading is kept again. */
export async function down(database: Kysely<unknown>): Promise<void> {
  await database.schema.dropTable('metric_sample').execute();
}
