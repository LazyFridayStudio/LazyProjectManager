/**
 * Where a card lands when it moves to another board, and where work starts and
 * closes on any board.
 *
 * Each board's lists are its own, so there is no list on the other board that
 * *is* the one the card is leaving. This picks the one that means the same
 * thing, and holds one rule above the rest: **changing board never opens or
 * closes a card.** Closed is a fact about the work, and which board it is filed
 * on is not a reason for that fact to change.
 *
 * - A closed card goes to the list with the same name on the other board when
 *   that list closes cards too, so Won't do stays won't do, and otherwise to the
 *   other board's closing list, its last list that closes cards.
 * - An open card goes to the list with the same name, ignoring case — a sprint
 *   board made from the main one has the same columns, so `In progress` stays
 *   in progress — unless that list closes cards, which would close it.
 * - An open card with no namesake goes to where work arrives on the other board.
 *
 * A board whose every list closes cards has nowhere open to put one, so an open
 * card lands on its first list and is closed by arriving there. That board has
 * said every card on it is closed, and inventing a column to say otherwise is
 * not this function's to do.
 */

export interface ListOnABoard {
  readonly id: string;
  readonly name: string;
  /** Whether a card that lands on it is closed by arriving there. */
  readonly closesCards: boolean;
}

export interface CardChangingBoard {
  /** The name of the list it is leaving. */
  readonly listName: string;
  /** Whether it is closed on the board it is leaving. */
  readonly isClosed: boolean;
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
  const wanted = card.listName.trim().toLowerCase();
  const namesake = lists.find(
    (list) => list.closesCards === card.isClosed && list.name.trim().toLowerCase() === wanted,
  );

  if (card.isClosed) {
    return (namesake ?? closingListOf(lists) ?? arrivingListOf(lists))?.id ?? null;
  }

  return (namesake ?? arrivingListOf(lists))?.id ?? null;
}

/**
 * Where work arrives on a board: the first list that leaves cards open.
 *
 * The first by position, which is how a board is read: work arrives on the left
 * and closes on the right. A board whose every list closes cards has no such
 * list, and its first list is the honest answer — see above.
 */
export function arrivingListOf<List extends ListOnABoard>(
  lists: readonly List[],
): List | undefined {
  return lists.find((list) => !list.closesCards) ?? lists[0];
}

/**
 * Where a card goes on a board when it is closed and nothing says which list:
 * the last list that closes cards.
 *
 * The last, because the far end of a board is where its Done is kept, and a
 * column like Won't do sits before it. By position rather than by name, so a
 * studio that calls its Done Shipped keeps the behaviour they can see rather
 * than the one a string match guessed at. Undefined only for a board with no
 * list that closes cards, which a board in use never is.
 */
export function closingListOf<List extends ListOnABoard>(lists: readonly List[]): List | undefined {
  return lists.findLast((list) => list.closesCards);
}
