import {
  archiveBoardCommand,
  createBoardCommand,
  createCommandSuccess,
  moveBoardCommand,
  updateBoardCommand,
  type CommandSuccess,
} from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand, type CommandTransaction } from '../../../cqrs/execute-command.js';
import { isUniqueViolation } from '../../../cqrs/unique-violation.js';
import {
  requireActor,
  type RequestActor,
  type RequestContext,
} from '../../../cqrs/request-context.js';
import {
  BoardNameTakenError,
  BoardNotFoundError,
  InvariantViolatedError,
  LastBoardError,
  type MembershipRole,
} from '../../../domain/index.js';
import { assertProjectPermission, loadMembershipRole } from '../../projects/project-access.js';
import { giveBoardItsLists } from '../boards/board-lists.js';
import { placeAfterLastBoard, placeBoard } from '../boards/board-positions.js';
import { landOnBoard } from '../boards/land-on-board.js';
import { readProjectBoards } from '../cards/board-ends.js';
import { recordWhenFinished } from '../cards/card-finished.js';
import {
  loadWritableBoard,
  loadWritableProject,
  type CardAccessRequest,
  type WritableBoard,
} from '../cards/card-access.js';

/**
 * Making, naming, ordering and removing a project's boards.
 *
 * All four ask `board.manageList`: a board is the shape work moves through,
 * which is the same permission as the lists inside it. A studio that lets
 * somebody add a column to a board and not add a board has not come up.
 */

const NAME_CONSTRAINT = 'board_name_unique_in_project';

interface Authorised {
  readonly actor: RequestActor;
  readonly role: MembershipRole;
}

/** Every board command needs the same two answers before it can do anything. */
async function authorise(context: RequestContext, commandName: string): Promise<Authorised> {
  const actor = requireActor(context, commandName);
  const role = await loadMembershipRole(context.database, actor);

  assertProjectPermission({ actor, role, action: 'board.manageList' });

  return { actor, role };
}

function accessFor(transaction: CommandTransaction, who: Authorised): CardAccessRequest {
  return { database: transaction.database, actor: who.actor, role: who.role };
}

/** A clash on the name, said as one rather than as a constraint. */
function refusingATakenName<TResult>(
  name: string,
  write: () => Promise<TResult>,
): Promise<TResult> {
  return write().catch((error: unknown) => {
    if (isUniqueViolation(error, NAME_CONSTRAINT)) {
      throw new BoardNameTakenError(name);
    }

    throw error;
  });
}

function recordBoardEvent(
  transaction: CommandTransaction,
  board: Pick<WritableBoard, 'accountId' | 'projectId' | 'boardId'>,
  event: { readonly name: string; readonly payload?: Record<string, unknown> },
): void {
  transaction.appendEvent({
    accountId: board.accountId,
    aggregateType: 'board',
    aggregateId: board.boardId,
    name: event.name,
    payload: { projectId: board.projectId, boardId: board.boardId, ...event.payload },
  });
}

interface CreateBoardInput {
  commandId: string;
  projectId: string;
  name: string;
  copyListsFrom?: string | null;
}

/** Adds a board, last in the picker, with a copy of another board's lists. */
export const createBoardHandler = defineCommandHandler({
  definition: createBoardCommand,

  async execute(input: CreateBoardInput, context): Promise<CommandSuccess> {
    const who = await authorise(context, createBoardCommand.name);

    const outcome = await executeCommand({
      database: context.database,
      commandName: createBoardCommand.name,
      commandId: input.commandId,
      actorId: who.actor.userId,
      run: (transaction) => createBoard(transaction, who, input),
    });

    return outcome.applied ? createCommandSuccess(outcome.result.boardId) : createCommandSuccess();
  },
});

