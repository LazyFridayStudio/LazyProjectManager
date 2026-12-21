import type { ListEnd } from '@lpm/shared';

import type { CardEnd } from '../cards/closing.js';

/**
 * Where a card lands when it moves to another board, and where work starts and
 * finishes on any board.
 *
 * Each board's lists are its own, so there is no list on the other board that
 * *is* the one the card is leaving. This picks the one that means the same
 * thing, and holds one rule above the rest: **changing board never opens or
 * closes a card.** Finished is a fact about the work, and which board it is
 * filed on is not a reason for that fact to change.
 *
 * - A closed card goes to the other board's first list that closes cards the
 *   same way — Won't do to Won't do — or, on a board with no such list, to its
 *   first list that closes cards at all.
 * - An open card goes to the list with the same name, ignoring case — a sprint
 *   board made from the main one has the same columns, so `In progress` stays
 *   in progress — unless that list closes cards, which would close it.
 * - An open card with no namesake goes to where work arrives on the other board.
 *
 * A board whose every list closes cards has nowhere open to put one, so an open
 * card lands on its first list and is closed by arriving there. That board has
 * said every card on it is finished, and inventing a column to say otherwise is
 * not this function's to do.
 */

export interface ListOnABoard {
  readonly id: string;
  readonly name: string;
  /** How it closes the cards that land on it, or null for a list that leaves them open. */
  readonly closesAs: ListEnd | null;
}

export interface CardChangingBoard {
  /** The name of the list it is leaving. */
  readonly listName: string;
  /** How it stands on the board it is leaving: open, done or won't do. */
  readonly end: CardEnd;
}

/**
 * The list on the other board, or null when that board has no lists at all.
 *
 * `lists` are the other board's lists in the order the board draws them.
 */
export function landingListFor(
  card: CardChangingBoard,
  lists: readonly ListOnABoard[],
): string | null {
  if (card.end !== null) {
    return (finishingListOf(lists, card.end) ?? arrivingListOf(lists))?.id ?? null;
  }

  const wanted = card.listName.trim().toLowerCase();
  const namesake = lists.find(
    (list) => list.closesAs === null && list.name.trim().toLowerCase() === wanted,
  );

  return (namesake ?? arrivingListOf(lists))?.id ?? null;
}

/**
 * Where work arrives on a board: the first list that leaves cards open.
 *
 * The first by position, which is how a board is read: work arrives on the left
 * and finishes on the right. A board whose every list closes cards has no such
 * list, and its first list is the honest answer — see above.
 */
export function arrivingListOf<List extends ListOnABoard>(
  lists: readonly List[],
): List | undefined {
  return lists.find((list) => list.closesAs === null) ?? lists[0];
}

/**
 * Where a card closed as `end` goes on a board: the first list that closes cards
 * that way, or the first that closes them at all.
 *
 * The first by position rather than by name, so a studio that calls its done
 * column Shipped keeps the behaviour they can see rather than the one a string
 * match guessed at. Undefined only for a board with no list that closes cards,
 * which a board in use never is.
 */
export function finishingListOf<List extends ListOnABoard>(
  lists: readonly List[],
  end: ListEnd,
): List | undefined {
  return (
    lists.find((list) => list.closesAs === end) ?? lists.find((list) => list.closesAs !== null)
  );
}
