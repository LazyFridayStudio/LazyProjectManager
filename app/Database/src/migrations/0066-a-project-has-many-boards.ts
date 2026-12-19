import { sql, type Kysely } from 'kysely';

/**
 * A project can have more than one board.
 *
 * `0003-board` gave boards a table of their own so that a second one would be a
 * row rather than a migration, and held every project to one with
 * `board_one_per_project`. This takes that constraint away and gives a board
 * the two things a row among several needs:
 *
 * - **`position`**, numeric like a list's. The first board is the main one —
 *   where a repository's new issues arrive — so choosing which board that is,
 *   is a reorder. Every board that already exists is the only one its project
 *   has, so they all start at the same place.
 * - **`archived_at`**, because a board goes the way a list goes. Its cards are
 *   moved to another board first, so what is archived is the shape and never
 *   the work.
 *
 * Names are unique among a project's boards that are still in use, ignoring
 * case. The picker is a list of names, and two called `QOL sprint` is a picker
 * that cannot say which is which. An archived one gives its name back, so last
 * month's `Sprint 3` does not stop this month's.
 *
 * As in every migration, identifiers are snake_case by hand.
 */
export async function up(database: Kysely<unknown>): Promise<void> {
  await sql`alter table board drop constraint board_one_per_project`.execute(database);

  await database.schema
    .alterTable('board')
    .addColumn('position', 'numeric', (column) => column.notNull().defaultTo(1000))
    .addColumn('archived_at', 'timestamptz')
    .execute();

  // The default was for the rows already here. A new board says where it goes.
  await sql`alter table board alter column position drop default`.execute(database);

  await sql`
    create unique index board_name_unique_in_project
      on board (project_id, lower(name))
      where archived_at is null
  `.execute(database);

  // What the picker reads, and what "the main board" is decided from.
  await sql`
    create index board_in_project_idx on board (project_id, position)
      where archived_at is null
  `.execute(database);
}

/**
 * Back to one board a project.
 *
 * Only possible while every project still has one: putting the constraint back
 * over a project with three boards fails, and it should — choosing which two to
 * throw away is not something a rollback can do on somebody's behalf.
 */
export async function down(database: Kysely<unknown>): Promise<void> {
  await sql`drop index board_in_project_idx`.execute(database);
  await sql`drop index board_name_unique_in_project`.execute(database);

  await database.schema
    .alterTable('board')
    .dropColumn('archived_at')
    .dropColumn('position')
    .execute();

  await sql`
    alter table board add constraint board_one_per_project unique (project_id)
  `.execute(database);
}
