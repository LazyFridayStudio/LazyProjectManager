/**
 * Where a card lands when it moves to another board.
 *
 * Each board's lists are its own, so there is no list on the other board that
 * *is* the one the card is leaving. This picks the one that means the same
 * thing, and holds one rule above the rest: **changing board never opens or
 * closes a card.** Finished is a fact about the work, and which board it is
 * filed on is not a reason for that fact to change.
 *
 * - A closed card goes to the list the other board finishes on, its last.
 * - An open card goes to the list with the same name, ignoring case — a sprint
 *   board made from the main one has the same columns, so `In progress` stays
 *   in progress — unless that list is the finishing one, which would close it.
 * - An open card with no namesake goes to the first list, which is where work
 *   arrives on any board.
 *
 * A board with only one list has nowhere open to put a card, so an open card
 * lands on it and is closed by arriving there. That board has said every card
 * on it is finished, and inventing a column to say otherwise is not this
 * function's to do.
 */

export interface ListOnABoard {
  readonly id: string;
  readonly name: string;
}

export interface CardChangingBoard {
  /** The name of the list it is leaving. */
  readonly listName: string;
  /** Whether it is on the list its board finishes on, which is what closed means. */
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
  const first = lists[0];
  const finishing = lists.at(-1);

  if (first === undefined || finishing === undefined) {
    return null;
  }

  if (card.isClosed) {
    return finishing.id;
  }

  const wanted = card.listName.trim().toLowerCase();
  const namesake = lists.find(
    (list) => list.id !== finishing.id && list.name.trim().toLowerCase() === wanted,
  );

  return namesake?.id ?? first.id;
}
