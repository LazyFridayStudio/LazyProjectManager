import type { ListEnd } from '@lpm/shared';

/**
 * What finishes a card.
 *
 * **The list a card sits in is the answer, and it is the only answer.** A card
 * on a list that closes cards is closed; a card anywhere else is open.
 * `closed_at` is the stamp that says when it got there, not a second opinion
 * about whether it did.
 *
 * One rule because there were nearly two. The issue sync has always read the
 * list as the state — closing an issue moves the card, moving the card closes
 * the issue — while `closed_at` was a column no screen ever wrote. Had the
 * board grown a flag of its own, a card closed by hand in Ready for review
 * would have been pushed to the forge as open, and an issue closed on the forge
 * would have moved a card without stamping it. Every half hour the two would
 * have taken turns being right.
 *
 * A list closes cards one of two ways, as `ListEnd` says: as done, or as won't
 * do. So closing is a move, and this is the only place that turns one into a
 * stamp.
 */

/** Where a card stands: open, or closed one of the ways a list closes cards. */
export type CardEnd = ListEnd | null;

/**
 * How a card stands, from its stamp and the list it sits on.
 *
 * A stamp on a list that leaves cards open is one nothing could have set
 * honestly, and it reads as done: the only way a card was ever closed before a
 * list could say how. Reading it as open instead would make the card's next
 * landing on a done list a finish, and tell every webhook about work that was
 * finished long ago.
 */
export function endOfCard(card: {
  readonly closedAt: Date | null;
  readonly closesAs: ListEnd | null;
}): CardEnd {
  if (card.closedAt === null) {
    return null;
  }

  return card.closesAs ?? 'done';
}

export interface ClosingStamp {
  /** How the list the card is landing on closes it, or null for one that leaves it open. */
  readonly closesAs: ListEnd | null;
  /** How the card stood before it moved. */
  readonly was: CardEnd;
  /** The stamp the card carries now, so an old one is not overwritten. */
  readonly closedAt: Date | null;
  readonly now: Date;
}

/**
 * The `closed_at` a card should carry once it has landed.
 *
 * The stamp it already had is kept when it is already closed the same way,
 * because a card dragged up the Done column has not finished twice. A card that
 * changes how it is closed — out of Won't do and into Done — is stamped afresh:
 * it was finished now, and the day it was given up on is not when it was done.
 *
 * Leaving every list that closes cards clears the stamp: a card taken back out
 * is work somebody has picked up again, and a stamp saying otherwise would
 * outlive the fact.
 */
export function closingStampFor({ closesAs, was, closedAt, now }: ClosingStamp): Date | null {
  if (closesAs === null) {
    return null;
  }

  return closesAs === was ? (closedAt ?? now) : now;
}

/**
 * Whether a landing finished the card: it is done now, and it was not before.
 *
 * Read from how the card stood either side rather than from which lists it
 * moved between, so every route that closes a card answers it the same way — a
 * move, a change of board, an issue closed on the forge. A card already done
 * that only moved along, or to another board, is not finished again.
 *
 * Won't do is not finishing. The card is closed, but nothing was released, and
 * a webhook told it was finished would say so.
 */
export function isNewlyFinished(ends: {
  readonly before: CardEnd;
  readonly after: CardEnd;
}): boolean {
  return ends.after === 'done' && ends.before !== 'done';
}
