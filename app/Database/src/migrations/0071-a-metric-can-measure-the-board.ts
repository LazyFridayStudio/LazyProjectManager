import { sql, type Kysely } from 'kysely';

/**
 * A metric can measure the project's own board, not only a Steam Workshop item.
 *
 * Six new values for `metric.source`, one per measure: open against closed,
 * in progress, the longest in progress, closed this week, blocked and
 * overdue. `external_id` is the board a measure covers, or `all` for every
 * board in the project, so the same measure of the same board is still kept
 * once by the unique constraint the table already has.
 *
 * Nothing else changes shape: a measure's figures go in the same `jsonb`, and
 * its daily readings in the same `metric_reading`.
 */
const EVERY_SOURCE = sql`source in (
  'steamWorkshop',
  'boardOpenClosed',
  'boardInProgress',
  'boardLongestInProgress',
  'boardClosedThisWeek',
  'boardBlocked',
  'boardOverdue'
)`;

export async function up(database: Kysely<unknown>): Promise<void> {
  await sql`alter table metric drop constraint metric_source_check`.execute(database);
  await sql`alter table metric add constraint metric_source_check check (${EVERY_SOURCE})`.execute(
    database,
  );
}

export async function down(database: Kysely<unknown>): Promise<void> {
  // What was tracked off the board goes with the values it was kept under.
  await sql`delete from metric where source <> 'steamWorkshop'`.execute(database);
  await sql`alter table metric drop constraint metric_source_check`.execute(database);
  await sql`alter table metric add constraint metric_source_check check (source in ('steamWorkshop'))`.execute(
    database,
  );
}
