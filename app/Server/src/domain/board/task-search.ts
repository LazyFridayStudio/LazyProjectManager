/**
 * The patterns a search on the Tasks screens is compared with, as `ilike`
 * takes them.
 *
 * Made here rather than in the statement because which text means what is a
 * rule — a bare number is a card's number, not a fragment of every key with
 * those digits in it — and a rule that needs a database to be tested is in the
 * wrong folder. `taskSearchSchema` in Shared says the same thing to whoever is
 * asking.
 */
export interface TaskSearchPatterns {
  /** Anywhere in a title or a description. */
  readonly anywhere: string;
  /** The whole key, as it is pasted: `SLTM-ART-31`. */
  readonly wholeKey: string;
  /**
   * The end of a key, from a dash: `31` and `ART-31` are SLTM-ART-31, and not
   * SLTM-ART-131 — the dash is what keeps one number from finding every number
   * that ends with it.
   */
  readonly keyEnd: string;
}

/** The patterns for a search, or null when there is nothing to search for. */
export function readTaskSearchPatterns(search: string | undefined): TaskSearchPatterns | null {
  const text = search?.trim() ?? '';

  if (text === '') {
    return null;
  }

  const literal = escapeLikePattern(text);

  return { anywhere: `%${literal}%`, wholeKey: literal, keyEnd: `%-${literal}` };
}

/**
 * The text with `%`, `_` and the backslash that escapes them made literal.
 *
 * A search for `shadow_key` is a search for those ten characters. Left as it
 * was, the `_` would find `shadow-key` and `shadowXkey` as well, and a `%`
 * would find everything.
 */
export function escapeLikePattern(text: string): string {
  return text.replace(/[\\%_]/g, (character) => `\\${character}`);
}
