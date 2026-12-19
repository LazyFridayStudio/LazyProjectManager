import { z } from 'zod';

import { defineCommand } from '../../envelope/command-definition.js';
import {
  cardTypeColorSchema,
  cardTypeNameSchema,
  cardTypePrefixSchema,
  githubLabelSchema,
} from '../card-type-vocabulary.js';

const cardTypeIdSchema = z.string().uuid();

/**
 * Adds a card type to a project, last in its order.
 *
 * The prefix is the middle of every key a card of this type is given, as in
 * `SLTM-STORY-12`. No two of a project's types share a prefix, a name (ignoring
 * case) or a label. `githubLabel` is the label on a repository issue that makes
 * it arrive as this type; leaving it out means no label does.
 */
export const createCardTypeCommand = defineCommand(
  'board.createCardType',
  z.object({
    projectId: z.string().uuid(),
    name: cardTypeNameSchema,
    prefix: cardTypePrefixSchema,
    color: cardTypeColorSchema,
    githubLabel: githubLabelSchema.nullish(),
  }),
);

/**
 * Renames, recolours or re-prefixes a type, or changes the label it answers to.
 *
 * Only the fields sent are written. **No card is re-keyed.** `EXMP-ART-208`
 * stays `EXMP-ART-208` after Art becomes `GFX`: the key is what somebody put in
 * a commit message. Only cards made afterwards take the new prefix. `null`
 * clears the label.
 */
export const updateCardTypeCommand = defineCommand(
  'board.updateCardType',
  z.object({
    cardTypeId: cardTypeIdSchema,
    name: cardTypeNameSchema.optional(),
    prefix: cardTypePrefixSchema.optional(),
    color: cardTypeColorSchema.optional(),
    githubLabel: githubLabelSchema.nullable().optional(),
  }),
);

/**
 * Moves a type to another place in the project's order, which is the order the
 * picker and the filters offer them in.
 *
 * Neighbours rather than an index, as a board move takes them.
 */
export const moveCardTypeCommand = defineCommand(
  'board.moveCardType',
  z.object({
    cardTypeId: cardTypeIdSchema,
    /** The type it should end up in front of. Null means it goes last. */
    beforeCardTypeId: cardTypeIdSchema.nullish(),
    /** The type it should end up behind. Null means it goes first. */
    afterCardTypeId: cardTypeIdSchema.nullish(),
  }),
);

/**
 * Retires a type, or puts a retired one back in use.
 *
 * A retired type is not offered for a new card or a changed one, and no issue
 * arrives as it. The cards that already are one keep it, and still read and
 * filter as it. The default type cannot be retired: something has to be what a
 * card is when nobody says.
 */
export const retireCardTypeCommand = defineCommand(
  'board.retireCardType',
  z.object({
    cardTypeId: cardTypeIdSchema,
    retired: z.boolean(),
  }),
);

/**
 * Makes a type the project's default.
 *
 * The default is what a new card starts as, and what an issue from a connected
 * repository becomes when none of its labels names a type. A project has
 * exactly one, so this takes it off whichever type had it. A retired type
 * cannot be the default.
 */
export const makeCardTypeDefaultCommand = defineCommand(
  'board.makeCardTypeDefault',
  z.object({ cardTypeId: cardTypeIdSchema }),
);

/**
 * Deletes a type for good.
 *
 * A type cards still are cannot simply go. `moveCardsToCardTypeId` says which
 * type they become first; without it, a type in use is refused, and retiring it
 * is the way to stop it being used without touching a card. Their keys do not
 * change. The default type cannot be deleted.
 */
export const deleteCardTypeCommand = defineCommand(
  'board.deleteCardType',
  z.object({
    cardTypeId: cardTypeIdSchema,
    moveCardsToCardTypeId: cardTypeIdSchema.nullish(),
  }),
);
