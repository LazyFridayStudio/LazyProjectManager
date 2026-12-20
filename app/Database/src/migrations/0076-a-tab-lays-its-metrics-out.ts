import { sql, type Kysely } from 'kysely';

/**
 * A Metrics tab holds more than its measures: dividers, headings, notes and
 * goals, laid among them on the same grid.
 *
 * They are not metrics — nothing reads them and they have no history — so
 * they have a table of their own, with the same cell, size and place a
 * metric's block has. Each kind has its own limits on size; the database holds
 * them to the most any kind may be, twelve columns by eight rows, and the
 * commands to each kind's own.
 *
 * A goal aims one figure of one tracked block at a number. It goes with that
 * block: deleted with it, and binned and put back with it, which the bin's
 * recipe for a metric does by naming this table.
 *
 * As in every migration, identifiers are snake_case by hand.
 */
export async function up(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .createTable('metric_layout_block')
    .addColumn('id', 'uuid', (column) => column.primaryKey().defaultTo(sql`gen_random_uuid()`))
    .addColumn('account_id', 'uuid', (column) =>
      column.notNull().references('account.id').onDelete('cascade'),
    )
    .addColumn('project_id', 'uuid', (column) =>
      column.notNull().references('project.id').onDelete('cascade'),
    )
    .addColumn('kind', 'text', (column) =>
      column.notNull().check(sql`kind in ('divider', 'heading', 'note', 'goal')`),
    )
    .addColumn('text', 'text', (column) => column.notNull().defaultTo(''))
    .addColumn('metric_id', 'uuid', (column) => column.references('metric.id').onDelete('cascade'))
    .addColumn('figure', 'text')
    .addColumn('target', 'integer', (column) => column.check(sql`target > 0`))
    .addColumn('place', 'integer', (column) => column.notNull().defaultTo(0))
    .addColumn('width', 'smallint', (column) =>
      column
        .notNull()
        .defaultTo(1)
        .check(sql`width between 1 and 12`),
    )
    .addColumn('height', 'smallint', (column) =>
      column
        .notNull()
        .defaultTo(1)
        .check(sql`height between 1 and 8`),
    )
    .addColumn('grid_column', 'smallint', (column) =>
      column.check(sql`grid_column between 0 and 11`),
    )
    .addColumn('grid_row', 'smallint', (column) => column.check(sql`grid_row between 0 and 999`))
    .addColumn('created_by', 'uuid', (column) =>
      column.references('app_user.id').onDelete('set null'),
    )
    .addColumn('created_at', 'timestamptz', (column) => column.notNull().defaultTo(sql`now()`))
    .execute();

  await sql`
    alter table metric_layout_block
      add constraint metric_layout_block_on_the_grid check (
        (grid_column is null and grid_row is null)
        or (grid_column is not null and grid_row is not null and grid_column + width <= 12)
      ),
      add constraint metric_layout_block_goal check (
        (kind = 'goal' and metric_id is not null and figure is not null and target is not null)
        or (kind <> 'goal' and metric_id is null and figure is null and target is null)
      )
  `.execute(database);

  // What the tab asks for every time it is opened, and what deleting a metric
  // looks through for its goals.
  await sql`create index metric_layout_block_project_idx on metric_layout_block (project_id)`.execute(
    database,
  );
  await sql`create index metric_layout_block_metric_idx on metric_layout_block (metric_id)`.execute(
    database,
  );
}

/** The tab holds only its measures again. */
export async function down(database: Kysely<unknown>): Promise<void> {
  await database.schema.dropTable('metric_layout_block').execute();
}
