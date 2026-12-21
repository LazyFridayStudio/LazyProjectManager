import type { DatabaseTransaction } from '@lpm/database';

import { DEFAULT_LISTS, POSITION_STEP } from '../../../domain/index.js';

/** A list as a new board takes it: what it is called, looks like and holds. */
interface ListShape {
  readonly id: string | null;
  readonly name: string;
  readonly color: string;
  readonly wipLimit: number | null;
  readonly closesCards: boolean;
  readonly finishesCards: boolean;
  readonly nextListId: string | null;
  readonly backListId: string | null;
}

/**
 * Gives a new board its lists: a copy of another board's, or the defaults.
 *
 * A copy keeps the names, colours and limits, whether each closes cards and
 * whether they are done there, and where
 * each list usually sends a card next — pointed at the new board's own lists,
 * since pointing at the old board's would offer a step off the board. Positions
 * are laid out afresh, a step apart, because the old board's could be anything
 * after a year of drags.
 *
 * A board with no lists to copy gets the defaults rather than nothing: a board
 * nothing can be put on is not a board anybody asked for.
 */
export async function giveBoardItsLists(
  transaction: DatabaseTransaction,
  board: { readonly id: string; readonly copyFrom: string | null },
): Promise<void> {
  const copied = board.copyFrom === null ? [] : await listsOf(transaction, board.copyFrom);
  const shapes: readonly ListShape[] = copied.length > 0 ? copied : defaultShapes();
  const newIdByOld = new Map<string, string>();

  for (const [index, shape] of shapes.entries()) {
    const list = await transaction
      .insertInto('list')
      .values({
        boardId: board.id,
        name: shape.name,
        color: shape.color,
        wipLimit: shape.wipLimit,
        closesCards: shape.closesCards,
        finishesCards: shape.finishesCards,
        position: (index + 1) * POSITION_STEP,
      })
      .returning('id')
      .executeTakeFirstOrThrow();

    if (shape.id !== null) {
      newIdByOld.set(shape.id, list.id);
    }
  }

  await copyFlow(transaction, shapes, newIdByOld);
}

/** Where each copied list sends a card, pointed at the new board's lists. */
async function copyFlow(
  transaction: DatabaseTransaction,
  shapes: readonly ListShape[],
  newIdByOld: ReadonlyMap<string, string>,
): Promise<void> {
  for (const shape of shapes) {
    const listId = shape.id === null ? undefined : newIdByOld.get(shape.id);
    const nextListId =
      shape.nextListId === null ? null : (newIdByOld.get(shape.nextListId) ?? null);
    const backListId =
      shape.backListId === null ? null : (newIdByOld.get(shape.backListId) ?? null);

    if (listId !== undefined && (nextListId !== null || backListId !== null)) {
      await transaction
        .updateTable('list')
        .set({ nextListId, backListId })
        .where('id', '=', listId)
        .execute();
    }
  }
}

async function listsOf(transaction: DatabaseTransaction, boardId: string): Promise<ListShape[]> {
  return transaction
    .selectFrom('list')
    .select([
      'id',
      'name',
      'color',
      'wipLimit',
      'closesCards',
      'finishesCards',
      'nextListId',
      'backListId',
    ])
    .where('boardId', '=', boardId)
    .where('archivedAt', 'is', null)
    .orderBy('position')
    .execute();
}

function defaultShapes(): ListShape[] {
  return DEFAULT_LISTS.map((list) => ({
    id: null,
    name: list.name,
    color: list.color,
    wipLimit: list.wipLimit,
    closesCards: list.closesCards,
    finishesCards: list.finishesCards,
    nextListId: null,
    backListId: null,
  }));
}
