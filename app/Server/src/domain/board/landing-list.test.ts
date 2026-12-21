import { describe, expect, it } from 'vitest';

import {
  arrivingListOf,
  finishingListOf,
  landingListFor,
  type ListOnABoard,
} from './landing-list.js';

const SPRINT: readonly ListOnABoard[] = [
  { id: 'backlog', name: 'Backlog', closesAs: null },
  { id: 'doing', name: 'In progress', closesAs: null },
  { id: 'review', name: 'Ready for review', closesAs: null },
  { id: 'done', name: 'Done', closesAs: 'done' },
];

/** A board with a Won't do column second, the way RimworldMods keeps one. */
const WITH_WONT_DO: readonly ListOnABoard[] = [
  { id: 'backlog', name: 'Backlog', closesAs: null },
  { id: 'wont', name: 'Wont DO', closesAs: 'wontDo' },
  { id: 'doing', name: 'In progress', closesAs: null },
  { id: 'done', name: 'Done', closesAs: 'done' },
];

describe('GIVEN a card moving to a board whose lists it knows by name', () => {
  describe('WHEN it is open on a list the other board also has', () => {
    it('THEN it lands on that list, so work in progress stays in progress', () => {
      expect(landingListFor({ listName: 'In progress', end: null }, SPRINT)).toBe('doing');
    });

    it('THEN the name is matched without case or the spaces around it', () => {
      expect(landingListFor({ listName: '  ready FOR review ', end: null }, SPRINT)).toBe('review');
    });
  });

  describe('WHEN it is open on a list the other board does not have', () => {
    it('THEN it lands on the first list, where work arrives', () => {
      expect(landingListFor({ listName: 'In outsourcing', end: null }, SPRINT)).toBe('backlog');
    });
  });

  describe('WHEN it is open and its namesake on the other board closes cards', () => {
    it('THEN it lands on the first list rather than being closed by the move', () => {
      // A board that ends on `Ready for Release` and a card sitting in its own
      // `Ready for Release`, which on its old board left cards open.
      const shipping = [
        ...SPRINT.slice(0, 3),
        { id: 'release', name: 'Ready for Release', closesAs: 'done' as const },
      ];

      expect(landingListFor({ listName: 'Ready for Release', end: null }, shipping)).toBe(
        'backlog',
      );
    });
  });

  describe('WHEN it is done', () => {
    it('THEN it lands on the list the other board finishes on, whatever that is called', () => {
      const shipping = [
        ...SPRINT.slice(0, 3),
        { id: 'shipped', name: 'Shipped', closesAs: 'done' as const },
      ];

      expect(landingListFor({ listName: 'Done', end: 'done' }, shipping)).toBe('shipped');
    });

    it('THEN a Won’t do column before Done is passed over', () => {
      expect(landingListFor({ listName: 'Done', end: 'done' }, WITH_WONT_DO)).toBe('done');
    });
  });

  describe('WHEN it was closed as won’t do', () => {
    it('THEN it lands on the other board’s Won’t do column', () => {
      expect(landingListFor({ listName: 'Wont DO', end: 'wontDo' }, WITH_WONT_DO)).toBe('wont');
    });

    it('THEN on a board with no Won’t do column it lands where that board closes cards', () => {
      expect(landingListFor({ listName: 'Wont DO', end: 'wontDo' }, SPRINT)).toBe('done');
    });
  });
});

describe('GIVEN a board whose every list closes cards', () => {
  describe('WHEN an open card moves to it', () => {
    it('THEN it lands on the first list, because there is nowhere open on the board', () => {
      expect(
        landingListFor({ listName: 'In progress', end: null }, [
          { id: 'only', name: 'Done', closesAs: 'done' },
        ]),
      ).toBe('only');
    });
  });
});

describe('GIVEN a board with no lists left on it', () => {
  describe('WHEN a card moves to it', () => {
    it('THEN there is nowhere to land, and the caller is told so', () => {
      expect(landingListFor({ listName: 'Backlog', end: null }, [])).toBeNull();
      expect(landingListFor({ listName: 'Done', end: 'done' }, [])).toBeNull();
    });
  });
});

describe('GIVEN a board with a Won’t do column ahead of its first open list', () => {
  const lists: readonly ListOnABoard[] = [
    { id: 'wont', name: 'Wont DO', closesAs: 'wontDo' },
    ...SPRINT,
  ];

  describe('WHEN where work arrives is asked', () => {
    it('THEN it is the first list that leaves cards open', () => {
      expect(arrivingListOf(lists)?.id).toBe('backlog');
    });
  });

  describe('WHEN where done work goes is asked', () => {
    it('THEN it is the first list that closes cards as done', () => {
      expect(finishingListOf(lists, 'done')?.id).toBe('done');
    });
  });
});

describe('GIVEN a board with no list that closes cards', () => {
  describe('WHEN where finished work goes is asked', () => {
    it('THEN there is no answer, rather than a list that would leave it open', () => {
      expect(finishingListOf(SPRINT.slice(0, 3), 'done')).toBeUndefined();
    });
  });
});
