import type { DatabaseTransaction } from '@lpm/database';

import { LastDoneListError } from '../../../domain/index.js';

/**
 * The Done lists on a board, and keeping a board with at least one.
 *
 * A board with none could never finish anything, no webhook would hear a card
 * done, and an issue closed on the forge would have nowhere to land — so the
 * commands that could leave a board without one refuse instead, and a list
 * added to a board that has none is its Done until somebody says otherwise.
 */

/** Whether a board has a Done list in use, leaving one list out of the count. */
export async function hasDoneList(
  database: DatabaseTransaction,
  board: { readonly boardId: string; readonly besides?: string },
): Promise<boolean> {
  let query = database
    .selectFrom('list')
    .select('id')
    .where('boardId', '=', board.boardId)
    .where('archivedAt', 'is', null)
    .where('finishesCards', '=', true);

  if (board.besides !== undefined) {
    query = query.where('id', '!=', board.besides);
  }

  return (await query.limit(1).executeTakeFirst()) !== undefined;
}

/**
 * Refuses to leave a board with no Done list.
 *
 * Asked before a Done list is switched off, or is taken off the board. A list
 * that was never Done changes nothing here and is let through.
 */
export async function assertBoardKeepsDone(
  database: DatabaseTransaction,
  list: { readonly boardId: string; readonly listId: string; readonly finishesCards: boolean },
): Promise<void> {
  if (!list.finishesCards) {
    return;
  }

  if (!(await hasDoneList(database, { boardId: list.boardId, besides: list.listId }))) {
    throw new LastDoneListError();
  }
}

export interface ClosingChange {
  readonly listId: string;
  /** Whether the list closes cards now. */
  readonly closesCards: boolean;
  readonly now: Date;
}

/**
 * Brings the cards already on a list into line with whether it closes them.
 *
 * Switched on, it closes the open cards on it; switched off, it opens every card
 * on it again. Without this a Won't do column switched on would keep the cards
 * already in it open for ever, and the board would say two things about one
 * column.
 *
 * Every card that changes is touched, because its state changed here: the next
 * issue sync has to hear it from the board rather than put the card back where
 * its issue says. No card is said to be done, though. A settings change is not
 * somebody finishing work, and a webhook told it was would post once for every
 * card in the column.
 *
 * Says how many cards changed.
 */
export async function bringCardsInLine(
  database: DatabaseTransaction,
  change: ClosingChange,
): Promise<number> {
  const { listId, closesCards, now } = change;
  const result = await database
    .updateTable('card')
    .set({ closedAt: closesCards ? now : null, updatedAt: now })
    .where('listId', '=', listId)
    .where('closedAt', closesCards ? 'is' : 'is not', null)
    .executeTakeFirst();

  return Number(result.numUpdatedRows);
}
