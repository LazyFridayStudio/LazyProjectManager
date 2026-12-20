import { sql, type Kysely } from 'kysely';

/**
 * A divider can run down the tab as well as across it.
 *
 * A vertical divider runs down the gap between two columns and covers no cell:
 * its `grid_column` is the column whose left edge it runs down, and its width
 * is always one. It is as long as a tall tab rather than one block, so it alone
 * may run past eight rows, to forty.
 *
 * As in every migration, identifiers are snake_case by hand.
 */
export async function up(database: Kysely<unknown>): Promise<void> {
  await sql`
    alter table metric_layout_block
      drop constraint metric_layout_block_kind_check,
      drop constraint metric_layout_block_height_check,
      add constraint metric_layout_block_kind_check check (
        kind in ('divider', 'verticalDivider', 'heading', 'note', 'goal')
      ),
      add constraint metric_layout_block_height_check check (
        height between 1 and 8
        or (kind = 'verticalDivider' and height between 1 and 40)
      ),
      add constraint metric_layout_block_vertical check (
        kind <> 'verticalDivider' or width = 1
      )
  `.execute(database);
}

/** Every divider runs across again, and none is longer than eight rows. */
export async function down(database: Kysely<unknown>): Promise<void> {
  await sql`delete from metric_layout_block where kind = 'verticalDivider'`.execute(database);
  await sql`
    alter table metric_layout_block
      drop constraint metric_layout_block_vertical,
      drop constraint metric_layout_block_kind_check,
      drop constraint metric_layout_block_height_check,
      add constraint metric_layout_block_kind_check check (
        kind in ('divider', 'heading', 'note', 'goal')
      ),
      add constraint metric_layout_block_height_check check (height between 1 and 8)
  `.execute(database);
}
