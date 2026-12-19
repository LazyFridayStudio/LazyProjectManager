import { MAXIMUM_CARDS_PER_LIST, MAXIMUM_TASK_SEARCH_LENGTH, type BoardList } from '@lpm/shared';

import { isFiltering, type TaskFilters } from './task-filters.js';

/**
 * Searching the Tasks screens, from the browser's side.
 *
 * The search itself runs on the server, inside the statement that reads the
 * board: a card is found by words in its description, which the board does not
 * carry, and a card past the first two hundred of its list has to be findable
 * too. What is here is what the address bar and the screen make of it.
 */

/**
 * A search read from the address bar, or `''` for none.
 *
 * Somebody else's to write to, so read with care: the router reads `?search=31`
 * as the number 31, a hand-made address can be any length, and a search the
 * server would refuse as too long is worse than one cut short — the first opens
 * an error where the board should be.
 */
export function readTaskSearch(raw: unknown): string {
  if (typeof raw !== 'string' && typeof raw !== 'number' && typeof raw !== 'boolean') {
    return '';
  }

  return String(raw).trim().slice(0, MAXIMUM_TASK_SEARCH_LENGTH);
}

/** What a Tasks screen carries after its path: which board, and what it is searched for. */
export interface TasksAddressSearch {
  readonly board?: string;
  readonly search?: string;
}

/**
 * The address for a board on screen, with its search beside the board when
 * there is one.
 *
 * Every way of moving between the Tasks screens goes through this — another
 * board, the other view — so a search survives all of them. Somebody who
 * searched for a card and then looked at it as a list is still looking for it.
 */
export function tasksAddress(boardId: string, search: string): TasksAddressSearch {
  return search === '' ? { board: boardId } : { board: boardId, search };
}

/**
 * Whether anything is narrowing the cards on screen: a filter chosen, or a
 * search typed.
 *
 * The two are kept apart because they live in different places — the search
 * in the address, so a narrowed view can be shared, and the filters for the
 * visit — but the screen asks one question of both: is what I am looking at
 * everything?
 */
export function isNarrowed(filters: TaskFilters, search: string): boolean {
  return isFiltering(filters) || search !== '';
}

/**
 * How many cards the cap left out of one list, for the line under it.
 *
 * Without a search it is the open cards the list did not return. A search runs
 * before the cap, and `count` is every open card on the list whether it was
 * found or not — so it says nothing about what the search left out. All that is
 * known then is whether the list came back full, which is `'some'`.
 */
export function cardsLeftOut(
  list: Pick<BoardList, 'count' | 'cards'>,
  search: string,
): number | 'some' {
  if (search === '') {
    return Math.max(0, list.count - list.cards.length);
  }

  return list.cards.length >= MAXIMUM_CARDS_PER_LIST ? 'some' : 0;
}
