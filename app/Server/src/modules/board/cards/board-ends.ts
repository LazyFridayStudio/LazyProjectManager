import type { Database, DatabaseTransaction } from '@lpm/database';
import type { ListEnd } from '@lpm/shared';

import { arrivingListOf, finishingListOf, InvariantViolatedError } from '../../../domain/index.js';

/** A list, as both ends of a board need to read it. */
export interface BoardList {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  /** How it closes the cards that land on it, or null for a list that leaves them open. */
  readonly closesAs: ListEnd | null;
}

/** Where a card goes on, where it goes each way it can close, and every list between. */
export interface BoardEnds {
  readonly arriving: string;
  /** Where a card closed each way goes: done to Done, won't do to Won't do. */
  readonly closing: Readonly<Record<ListEnd, string>>;
  readonly lists: readonly BoardList[];
}

/** One of a project's boards in use, with its lists in the order it draws them. */
export interface ProjectBoard {
  readonly id: string;
  readonly name: string;
  readonly lists: readonly BoardList[];
}

/**
 * The ends of a board whose lists are already in hand.
 *
 * Work arrives on the first list that leaves cards open, and a card closed one
 * way goes to the first list that closes cards that way — or, on a board with no
 * Won't do column, to wherever it closes cards at all. See `landingListFor` for
 * why by position rather than by name.
 *
 * Each board has its own ends: a card in a sprint board's Done is finished
 * whatever the main board's columns are called.
 *
 * Throws for a board with every list archived, or with none that closes cards.
 * Nothing can be put on the first, and nothing finished on the second, and
 * inventing a list to stand in would be this deciding what somebody's board is.
 */
export function endsOf(lists: readonly BoardList[]): BoardEnds {
  const arriving = arrivingListOf(lists)?.id;
  const done = finishingListOf(lists, 'done')?.id;
  const wontDo = finishingListOf(lists, 'wontDo')?.id;

  if (arriving === undefined) {
    throw new InvariantViolatedError(
      'This board has no lists to put issues on. Add one and try again.',
    );
  }

  if (done === undefined || wontDo === undefined) {
    throw new InvariantViolatedError(
      'This board has no list that closes cards. Set one to close them and try again.',
    );
  }

  return { arriving, closing: { done, wontDo }, lists };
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
      'list.closesAs as listClosesAs',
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
      board.lists.push({
        id: row.listId,
        name: row.listName,
        color: row.listColor,
        closesAs: row.listClosesAs,
      });
    }
  }

  return [...boards.values()];
}
