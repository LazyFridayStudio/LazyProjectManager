import { sql, type Kysely } from 'kysely';

/**
 * A block on the Metrics tab sits where it was put.
 *
 * Until now a block had a place in a list, and the grid packed each one into
 * the first gap it fitted, so nothing could be parked under the block a
 * person wanted it under. A block now keeps the column its left edge is in and
 * the row its top is in, both counted from nought, and the gaps between blocks
 * are kept as they were left.
 *
 * Both are null until the tab is first arranged, and for a block added since:
 * the tab lays those after the ones that were put somewhere, in the order of
 * their place, which draws every tab just as it was drawn before this.
 *
 * As in every migration, identifiers are snake_case by hand.
 */
export async function up(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .alterTable('metric')
    .addColumn('grid_column', 'smallint', (column) =>
      column.check(sql`grid_column between 0 and 11`),
    )
    .addColumn('grid_row', 'smallint', (column) => column.check(sql`grid_row between 0 and 999`))
    .execute();

  // Put somewhere whole, or not at all, and never off the edge of the grid.
  await sql`
    alter table metric add constraint metric_on_the_grid check (
      (grid_column is null and grid_row is null)
      or (grid_column is not null and grid_row is not null and grid_column + width <= 12)
    )
  `.execute(database);
}

/** Back to a place in a list, packed into the first gap that fits. */
export async function down(database: Kysely<unknown>): Promise<void> {
  await sql`alter table metric drop constraint metric_on_the_grid`.execute(database);
  await database.schema
    .alterTable('metric')
    .dropColumn('grid_column')
    .dropColumn('grid_row')
    .execute();
}
