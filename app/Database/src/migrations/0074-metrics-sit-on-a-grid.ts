import { sql, type Kysely } from 'kysely';

/**
 * A project's Metrics tab is a grid it lays out, and can add up its Workshop
 * items.
 *
 * Every metric gains its block's place on the tab and how many columns and rows
 * of the grid it covers, so the project arranges the tab once for everybody
 * who reads it. They start as the tab was drawn before: the board's measures in
 * their fixed order, every board before one board, then the Workshop items
 * with the most subscribers first, each one column by four rows.
 *
 * `steamOverview` is a new source: every Workshop item the project tracks,
 * added up, one a project, kept under `external_id` `all` so the unique
 * constraint already there keeps it once. It is worked out from the items'
 * readings, so it never has readings of its own.
 *
 * As in every migration, identifiers are snake_case by hand.
 */
const EVERY_SOURCE = sql`source in (
  'steamWorkshop',
  'steamOverview',
  'boardOpenClosed',
  'boardInProgress',
  'boardLongestInProgress',
  'boardClosedThisWeek',
  'boardBlocked',
  'boardOverdue'
)`;

const SOURCES_BEFORE = sql`source in (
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

  await database.schema
    .alterTable('metric')
    .addColumn('place', 'integer', (column) => column.notNull().defaultTo(0))
    .addColumn('width', 'smallint', (column) =>
      column
        .notNull()
        .defaultTo(1)
        .check(sql`width between 1 and 4`),
    )
    .addColumn('height', 'smallint', (column) =>
      column
        .notNull()
        .defaultTo(4)
        .check(sql`height between 2 and 8`),
    )
    .execute();

  await sql`
    update metric
    set place = laid_out.place
    from (
      select
        id,
        row_number() over (
          partition by project_id
          order by
            case source
              when 'boardOpenClosed' then 1
              when 'boardInProgress' then 2
              when 'boardLongestInProgress' then 3
              when 'boardClosedThisWeek' then 4
              when 'boardBlocked' then 5
              when 'boardOverdue' then 6
              else 7
            end,
            external_id <> 'all',
            (figures ->> 'subscribers')::integer desc nulls last,
            title,
            id
        ) - 1 as place
      from metric
    ) as laid_out
    where metric.id = laid_out.id
  `.execute(database);
}

/** The tab draws its blocks in its own order again, at their own sizes, and adds nothing up. */
export async function down(database: Kysely<unknown>): Promise<void> {
  await sql`delete from metric where source = 'steamOverview'`.execute(database);
  await database.schema
    .alterTable('metric')
    .dropColumn('place')
    .dropColumn('width')
    .dropColumn('height')
    .execute();
  await sql`alter table metric drop constraint metric_source_check`.execute(database);
  await sql`alter table metric add constraint metric_source_check check (${SOURCES_BEFORE})`.execute(
    database,
  );
}