async function createBoard(
  transaction: CommandTransaction,
  who: Authorised,
  input: CreateBoardInput,
): Promise<{ boardId: string }> {
  const project = await loadWritableProject(accessFor(transaction, who), input.projectId);
  const copyFrom = await boardToCopy(transaction, who, {
    projectId: project.projectId,
    boardId: input.copyListsFrom ?? null,
  });

  const position = await placeAfterLastBoard(transaction.database, project.projectId);

  const board = await refusingATakenName(input.name, () =>
    transaction.database
      .insertInto('board')
      .values({ projectId: project.projectId, name: input.name, position })
      .returning('id')
      .executeTakeFirstOrThrow(),
  );

  await giveBoardItsLists(transaction.database, { id: board.id, copyFrom });

  recordBoardEvent(
    transaction,
    { accountId: project.accountId, projectId: project.projectId, boardId: board.id },
    { name: 'board.boardCreated', payload: { name: input.name, copiedFrom: copyFrom } },
  );

  return { boardId: board.id };
}

/** The board whose lists to copy, which has to be one of this project's in use. */
async function boardToCopy(
  transaction: CommandTransaction,
  who: Authorised,
  wanted: { readonly projectId: string; readonly boardId: string | null },
): Promise<string | null> {
  if (wanted.boardId === null) {
    return null;
  }

  const board = await loadWritableBoard(accessFor(transaction, who), wanted.boardId);

  if (board.projectId !== wanted.projectId) {
    // Another project's board is not somewhere this one can take its shape from.
    throw new BoardNotFoundError();
  }

  return board.boardId;
}

interface UpdateBoardInput {
  commandId: string;
  boardId: string;
  name: string;
}

/** Renames a board. */
export const updateBoardHandler = defineCommandHandler({
  definition: updateBoardCommand,

  async execute(input: UpdateBoardInput, context): Promise<CommandSuccess> {
    const who = await authorise(context, updateBoardCommand.name);

    const outcome = await executeCommand({
      database: context.database,
      commandName: updateBoardCommand.name,
      commandId: input.commandId,
      actorId: who.actor.userId,
      run: async (transaction) => {
        const board = await loadWritableBoard(accessFor(transaction, who), input.boardId);

        await refusingATakenName(input.name, () =>
          transaction.database
            .updateTable('board')
            .set({ name: input.name })
            .where('id', '=', board.boardId)
            .execute(),
        );

        recordBoardEvent(transaction, board, {
          name: 'board.boardUpdated',
          payload: { name: input.name },
        });
      },
    });

    return outcome.applied ? createCommandSuccess(input.boardId) : createCommandSuccess();
  },
});

interface MoveBoardInput {
  commandId: string;
  boardId: string;
  beforeBoardId?: string | null;
  afterBoardId?: string | null;
}

/**
 * Moves a board to another place in the order.
 *
 * Which is also how a board becomes the main one: the first board is where a
 * repository's new issues arrive, so choosing it is choosing what goes first.
 */
export const moveBoardHandler = defineCommandHandler({
  definition: moveBoardCommand,

  async execute(input: MoveBoardInput, context): Promise<CommandSuccess> {
    const who = await authorise(context, moveBoardCommand.name);

    const outcome = await executeCommand({
      database: context.database,
      commandName: moveBoardCommand.name,
      commandId: input.commandId,
      actorId: who.actor.userId,
      run: async (transaction) => {
        const board = await loadWritableBoard(accessFor(transaction, who), input.boardId);
        const position = await placeBoard({
          transaction: transaction.database,
          projectId: board.projectId,
          boardId: board.boardId,
          beforeBoardId: input.beforeBoardId,
          afterBoardId: input.afterBoardId,
        });

        await transaction.database
          .updateTable('board')
          .set({ position })
          .where('id', '=', board.boardId)
          .execute();

        recordBoardEvent(transaction, board, { name: 'board.boardMoved' });
      },
    });

    return outcome.applied ? createCommandSuccess(input.boardId) : createCommandSuccess();
  },
});

interface ArchiveBoardInput {
  commandId: string;
  boardId: string;
  moveCardsToBoardId?: string | null;
}

/**
 * Takes a board out of use, once its cards are somewhere else.
 *
 * Refuses rather than strands them, as removing a list does, and refuses the
 * last board outright. The cards land as `board.moveCardToBoard` would put
 * them, so an open card stays open and a finished one stays finished.
 */
