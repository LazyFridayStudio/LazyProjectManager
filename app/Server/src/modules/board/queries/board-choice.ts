import { sql, type RawBuilder } from '@lpm/database';
import type { BoardSummary } from '@lpm/shared';

/**
 * Which of a project's boards a screen is showing, and the rest of them.
 *
 * Fragments rather than a lookup before the statement, because `board.view` is
 * one statement and has to stay one: the board is chosen inside it, from the
 * project row it already has.
 *
 * Shared by the board and the task list, which are two ways to look at the same
 * board and must choose it the same way.
 */

/**
 * The order boards are in, everywhere.
 *
 * Position first, which is what a reorder writes. The rest only break a tie, and
 * are here so that "the main board" is one answer rather than whichever row
 * Postgres met first.
 */
export function boardOrder(alias: string): RawBuilder<unknown> {
  const board = sql.ref(alias);

  return sql`${board}.position, ${board}.created_at, ${board}.id`;
}

/**
 * `board` — the board asked for, or the main board.
 *
 * An id that is not one of this project's boards in use falls through to the
 * main one rather than to nothing: a link to a removed sprint opens the project
 * instead of a dead end, and the answer says which board it really was.
 *
 * A lateral join on `project`, so it goes after `from project`.
 */
export function chosenBoard(boardId: string | undefined): RawBuilder<unknown> {
  return sql`
    join lateral (
      select chosen.id
      from board as chosen
      where chosen.project_id = project.id
        and chosen.archived_at is null
      -- The one asked for, if it is here. "is true" because a comparison with
      -- nothing is null, and null would sort as though it were somewhere.
      order by (chosen.id = ${boardId ?? null}::uuid) is true desc, ${boardOrder('chosen')}
      limit 1
    ) board on true
  `;
}

/**
 * `picker.boards` — every board in use, in order, with its open cards counted.
 *
 * Joined once on the project row, before anything multiplies it, so the count
 * runs once per board rather than once per list on the screen.
 */
export const BOARDS_IN_USE = sql`
  cross join lateral (
    select coalesce(json_agg(json_build_object(
      'id',        each_board.id,
      'name',      each_board.name,
      'openCards', (
        select count(*)::int
        from card
          join list as on_board on on_board.id = card.list_id
        where on_board.board_id = each_board.id
          and card.closed_at is null
      )
    ) order by ${boardOrder('each_board')}), '[]'::json) as boards
    from board as each_board
    where each_board.project_id = project.id
      and each_board.archived_at is null
  ) picker
`;

/** What `picker.boards` arrives as, which is already the summary the screen wants. */
export type BoardsInUse = BoardSummary[];
