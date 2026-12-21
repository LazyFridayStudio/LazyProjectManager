import type { CommandTransaction } from '../../../cqrs/execute-command.js';
import { isNewlyFinished, type CardEnd } from '../../../domain/index.js';

/** A card that has just landed, and how it stood either side of it. */
export interface EndChange {
  readonly card: { readonly id: string; readonly accountId: string; readonly projectId: string };
  /** How it stood before: open, done or won't do. */
  readonly before: CardEnd;
  /** How it stands now. */
  readonly after: CardEnd;
  /** The stamp it carries now. */
  readonly closedAt: Date | null;
}

/**
 * Says so when a card has just been finished.
 *
 * Every route that lands a card calls this — a move, a change of board, a board
 * handing its cards on, an issue closed on the forge — so "this card is done"
 * is one event whichever of them did it, and what listens for it never has to
 * know there were four. A card already done that only moved along, or to
 * another board's Done, is not finished again; nor is a card closed as won't
 * do, because a webhook told it was finished would say it was released.
 *
 * The stamp is in the payload, so whatever acts on this later can tell the
 * finish it was told about from a card reopened and finished again since.
 */
export function recordWhenFinished(transaction: CommandTransaction, change: EndChange): void {
  if (!isNewlyFinished(change) || change.closedAt === null) {
    return;
  }

  transaction.appendEvent({
    accountId: change.card.accountId,
    aggregateType: 'card',
    aggregateId: change.card.id,
    name: 'board.cardFinished',
    payload: { projectId: change.card.projectId, closedAt: change.closedAt.toISOString() },
  });
}
