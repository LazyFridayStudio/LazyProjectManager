import { describe, expect, it } from 'vitest';
import {
  MAXIMUM_CARDS_PER_LIST,
  MAXIMUM_TASK_SEARCH_LENGTH,
  type CardChip,
  type TaskRow,
} from '@lpm/shared';

import { cardChipMatches, NO_FILTERS, taskRowMatches, type TaskFilters } from './task-filters.js';
import { cardsLeftOut, isNarrowed, readTaskSearch, tasksAddress } from './task-search.js';

const SPRINT = '6ffafe22-a4d9-4bb8-b335-2d6e2910d903';
const TASK = { id: '00000000-0000-4000-8000-0000000000c1', name: 'Task', color: '#63aeeb' };
const BUG = { id: '00000000-0000-4000-8000-0000000000c2', name: 'Bug', color: '#eb7d73' };

function chip(over: Partial<CardChip> = {}): CardChip {
  return {
    id: '00000000-0000-4000-8000-00000000000a',
    cardKey: 'SLTM-TASK-5',
    type: TASK,
    title: 'Crane winch clips through the deck',
    priority: null,
    points: null,
    estimateMinutes: null,
    loggedMinutes: 0,
    dueOn: null,
    blocked: false,
    closed: false,
    assignee: null,
    isLegend: false,
    gathers: [],
    ...over,
  };
}

function filters(over: Partial<TaskFilters> = {}): TaskFilters {
  return { ...NO_FILTERS, ...over };
}

describe('GIVEN a search in the address bar', () => {
  describe('WHEN it was typed into the box', () => {
    it('THEN it is read as it was typed, without the spaces around it', () => {
      expect(readTaskSearch('  crane winch ')).toBe('crane winch');
    });
  });

  describe('WHEN it is a number, which the router reads as one', () => {
    it('THEN it is still a search for that number', () => {
      expect(readTaskSearch(31)).toBe('31');
    });
  });

  describe('WHEN there is none, or it is something no search could be', () => {
    it('THEN every card is shown', () => {
      expect(readTaskSearch(undefined)).toBe('');
      expect(readTaskSearch('   ')).toBe('');
      expect(readTaskSearch({ crane: true })).toBe('');
    });
  });

  describe('WHEN a hand-made address holds more than the server would take', () => {
    it('THEN it is cut short rather than opening an error where the board should be', () => {
      expect(readTaskSearch('x'.repeat(MAXIMUM_TASK_SEARCH_LENGTH + 40))).toHaveLength(
        MAXIMUM_TASK_SEARCH_LENGTH,
      );
    });
  });
});

describe('GIVEN somebody moving between the Tasks screens', () => {
  describe('WHEN they have searched for something', () => {
    it('THEN the search goes with the board, so another board or view is searched too', () => {
      expect(tasksAddress(SPRINT, 'crane')).toEqual({ board: SPRINT, search: 'crane' });
    });
  });

  describe('WHEN they have not', () => {
    it('THEN the address carries the board alone, rather than an empty search', () => {
      expect(tasksAddress(SPRINT, '')).toEqual({ board: SPRINT });
    });
  });
});

describe('GIVEN a board the search has already narrowed', () => {
  // What the server sent back for `crane`: a card with it in its title and a
  // bug with it in its description. The filters work on these, not on the board.
  const found = [chip(), chip({ cardKey: 'SLTM-BUG-8', type: BUG, title: 'Dock planks' })];

  describe('WHEN a filter is chosen as well', () => {
    it('THEN only the cards the search found and the filter keeps are shown', () => {
      const shown = found.filter((card) => cardChipMatches(card, filters({ types: [BUG.id] })));

      expect(shown.map((card) => card.cardKey)).toEqual(['SLTM-BUG-8']);
    });

    it('THEN the task list keeps the same cards by the same rule', () => {
      const rows = found.map((card) => ({ ...card, assignee: null }) as unknown as TaskRow);

      expect(
        rows
          .filter((row) => taskRowMatches(row, filters({ types: [BUG.id] })))
          .map((row) => row.cardKey),
      ).toEqual(['SLTM-BUG-8']);
    });
  });

  describe('WHEN asked whether what is on screen is everything', () => {
    it('THEN a search alone, a filter alone, or both, each say it is not', () => {
      expect(isNarrowed(NO_FILTERS, 'crane')).toBe(true);
      expect(isNarrowed(filters({ blocked: true }), '')).toBe(true);
      expect(isNarrowed(filters({ blocked: true }), 'crane')).toBe(true);
    });

    it('THEN neither says it is', () => {
      expect(isNarrowed(NO_FILTERS, '')).toBe(false);
    });
  });
});

describe('GIVEN a list longer than the board returns', () => {
  const full = {
    count: MAXIMUM_CARDS_PER_LIST + 40,
    cards: Array.from({ length: MAXIMUM_CARDS_PER_LIST }, () => chip()),
  };

  describe('WHEN nothing is searched for', () => {
    it('THEN the line under it counts what the cap left out', () => {
      expect(cardsLeftOut(full, '')).toBe(40);
    });
  });

  describe('WHEN a search filled it', () => {
    it('THEN it says some were left out, without claiming to know how many', () => {
      // The count is every open card, found or not, so it cannot say.
      expect(cardsLeftOut(full, 'crane')).toBe('some');
    });
  });

  describe('WHEN a search found fewer than the cap', () => {
    it('THEN nothing was left out, however many open cards the list holds', () => {
      expect(cardsLeftOut({ count: 400, cards: [chip()] }, 'crane')).toBe(0);
    });
  });
});
