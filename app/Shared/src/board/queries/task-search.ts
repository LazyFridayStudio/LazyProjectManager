import { z } from 'zod';

/**
 * The longest search the Tasks screens send.
 *
 * Longer than any key or title somebody types to find one, and short enough
 * that a whole description pasted into the box is refused rather than compared
 * against every card on the board.
 */
export const MAXIMUM_TASK_SEARCH_LENGTH = 100;

/**
 * What the Tasks screens are narrowed to, as somebody types it.
 *
 * `board.view` and `board.taskList` both take it as `search`, so an agent asks
 * the same question the search box does. Case is ignored, and a card is found
 * when:
 *
 * - its title or its description contains the text — `winch` finds
 *   "Crane winch clips through the deck";
 * - its key is the text — `SLTM-ART-31`;
 * - its key ends with the text after a dash — `31` or `ART-31` find
 *   SLTM-ART-31, and not SLTM-ART-131. A number is a card's number, not a
 *   fragment of every key with those digits in it.
 *
 * A legend is found when it is, or when any card under it is: it is a heading
 * over a clump, and taking it off the board would take away the way to the card
 * somebody was looking for.
 *
 * The search runs before a list's cap, so a card past the first
 * `MAXIMUM_CARDS_PER_LIST` of its list is still found. Empty, or only spaces,
 * is no search at all.
 */
export const taskSearchSchema = z.string().trim().max(MAXIMUM_TASK_SEARCH_LENGTH).optional();
