import { createCommandSuccess, moveCardToBoardCommand, type CommandSuccess } from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand, type CommandTransaction } from '../../../cqrs/execute-command.js';
import { requireActor, type RequestActor } from '../../../cqrs/request-context.js';
import {
  assertListHasRoom,
  BoardNotFoundError,
  type MembershipRole,
} from '../../../domain/index.js';
import { assertProjectPermission, loadMembershipRole } from '../../projects/project-access.js';
import { landOnBoard } from '../boards/land-on-board.js';
import { readProjectBoards } from '../cards/board-ends.js';
import { recordWhenFinished } from '../cards/card-finished.js';
import { countOpenCards, loadListOnBoard, loadWritableCard } from '../cards/card-access.js';

interface MoveCardToBoardInput {
  commandId: string;
  cardId: string;
  toBoardId: string;
}

/**
 * Sends a card to another of its project's boards.
 *
 * `card.move`, the permission a drag across lists asks: where a card is filed is
 * the same kind of statement as which column it is in.
 *
 * The list is picked here rather than by the caller, because the other board's
 * lists are not the card's — see `landingListFor`. The limit on the list it
 * lands on applies, as it does to any card arriving in a list. Its legend, and
 * anything under it, stay where they are: a legend can gather cards from more
 * than one board, and moving one card is not a decision about the rest.
 */
export const moveCardToBoardHandler = defineCommandHandler({
  definition: moveCardToBoardCommand,

  async execute(input: MoveCardToBoardInput, context): Promise<CommandSuccess> {
    const actor = requireActor(context, moveCardToBoardCommand.name);
    const role = await loadMembershipRole(context.database, actor);

    assertProjectPermission({ actor, role, action: 'card.move' });

    const outcome = await executeCommand({
      database: context.database,
      commandName: moveCardToBoardCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: (transaction) => moveCardToBoard({ transaction, input, actor, role }),
    });

    return outcome.applied ? createCommandSuccess(input.cardId) : createCommandSuccess();
  },
});

interface MoveRequest {
  readonly transaction: CommandTransaction;
  readonly input: MoveCardToBoardInput;
  readonly actor: RequestActor;
  readonly role: MembershipRole;
}

async function moveCardToBoard(request: MoveRequest): Promise<void> {
  const { transaction, input } = request;
  const database = transaction.database;
  const card = await loadWritableCard(
    { database, actor: request.actor, role: request.role },
    input.cardId,
  );

  if (card.boardId === input.toBoardId) {
    // Already there. Not a refusal: a second press of the same choice is common,
    // and it asked for something that is already true.
    return;
  }

  const boards = await readProjectBoards(database, card.projectId);
  const to = boards.find((board) => board.id === input.toBoardId);

  if (to === undefined) {
    throw new BoardNotFoundError();
  }

  const now = new Date();
  const from = boards.find((board) => board.id === card.boardId);
  const landing = await landOnBoard(database, { card, from, to, now });
  const list = await loadListOnBoard(database, to.id, landing.row.listId);

  assertListHasRoom({
    listName: list.name,
    wipLimit: list.wipLimit,
    openCardCount: await countOpenCards(database, list.id),
    isAdvisory: card.wipIsAdvisory,
  });

  // Touched, unlike the cards a removed board hands on: somebody moved this one.
  await database
    .updateTable('card')
    .set({ ...landing.row, updatedAt: now })
    .where('id', '=', card.id)
    .execute();

  transaction.appendEvent({
    accountId: card.accountId,
    aggregateType: 'card',
    aggregateId: card.id,
    name: 'board.cardChangedBoard',
    payload: {
      projectId: card.projectId,
      fromBoardId: card.boardId,
      toBoardId: to.id,
      fromListId: card.listId,
      toListId: landing.row.listId,
    },
  });

  // Only when it lands on a board with nowhere open to put it, or a won't-do
  // card lands on a board with no Won't do column: a done card stays done.
  recordWhenFinished(transaction, {
    card,
    before: landing.before,
    after: landing.after,
    closedAt: landing.row.closedAt,
  });
}
