import type { DatabaseTransaction } from '@lpm/database';

import { readProjectBoards } from '../cards/board-ends.js';
import { landOnBoard } from './land-on-board.js';

/**
 * Puts a card back from the bin onto a board somebody can see.
 *
 * A card deleted from a board that was removed afterwards would come back to a
 * list on that removed board, where nobody would ever find it. It goes to the
 * main board instead, onto the list with its old list's name, the way the
 * removed board's own cards were handed on. A card whose board is still in use
 * is left exactly where it was.
 */
export async function backOnABoardInUse(
  transaction: DatabaseTransaction,
  cardId: string,
): Promise<void> {
  const card = await transaction
    .selectFrom('card')
    .innerJoin('list', 'list.id', 'card.listId')
    .innerJoin('board', 'board.id', 'list.boardId')
    .select([
      'card.listId',
      'card.closedAt',
      'card.projectId',
      'list.name as listName',
      'list.closesAs as listClosesAs',
    ])
    .where('card.id', '=', cardId)
    // Only a card whose board has gone: every other card is already somewhere
    // somebody can see it.
    .where('board.archivedAt', 'is not', null)
    .executeTakeFirst();

  if (card === undefined) {
    return;
  }

  const [main] = await readProjectBoards(transaction, card.projectId);

  if (main === undefined) {
    return;
  }

  const landing = await landOnBoard(transaction, {
    card,
    from: undefined,
    to: main,
    now: new Date(),
  });

  await transaction.updateTable('card').set(landing.row).where('id', '=', cardId).execute();
}
