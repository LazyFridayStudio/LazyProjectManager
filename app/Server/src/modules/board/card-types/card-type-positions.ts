import type { DatabaseTransaction } from '@lpm/database';

import { placeAmong, positionBetween, type PlacedRow } from '../../../domain/index.js';

export interface CardTypePlacement {
  readonly transaction: DatabaseTransaction;
  readonly projectId: string;
  /** The type being placed, left out of its own neighbour search. */
  readonly cardTypeId: string;
  /** The type it should end up in front of. */
  readonly beforeCardTypeId: string | null | undefined;
  /** The type it should end up behind. */
  readonly afterCardTypeId: string | null | undefined;
}

/**
 * Where a type lands among its project's others, spreading them out first if
 * the gap has closed.
 *
 * The arithmetic a board move does. Retired types are counted too: they are
 * still in the order, and putting one back in use puts it back where it was.
 */
export async function placeCardType(placement: CardTypePlacement): Promise<number> {
  const others = (await typesInProject(placement.transaction, placement.projectId)).filter(
    (type) => type.id !== placement.cardTypeId,
  );
  const landing = placeAmong(others, {
    before: placement.beforeCardTypeId,
    after: placement.afterCardTypeId,
  });

  for (const type of landing.spread) {
    await placement.transaction
      .updateTable('cardType')
      .set({ position: type.position })
      .where('id', '=', type.id)
      .execute();
  }

  return landing.position;
}

/** Where a new type goes: after every other, so making one reorders nothing. */
export async function placeAfterLastCardType(
  transaction: DatabaseTransaction,
  projectId: string,
): Promise<number> {
  const types = await typesInProject(transaction, projectId);

  return positionBetween(types.at(-1)?.position ?? null, null);
}

/** Every type the project has, in the order the picker draws them. */
async function typesInProject(
  transaction: DatabaseTransaction,
  projectId: string,
): Promise<PlacedRow[]> {
  const rows = await transaction
    .selectFrom('cardType')
    .select(['id', 'position'])
    .where('projectId', '=', projectId)
    .orderBy('position')
    .orderBy('createdAt')
    .orderBy('id')
    .execute();

  // `numeric` arrives from `pg` as a string, so every read goes through here.
  return rows.map((row) => ({ id: row.id, position: Number(row.position) }));
}
