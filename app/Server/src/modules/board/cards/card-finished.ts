import type { CommandTransaction } from '../../../cqrs/execute-command.js';
import { isNewlyFinished } from '../../../domain/index.js';

/** A card whose stamp may just have changed. */
export interface StampChange {
  readonly card: { readonly id: string; readonly accountId: string; readonly projectId: string };
  /** The stamp it carried before. */
  readonly before: Date | null;
  /** The stamp it carries now. */
  readonly after: Date | null;
}

/**
 * Says so when a card has just been finished.
 *
 * Every route that lands a card calls this — a move, a change of board, a board
 * handing its cards on, an issue closed on the forge — so "this card is done"
 * is one event whichever of them did it, and what listens for it never has to
 * know there were four. A card already finished that only moved along, or to
 * another board's last list, kept its stamp and is not finished again.
 *
 * The stamp is in the payload, so whatever acts on this later can tell the
 * finish it was told about from a card reopened and finished again since.
 */
export function recordWhenFinished(transaction: CommandTransaction, change: StampChange): void {
  if (!isNewlyFinished(change) || change.after === null) {
    return;
  }

  transaction.appendEvent({
    accountId: change.card.accountId,
    aggregateType: 'card',
    aggregateId: change.card.id,
    name: 'board.cardFinished',
    payload: { projectId: change.card.projectId, closedAt: change.after.toISOString() },
  });
}
