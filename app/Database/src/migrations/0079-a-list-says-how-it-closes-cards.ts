import { sql, type Kysely } from 'kysely';

/**
 * A list says whether it closes the cards that land on it, and how.
 *
 * Until now the last list on a board closed cards and nothing else could. That
 * gave a board exactly one way to finish: a studio with a Won't do column had to
 * leave the cards in it open for ever, or put it last and lose Done.
 *
 * `closes_as` is null for a list that leaves cards open, `done` for one that
 * finishes them, and `wontDo` for one that closes them without the work being
 * done — finished for the board, but not news for a webhook.
 *
 * Every board's last list in use closes as done, which is what each already
 * did: the board reads exactly as it did the moment before. The last **by
 * position among the lists that are not archived**, the same reading
 * `0053-the-last-list-means-closed` stamped its cards by, so the cards that
 * migration closed are on a list that still closes them.
 *
 * As in every migration, identifiers are snake_case by hand.
 */
export async function up(database: Kysely<unknown>): Promise<void> {
  await sql`
    alter table list
      add column closes_as text,
      add constraint list_closes_as_check check (closes_as in ('done', 'wontDo'))
  `.execute(database);

  await sql`
    update list
    set closes_as = 'done'
    where id in (
      select distinct on (board_id) id
      from list
      where archived_at is null
      order by board_id, position desc
    )
  `.execute(database);
}

/**
 * The last list closes cards by being last again.
 *
 * A card closed on a list that is not last — in a Won't do column — keeps its
 * stamp, because there is no way back to telling it apart from a stray one.
 */
export async function down(database: Kysely<unknown>): Promise<void> {
  await sql`alter table list drop column closes_as`.execute(database);
}
