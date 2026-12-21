import { sql, type Kysely } from 'kysely';

/**
 * Any list can close the cards that land on it, and a list can say they are done.
 *
 * Until now the last list on a board closed cards and nothing else could. That
 * gave a board exactly one place to close anything: a studio with a Won't do
 * column had to leave the cards in it open for ever, or put it last and lose
 * Done.
 *
 * Two switches on the list:
 *
 * - `closes_cards`: a card that lands here is closed.
 * - `finishes_cards`: and it is done. This is Done rather than Won't do, and it
 *   is what tells a webhook a card is finished. Only a list that closes cards
 *   can finish them, which the check says.
 *
 * Every board's last list in use gets both, which is what each already did:
 * the board reads exactly as it did the moment before. The last **by position
 * among the lists that are not archived**, the same reading
 * `0053-the-last-list-means-closed` stamped its cards by, so the cards that
 * migration closed are on a list that still closes them.
 *
 * As in every migration, identifiers are snake_case by hand.
 */
export async function up(database: Kysely<unknown>): Promise<void> {
  await sql`
    alter table list
      add column closes_cards boolean not null default false,
      add column finishes_cards boolean not null default false,
      add constraint list_finishes_only_what_it_closes
        check (closes_cards or not finishes_cards)
  `.execute(database);

  await sql`
    update list
    set closes_cards = true, finishes_cards = true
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
 * A card closed in a list that is not last (a Won't do column) keeps its stamp,
 * because there is no way back to telling it apart from a stray one.
 */
export async function down(database: Kysely<unknown>): Promise<void> {
  await sql`
    alter table list
      drop constraint list_finishes_only_what_it_closes,
      drop column finishes_cards,
      drop column closes_cards
  `.execute(database);
}
