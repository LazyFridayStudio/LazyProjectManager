import type { ProjectCardType } from '@lpm/shared';

/** One entry in a type picker. */
export interface CardTypeOption {
  readonly value: string;
  readonly label: string;
}

/**
 * The types a picker offers, in the project's order.
 *
 * Every type still in use, and the one the card already is even if it has been
 * retired since: a picker that could not show what the card is would read as
 * though the card had no type, and saving the form would look like changing it.
 * Marked, so nobody chooses it again by accident.
 */
export function cardTypeOptions(
  types: readonly ProjectCardType[],
  currentId: string | null,
): CardTypeOption[] {
  return types
    .filter((type) => !type.retired || type.id === currentId)
    .map((type) => ({
      value: type.id,
      label: type.retired ? `${type.name} (retired)` : type.name,
    }));
}

/** The type a new card starts as, or null while the project's types are loading. */
export function defaultCardTypeId(types: readonly ProjectCardType[] | undefined): string | null {
  return types?.find((type) => type.isDefault)?.id ?? null;
}

/**
 * The types a filter offers: every one a card on screen could be.
 *
 * Retired ones too, while any card still is one. A filter is for finding the
 * cards that are there, and the old Build cards are still there.
 */
export function filterableCardTypes(types: readonly ProjectCardType[]): ProjectCardType[] {
  return types.filter((type) => !type.retired || type.cardCount > 0);
}
