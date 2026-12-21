import type { DatabaseTransaction } from '@lpm/database';

import { BoardHasNoListsError, closingStampFor, landingListFor } from '../../../domain/index.js';
import type { ProjectBoard } from '../cards/board-ends.js';
import { placeAtEndOfList } from '../cards/card-positions.js';

/** A card about to leave its board, as much of it as the landing needs. */
export interface LeavingCard {
  readonly listId: string;
  readonly closedAt: Date | null;
  /** Its list's name, for a card whose board has gone and cannot be read for it. */
  readonly listName?: string;
}

export interface BoardChange {
  readonly card: LeavingCard;
  /** The board it is on now, or undefined for one already removed. */
  readonly from: ProjectBoard | undefined;
  /** The board it is going to. One with no lists is refused, as nowhere to land. */
  readonly to: ProjectBoard;
  readonly now: Date;
}

/** Where the card is to be written: its list, its place in it, and its stamp. */
export interface Landing {
  readonly listId: string;
  readonly position: number;
  readonly closedAt: Date | null;
}

/**
 * Where a card lands on another board, worked out and placed at the end.
 *
 * Closed means sitting on a list that closes cards, which is the reading every
 * other part of the board makes. A card on a board that has gone is judged by
 * its stamp instead, because there is no board left to read it from.
 *
 * Returns what to write rather than writing it, because the two callers differ
 * on one thing: a card somebody moves on purpose has been touched, and the cards
 * a removed board hands on have not.
 */
export async function landOnBoard(
  transaction: DatabaseTransaction,
  change: BoardChange,
): Promise<Landing> {
  const { card, from, to, now } = change;
  const leaving = from?.lists.find((list) => list.id === card.listId);
  const isClosed = leaving?.closesCards ?? card.closedAt !== null;

  const listId = landingListFor(
    { listName: leaving?.name ?? card.listName ?? '', isClosed },
    to.lists,
  );

  const landed = to.lists.find((list) => list.id === listId);

  if (listId === null || landed === undefined) {
    throw new BoardHasNoListsError(to.name);
  }

  return {
    listId,
    position: await placeAtEndOfList(transaction, listId),
    // The stamp it had, because changing board is not closing it again.
    closedAt: closingStampFor({ closesCards: landed.closesCards, closedAt: card.closedAt, now }),
  };
}
