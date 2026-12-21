/**
 * What closes a card.
 *
 * **The list a card sits in is the answer, and it is the only answer.** A card
 * on a list that closes cards is closed; a card anywhere else is open. A card
 * closed on a Done list is done, and one closed anywhere else (Won't do) is not.
 * `closed_at` is the stamp that says when it got there, not a second opinion
 * about whether it did.
 *
 * One rule because there were nearly two. The issue sync has always read the
 * list as closed — closing an issue moves the card, moving the card closes the
 * issue — while `closed_at` was a column no screen ever wrote. Had the board
 * grown a flag of its own, a card closed by hand in Ready for review would have
 * been pushed to the forge as open, and an issue closed on the forge would have
 * moved a card without stamping it. Every half hour the two would have taken
 * turns being right.
 *
 * So closing is a move, and this is the only place that turns one into a stamp.
 */

export interface ClosingStamp {
  /** Whether the list the card is landing in closes cards. */
  readonly closesCards: boolean;
  /**
   * The stamp to keep: the one the card carries when it stays closed where it
   * is, and null when it is closing afresh.
   */
  readonly closedAt: Date | null;
  readonly now: Date;
}

/**
 * The `closed_at` a card should carry once it has landed.
 *
 * A stamp handed in is kept, because a card dragged up the Done column, or
 * filed on another board, has not closed twice. Landing on a list that leaves
 * cards open clears it: a card taken back out is work somebody has picked up
 * again, and a stamp saying otherwise would outlive the fact.
 */
export function closingStampFor({ closesCards, closedAt, now }: ClosingStamp): Date | null {
  if (!closesCards) {
    return null;
  }

  return closedAt ?? now;
}

/**
 * Whether a landing made the card done afresh: it is on a Done list and carries
 * a stamp it did not have.
 *
 * Read from the two stamps rather than from the lists, so every route that
 * closes a card answers it the same way — a move, a change of board, an issue
 * closed on the forge. A card that only moved along the list it closed in, or
 * to another board, kept its stamp and is not done again. A card moved from
 * Won't do to Done is: it was given up on and now it is done, which is news.
 * A card closed in Won't do is not done at all, and nothing is said.
 */
export function isNewlyFinished(landing: {
  /** Whether the list it landed on is a Done list. */
  readonly finishesCards: boolean;
  readonly before: Date | null;
  readonly after: Date | null;
}): boolean {
  return (
    landing.finishesCards &&
    landing.after !== null &&
    landing.after.getTime() !== landing.before?.getTime()
  );
}
