import { sql, type Kysely } from 'kysely';

/**
 * The Metrics tab's cards show the range they are given, rather than always
 * the last 30 days.
 *
 * A project chooses one for every card, in its own table as the read interval
 * is, so a project that never chose has no row and its cards show 30 days, as
 * every card did before. A card can be given its own, which beats the tab's;
 * null follows the tab.
 *
 * The ranges are the opened block's: the last 30 minutes, hour, 12 hours and
 * day, drawn from every reading, and the last 7, 30 and 90 days and all of it,
 * drawn from a reading a day.
 *
 * As in every migration, identifiers are snake_case by hand.
 */
const RANGES = sql`('30m', '1h', '12h', '1d', '7d', '30d', '90d', 'all')`;

export async function up(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .createTable('project_metric_range')
    .addColumn('project_id', 'uuid', (column) =>
      column.primaryKey().references('project.id').onDelete('cascade'),
    )
    .addColumn('account_id', 'uuid', (column) =>
      column.notNull().references('account.id').onDelete('cascade'),
    )
    .addColumn('tile_range', 'text', (column) =>
      column.notNull().check(sql`tile_range in ${RANGES}`),
    )
    .addColumn('set_by', 'uuid', (column) => column.references('app_user.id').onDelete('set null'))
    .addColumn('set_at', 'timestamptz', (column) => column.notNull().defaultTo(sql`now()`))
    .execute();

  await sql`
    alter table metric
      add column tile_range text,
      add constraint metric_tile_range_check check (tile_range is null or tile_range in ${RANGES})
  `.execute(database);
}

/** Every card shows the last 30 days again. */
export async function down(database: Kysely<unknown>): Promise<void> {
  await sql`alter table metric drop column tile_range`.execute(database);
  await database.schema.dropTable('project_metric_range').execute();
}
