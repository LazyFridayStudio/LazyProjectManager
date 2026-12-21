import type { CommandTransaction } from '../../../cqrs/execute-command.js';
import { isNewlyFinished } from '../../../domain/index.js';

/** A card whose stamp may just have changed. */
export interface StampChange {
  readonly card: { readonly id: string; readonly accountId: string; readonly projectId: string };
  /** The list it is in now, which is the list it closed in if it closed. */
  readonly listId: string;
  /** The stamp it carried before. */
  readonly before: Date | null;
  /** The stamp it carries now. */
  readonly after: Date | null;
}

/**
 * Says so when a card has just been closed.
 *
 * Every route that lands a card calls this — a move, a change of board, a board
 * handing its cards on, an issue closed on the forge — so "this card is closed"
 * is one event whichever of them did it, and what listens for it never has to
 * know there were four. A card that only moved along the list it closed in, or
 * to another board, kept its stamp and is not closed again.
 *
 * The stamp is in the payload, so whatever acts on this later can tell the
 * close it was told about from a card reopened and closed again since. So is
 * the list, because any list can close a card and which one says how: a webhook
 * that announces releases wants Done, not Won't do.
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
    payload: {
      projectId: change.card.projectId,
      listId: change.listId,
      closedAt: change.after.toISOString(),
    },
  });
}
