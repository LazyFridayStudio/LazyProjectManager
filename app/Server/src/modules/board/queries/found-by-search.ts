import { sql, type RawBuilder } from '@lpm/database';

import { readTaskSearchPatterns, type TaskSearchPatterns } from '../../../domain/index.js';

/**
 * Whether the card under `alias` is one a Tasks search finds, as a fragment of
 * the statement asking.
 *
 * A fragment rather than a lookup first, because `board.view` is one statement
 * and has to stay one: the search is compiled into it, as every other filter on
 * the board is. Shared by the board and the task list, which are two ways to
 * look at one board and must find the same cards on it.
 *
 * `true` when there is no search, so the statement has one shape whether
 * somebody is searching or not.
 */
export function foundBySearch(alias: string, search: string | undefined): RawBuilder<boolean> {
  const patterns = readTaskSearchPatterns(search);

  if (patterns === null) {
    return sql<boolean>`true`;
  }

  // A legend is found by its own words or by any card under it. It is the way
  // to the clump, and a search that took it away would take the way to the
  // card somebody was looking for with it.
  return sql<boolean>`(
    ${wordsMatch(alias, patterns)}
    or (
      ${sql.ref(`${alias}.is_legend`)}
      and exists (
        select 1
        from card as found_under
        where found_under.legend_id = ${sql.ref(`${alias}.id`)}
          and ${wordsMatch('found_under', patterns)}
      )
    )
  )`;
}

/** The card's own words: its title, its description and its key. */
function wordsMatch(alias: string, patterns: TaskSearchPatterns): RawBuilder<boolean> {
  const column = (name: string) => sql.ref(`${alias}.${name}`);

  return sql<boolean>`(
    ${column('title')} ilike ${patterns.anywhere}
    or ${column('description')} ilike ${patterns.anywhere}
    or ${column('card_key')} ilike ${patterns.wholeKey}
    or ${column('card_key')} ilike ${patterns.keyEnd}
  )`;
}
