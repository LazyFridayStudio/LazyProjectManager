import type { DatabaseTransaction } from '@lpm/database';

import { placeAmong, positionBetween, type PlacedRow } from '../../../domain/index.js';

export interface BoardPlacement {
  readonly transaction: DatabaseTransaction;
  readonly projectId: string;
  /** The board being placed, left out of its own neighbour search. */
  readonly boardId: string;
  /** The board it should end up in front of. */
  readonly beforeBoardId: string | null | undefined;
  /** The board it should end up behind. */
  readonly afterBoardId: string | null | undefined;
}

/**
 * Where a board lands among its project's others, spreading them out first if
 * the gap has closed.
 *
 * The same arithmetic a list move does, for the same reason: a project has a
 * handful of boards, so reading them all costs nothing.
 */
export async function placeBoard(placement: BoardPlacement): Promise<number> {
  const others = (await boardsInProject(placement.transaction, placement.projectId)).filter(
    (board) => board.id !== placement.boardId,
  );
  const landing = placeAmong(others, {
    before: placement.beforeBoardId,
    after: placement.afterBoardId,
  });

  for (const board of landing.spread) {
    await placement.transaction
      .updateTable('board')
      .set({ position: board.position })
      .where('id', '=', board.id)
      .execute();
  }

  return landing.position;
}

/**
 * Where a new board goes: after every other.
 *
 * Last, so that making a board never changes which one is the main board — that
 * is a decision somebody makes on purpose, and a new sprint is not one.
 */
export async function placeAfterLastBoard(
  transaction: DatabaseTransaction,
  projectId: string,
): Promise<number> {
  const boards = await boardsInProject(transaction, projectId);

  return positionBetween(boards.at(-1)?.position ?? null, null);
}

/** Every board in use, in the order the picker draws them. */
async function boardsInProject(
  transaction: DatabaseTransaction,
  projectId: string,
): Promise<PlacedRow[]> {
  const rows = await transaction
    .selectFrom('board')
    .select(['id', 'position'])
    .where('projectId', '=', projectId)
    .where('archivedAt', 'is', null)
    .orderBy('position')
    .orderBy('createdAt')
    .orderBy('id')
    .execute();

  // `numeric` arrives from `pg` as a string, so every read goes through here.
  return rows.map((row) => ({ id: row.id, position: Number(row.position) }));
}
