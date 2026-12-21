import type { DatabaseTransaction } from '@lpm/database';
import type { ListEnd } from '@lpm/shared';

import { LastClosingListError } from '../../../domain/index.js';

/**
 * The lists on a board that close cards, and keeping a board with at least one.
 *
 * A board with none could never finish anything, and an issue closed on the
 * forge would have nowhere to land — so the commands that could leave a board
 * without one refuse instead, and a list added to a board that has none closes
 * cards until somebody says otherwise.
 */

/** Whether a board has a list in use that closes cards, leaving one list out of the count. */
export async function hasClosingList(
  database: DatabaseTransaction,
  board: { readonly boardId: string; readonly besides?: string },
): Promise<boolean> {
  let query = database
    .selectFrom('list')
    .select('id')
    .where('boardId', '=', board.boardId)
    .where('archivedAt', 'is', null)
    .where('closesAs', 'is not', null);

  if (board.besides !== undefined) {
    query = query.where('id', '!=', board.besides);
  }

  return (await query.limit(1).executeTakeFirst()) !== undefined;
}

/**
 * Refuses to leave a board with no list that closes cards.
 *
 * Asked before a list that closes cards stops doing so, or is taken off the
 * board. A list that never closed cards changes nothing here and is let through.
 */
export async function assertBoardStillCloses(
  database: DatabaseTransaction,
  list: { readonly boardId: string; readonly listId: string; readonly closesAs: ListEnd | null },
): Promise<void> {
  if (list.closesAs === null) {
    return;
  }

  if (!(await hasClosingList(database, { boardId: list.boardId, besides: list.listId }))) {
    throw new LastClosingListError();
  }
}

export interface ClosingChange {
  readonly listId: string;
  /** How the list closed cards before the change. */
  readonly from: ListEnd | null;
  /** How it closes them now. */
  readonly to: ListEnd | null;
  readonly now: Date;
}

/**
 * Brings the cards already on a list into line with how it now closes them.
 *
 * As if each had just arrived: a list that starts closing cards closes the open
 * ones on it, and one that stops opens every card on it again. Without this a
 * Won't do column set to close cards would keep the cards already in it open
 * for ever, and the board would say two things about one column.
 *
 * A list that closed cards one way and now closes them the other keeps every
 * stamp. Those cards were closed when they were closed; only what to call it
 * has changed, and a burndown should not read a settings change as a day of
 * work.
 *
 * Every card that changes is touched, because its state changed here: the next
 * issue sync has to hear it from the board rather than put the card back where
 * its issue says. No card is said to be finished — a settings change is not
 * somebody finishing work, and a webhook told it was would post one Released
 * for every card in the column.
 *
 * Says how many cards changed.
 */
export async function bringCardsInLine(
  database: DatabaseTransaction,
  change: ClosingChange,
): Promise<number> {
  const { listId, from, to, now } = change;

  if (from === to) {
    return 0;
  }

  if (to === null) {
    return countUpdated(
      await database
        .updateTable('card')
        .set({ closedAt: null, updatedAt: now })
        .where('listId', '=', listId)
        .where('closedAt', 'is not', null)
        .executeTakeFirst(),
    );
  }

  return countUpdated(
    await database
      .updateTable('card')
      // A list switching from one way of closing to the other keeps each stamp.
      .set(from === null ? { closedAt: now, updatedAt: now } : { updatedAt: now })
      .where('listId', '=', listId)
      .where('closedAt', from === null ? 'is' : 'is not', null)
      .executeTakeFirst(),
  );
}

function countUpdated(result: { readonly numUpdatedRows: bigint }): number {
  return Number(result.numUpdatedRows);
}
