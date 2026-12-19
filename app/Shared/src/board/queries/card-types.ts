import { z } from 'zod';

import { defineQuery } from '../../envelope/query-definition.js';
import { projectSlugSchema } from '../../projects/project-vocabulary.js';

/**
 * One of a project's card types, as the settings screen and the pickers read it.
 *
 * Retired types are listed too. A card that is one still has to be drawn and
 * filtered, and the settings screen is where it is brought back; the pickers
 * leave it out unless the card being edited already is one.
 */
export const projectCardTypeSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  color: z.string(),
  /** The middle of a new card's key, as in `SLTM-STORY-12`. */
  prefix: z.string(),
  /** The repository label an issue arrives as this type by. Null for none. */
  githubLabel: z.string().nullable(),
  /** What a new card starts as, and what an unrecognised issue becomes. */
  isDefault: z.boolean(),
  retired: z.boolean(),
  /**
   * How many cards are this type, finished ones included.
   *
   * What deleting it would have to move, which is why a type with any cannot be
   * deleted without saying where they go.
   */
  cardCount: z.number().int().nonnegative(),
});

export type ProjectCardType = z.infer<typeof projectCardTypeSchema>;

export const cardTypesViewSchema = z.object({
  projectId: z.string().uuid(),
  /** In the project's order, which is the order every picker offers them in. */
  cardTypes: z.array(projectCardTypeSchema),
});

export type CardTypesView = z.infer<typeof cardTypesViewSchema>;

/**
 * Every type one project has, for the screens that offer a choice of them and
 * for an agent deciding which id to set a card to.
 */
export const cardTypesQuery = defineQuery(
  'board.cardTypes',
  z.object({ slug: projectSlugSchema }),
  cardTypesViewSchema,
);
