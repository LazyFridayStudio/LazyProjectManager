import { sql, type Kysely } from 'kysely';

/**
 * A project chooses how often its metrics are read: every 30 minutes, every
 * hour, every 12 hours or every day.
 *
 * Its own table, as the Steam key is, so a project that never chose has no row
 * and reads every hour, which is what every project did before. The history is
 * one reading a day whatever this says; it decides how current the tab is
 * between days, and how often Steam is asked.
 *
 * As in every migration, identifiers are snake_case by hand.
 */
export async function up(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .createTable('project_metric_schedule')
    .addColumn('project_id', 'uuid', (column) =>
      column.primaryKey().references('project.id').onDelete('cascade'),
    )
    .addColumn('account_id', 'uuid', (column) =>
      column.notNull().references('account.id').onDelete('cascade'),
    )
    .addColumn('read_every_minutes', 'integer', (column) =>
      column.notNull().check(sql`read_every_minutes in (30, 60, 720, 1440)`),
    )
    .addColumn('set_by', 'uuid', (column) => column.references('app_user.id').onDelete('set null'))
    .addColumn('set_at', 'timestamptz', (column) => column.notNull().defaultTo(sql`now()`))
    .execute();
}

/** Every project reads its metrics every hour again. */
export async function down(database: Kysely<unknown>): Promise<void> {
  await database.schema.dropTable('project_metric_schedule').execute();
}
