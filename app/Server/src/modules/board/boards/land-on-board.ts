import type { DatabaseTransaction } from '@lpm/database';
import type { ListEnd } from '@lpm/shared';

import {
  BoardHasNoListsError,
  closingStampFor,
  endOfCard,
  landingListFor,
  type CardEnd,
} from '../../../domain/index.js';
import type { ProjectBoard } from '../cards/board-ends.js';
import { placeAtEndOfList } from '../cards/card-positions.js';

/** A card about to leave its board, as much of it as the landing needs. */
export interface LeavingCard {
  readonly listId: string;
  readonly closedAt: Date | null;
  /** Its list's name, for a card whose board has gone and cannot be read for it. */
  readonly listName?: string;
  /** How its list closes cards, for the same card, or one on a list since removed. */
  readonly listClosesAs?: ListEnd | null;
}

export interface BoardChange {
  readonly card: LeavingCard;
  /** The board it is on now, or undefined for one already removed. */
  readonly from: ProjectBoard | undefined;
  /** The board it is going to. One with no lists is refused, as nowhere to land. */
  readonly to: ProjectBoard;
  readonly now: Date;
}

/** Where the card is to be written, and how it stood either side of the move. */
export interface Landing {
  /** Its list, its place in it, and its stamp: what to write to the card. */
  readonly row: {
    readonly listId: string;
    readonly position: number;
    readonly closedAt: Date | null;
  };
  readonly before: CardEnd;
  readonly after: CardEnd;
}

/**
 * Where a card lands on another board, worked out and placed at the end.
 *
 * How it stands is read from its stamp and the list it is leaving, the reading
 * every other part of the board makes. A card on a board that has gone is read
 * from the list it was on there, which is still in the table.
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
  const before = endOfCard({
    closedAt: card.closedAt,
    closesAs: leaving?.closesAs ?? card.listClosesAs ?? null,
  });

  const listId = landingListFor(
    { listName: leaving?.name ?? card.listName ?? '', end: before },
    to.lists,
  );
  const landed = to.lists.find((list) => list.id === listId);

  if (listId === null || landed === undefined) {
    throw new BoardHasNoListsError(to.name);
  }

  const closedAt = closingStampFor({
    closesAs: landed.closesAs,
    was: before,
    closedAt: card.closedAt,
    now,
  });

  return {
    row: { listId, position: await placeAtEndOfList(transaction, listId), closedAt },
    before,
    after: endOfCard({ closedAt, closesAs: landed.closesAs }),
  };
}
