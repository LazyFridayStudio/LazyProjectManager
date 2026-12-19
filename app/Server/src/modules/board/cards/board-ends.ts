import type { Database, DatabaseTransaction } from '@lpm/database';

import { InvariantViolatedError } from '../../../domain/index.js';

/** A list, as both ends of a board need to read it. */
export interface BoardList {
  readonly id: string;
  readonly name: string;
  readonly color: string;
}

/** Where a card goes on, where it goes when finished, and every list between. */
export interface BoardEnds {
  readonly arriving: string;
  readonly finished: string;
  readonly lists: readonly BoardList[];
}

/** One of a project's boards in use, with its lists in the order it draws them. */
export interface ProjectBoard {
  readonly id: string;
  readonly name: string;
  readonly lists: readonly BoardList[];
}

/**
 * The two ends of one board.
 *
 * The first and the last by position, which is how a board is read: work arrives
 * on the left and finishes on the right. By position rather than by name, so a
 * studio that calls its last column Shipped keeps the behaviour they can see
 * rather than the one a string match guessed at.
 *
 * Shared by the sync and by `board.moveCard` because closing is a move, and two
 * readings of which list means finished are two answers to the same question —
 * see `closingStampFor`. Each board has its own ends: a card in a sprint
 * board's Done is finished whatever the main board's last column is called.
 */
export async function readBoardEnds(
  database: DatabaseTransaction,
  boardId: string,
): Promise<BoardEnds> {
  const lists = await database
    .selectFrom('list')
    .select(['list.id', 'list.name', 'list.color'])
    .where('list.boardId', '=', boardId)
    .where('list.archivedAt', 'is', null)
    .orderBy('list.position')
    .execute();

  return endsOf(lists);
}

/**
 * The ends of a board whose lists are already in hand.
 *
 * Throws for a board with every list archived. Nothing can be put on it, and
 * inventing a list to hold a card would be this deciding what somebody's board
 * is.
 */
export function endsOf(lists: readonly BoardList[]): BoardEnds {
  const arriving = lists[0]?.id;
  const finished = lists.at(-1)?.id;

  if (arriving === undefined || finished === undefined) {
    throw new InvariantViolatedError(
      'This board has no lists to put issues on. Add one and try again.',
    );
  }

  return { arriving, finished, lists };
}

/**
 * Every board a project has in use, in order, each with its lists.
 *
 * One statement, because the sync needs all of them at once — a linked card can
 * be on any board — and the board commands need the one a card is going to.
 * The first is the main board.
 */
export async function readProjectBoards(
  database: Database | DatabaseTransaction,
  projectId: string,
): Promise<ProjectBoard[]> {
  const rows = await database
    .selectFrom('board')
    .leftJoin('list', (join) =>
      join.onRef('list.boardId', '=', 'board.id').on('list.archivedAt', 'is', null),
    )
    .select([
      'board.id as boardId',
      'board.name as boardName',
      'list.id as listId',
      'list.name as listName',
      'list.color as listColor',
    ])
    .where('board.projectId', '=', projectId)
    .where('board.archivedAt', 'is', null)
    // The same order the picker uses, so "the main board" is one answer.
    .orderBy('board.position')
    .orderBy('board.createdAt')
    .orderBy('board.id')
    .orderBy('list.position')
    .execute();

  const boards = new Map<string, { id: string; name: string; lists: BoardList[] }>();

  for (const row of rows) {
    const board = boards.get(row.boardId) ?? { id: row.boardId, name: row.boardName, lists: [] };

    boards.set(row.boardId, board);

    if (row.listId !== null && row.listName !== null && row.listColor !== null) {
      board.lists.push({ id: row.listId, name: row.listName, color: row.listColor });
    }
  }

  return [...boards.values()];
}