export const archiveBoardHandler = defineCommandHandler({
  definition: archiveBoardCommand,

  async execute(input: ArchiveBoardInput, context): Promise<CommandSuccess> {
    const who = await authorise(context, archiveBoardCommand.name);

    const outcome = await executeCommand({
      database: context.database,
      commandName: archiveBoardCommand.name,
      commandId: input.commandId,
      actorId: who.actor.userId,
      run: (transaction) => archiveBoard(transaction, who, input),
    });

    return outcome.applied ? createCommandSuccess(input.boardId) : createCommandSuccess();
  },
});

async function archiveBoard(
  transaction: CommandTransaction,
  who: Authorised,
  input: ArchiveBoardInput,
): Promise<void> {
  const board = await loadWritableBoard(accessFor(transaction, who), input.boardId);
  const boards = await readProjectBoards(transaction.database, board.projectId);

  if (boards.length <= 1) {
    throw new LastBoardError();
  }

  const moved = await handCardsOn(transaction, {
    board,
    boards,
    destinationId: input.moveCardsToBoardId ?? null,
  });

  await transaction.database
    .updateTable('board')
    .set({ archivedAt: new Date() })
    .where('id', '=', board.boardId)
    .execute();

  recordBoardEvent(transaction, board, {
    name: 'board.boardArchived',
    payload: { movedCards: moved, movedTo: input.moveCardsToBoardId ?? null },
  });
}

interface HandingOn {
  readonly board: WritableBoard;
  readonly boards: Awaited<ReturnType<typeof readProjectBoards>>;
  readonly destinationId: string | null;
}

/**
 * Moves every card off a board that is going, and says how many there were.
 *
 * Open and closed alike: a finished card left on a removed board is a finished
 * card nobody can find. Each keeps the order it had, list by list, after what is
 * already on the list it lands on.
 *
 * `updated_at` is left alone. Nobody touched these cards, and saying they had
 * would hand the board every argument with their issues on the next sync.
 * Limits are not applied either, as removing a list does not apply them: a
 * refusal here would leave the cards on a board nobody can see.
 */
async function handCardsOn(transaction: CommandTransaction, handing: HandingOn): Promise<number> {
  const cards = await transaction.database
    .selectFrom('card')
    .innerJoin('list', 'list.id', 'card.listId')
    .select(['card.id', 'card.listId', 'card.closedAt'])
    .where('list.boardId', '=', handing.board.boardId)
    .orderBy('list.position')
    .orderBy('card.position')
    .execute();

  if (cards.length === 0) {
    return 0;
  }

  const destination = boardToReceive(handing, cards.length);
  const from = handing.boards.find((each) => each.id === handing.board.boardId);
  const now = new Date();

  for (const card of cards) {
    const landing = await landOnBoard(transaction.database, { card, from, to: destination, now });

    await transaction.database.updateTable('card').set(landing).where('id', '=', card.id).execute();

    recordWhenFinished(transaction, {
      card: { id: card.id, accountId: handing.board.accountId, projectId: handing.board.projectId },
      listId: landing.listId,
      finishesCards: destination.lists.some(
        (list) => list.id === landing.listId && list.finishesCards,
      ),
      before: card.closedAt,
      after: landing.closedAt,
    });
  }

  return cards.length;
}

/** The board the cards go to, which has to be another of this project's in use. */
function boardToReceive(handing: HandingOn, cardCount: number) {
  if (handing.destinationId === null) {
    throw new InvariantViolatedError(
      `That board still has ${String(cardCount)} cards on it. Say which board they should go to.`,
      { moveCardsToBoardId: 'Choose a board for the cards.' },
    );
  }

  if (handing.destinationId === handing.board.boardId) {
    throw new InvariantViolatedError('The cards cannot stay on the board being removed.', {
      moveCardsToBoardId: 'Choose another board.',
    });
  }

  const destination = handing.boards.find((each) => each.id === handing.destinationId);

  if (destination === undefined) {
    throw new BoardNotFoundError();
  }

  return destination;
}
