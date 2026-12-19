import { z } from 'zod';

import { listColorSchema } from './board-vocabulary.js';

/**
 * The words a project's card types are described in.
 *
 * A type belongs to a project. A studio adds story, spike, audio or QA beside
 * the four every project starts with, and renames, recolours, reorders or
 * retires any of them. A card holds a reference to one of these rows, so once a
 * project exists nothing about the first four is special: they are only where
 * it started.
 *
 * Migration `0067-a-project-names-its-own-card-types` repeats the four rather
 * than importing them, because a migration must keep meaning what it meant on
 * the day it ran.
 */

/** `Story`, `QA`. What the picker and the chip say, so short. */
export const cardTypeNameSchema = z.string().trim().min(1, 'Name the type.').max(40);

/**
 * What the middle of a key may be: uppercase letters and digits, starting with
 * a letter, ten at most.
 *
 * `SLTM-STORY-12` has to survive a commit message and a whiteboard the way the
 * project code does, and a dash inside it would make the key unreadable.
 */
export const CARD_TYPE_PREFIX_SHAPE = '[A-Z][A-Z0-9]{0,9}';

const CARD_TYPE_PREFIX_PATTERN = new RegExp(`^${CARD_TYPE_PREFIX_SHAPE}$`);

export const cardTypePrefixSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(CARD_TYPE_PREFIX_PATTERN, 'Use up to ten letters or digits, starting with a letter.');

/** The dot on a chip, chosen the way a list's colour is. */
export const cardTypeColorSchema = listColorSchema;

/**
 * The repository label that says an issue is this type.
 *
 * Fifty characters because that is as long as GitHub lets a label be. Matched
 * ignoring case, because `Bug` and `bug` are one label to everybody but a string
 * comparison.
 */
export const githubLabelSchema = z.string().trim().min(1, 'Name the label.').max(50);

export interface SeededCardType {
  readonly name: string;
  readonly prefix: string;
  readonly color: string;
  readonly githubLabel: string | null;
  readonly isDefault: boolean;
}

/**
 * What every new project starts with: the four kinds of card there were before
 * a project could name its own, with the colours they always had.
 *
 * Task is the default, which is what an issue with no label anybody recognises
 * has always become. Bug names the `bug` label, the one signal a repository
 * gives that studios actually use.
 */
export const SEEDED_CARD_TYPES: readonly SeededCardType[] = [
  { name: 'Art', prefix: 'ART', color: '#eda363', githubLabel: null, isDefault: false },
  { name: 'Task', prefix: 'TASK', color: '#63aeeb', githubLabel: null, isDefault: true },
  { name: 'Bug', prefix: 'BUG', color: '#eb7d73', githubLabel: 'bug', isDefault: false },
  { name: 'Build', prefix: 'BUILD', color: '#63eba3', githubLabel: null, isDefault: false },
];

/**
 * A card's type as a card carries it: what to call it and what colour to draw.
 *
 * On the card rather than looked up, so a board, a row and a panel each draw the
 * type from the one answer they already have. The id is what a filter and the
 * picker compare.
 */
export const cardTypeSummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  color: z.string(),
});

export type CardTypeSummary = z.infer<typeof cardTypeSummarySchema>;
