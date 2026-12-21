import { describe, expect, it } from 'vitest';

import {
  arrivingListOf,
  closingListOf,
  landingListFor,
  type ListOnABoard,
} from './landing-list.js';

const SPRINT: readonly ListOnABoard[] = [
  { id: 'backlog', name: 'Backlog', closesCards: false },
  { id: 'doing', name: 'In progress', closesCards: false },
  { id: 'review', name: 'Ready for review', closesCards: false },
  { id: 'done', name: 'Done', closesCards: true },
];

/** A board with a Won't do column second, the way RimworldMods keeps one. */
const WITH_WONT_DO: readonly ListOnABoard[] = [
  { id: 'backlog', name: 'Backlog', closesCards: false },
  { id: 'wont', name: 'Wont DO', closesCards: true },
  { id: 'doing', name: 'In progress', closesCards: false },
  { id: 'done', name: 'Done', closesCards: true },
];

describe('GIVEN a card moving to a board whose lists it knows by name', () => {
  describe('WHEN it is open on a list the other board also has', () => {
    it('THEN it lands on that list, so work in progress stays in progress', () => {
      expect(landingListFor({ listName: 'In progress', isClosed: false }, SPRINT)).toBe('doing');
    });

    it('THEN the name is matched without case or the spaces around it', () => {
      expect(landingListFor({ listName: '  ready FOR review ', isClosed: false }, SPRINT)).toBe(
        'review',
      );
    });
  });

  describe('WHEN it is open on a list the other board does not have', () => {
    it('THEN it lands on the first list, where work arrives', () => {
      expect(landingListFor({ listName: 'In outsourcing', isClosed: false }, SPRINT)).toBe(
        'backlog',
      );
    });
  });

  describe('WHEN it is open and its namesake on the other board closes cards', () => {
    it('THEN it lands on the first list rather than being closed by the move', () => {
      // A board that ends on `Ready for Release` and a card sitting in its own
      // `Ready for Release`, which on its old board left cards open.
      const shipping = [
        ...SPRINT.slice(0, 3),
        { id: 'release', name: 'Ready for Release', closesCards: true },
      ];

      expect(landingListFor({ listName: 'Ready for Release', isClosed: false }, shipping)).toBe(
        'backlog',
      );
    });
  });

  describe('WHEN it is closed', () => {
    it('THEN it lands on the list the other board closes cards in, whatever that is called', () => {
      const shipping = [
        ...SPRINT.slice(0, 3),
        { id: 'shipped', name: 'Shipped', closesCards: true },
      ];

      expect(landingListFor({ listName: 'Done', isClosed: true }, shipping)).toBe('shipped');
    });

    it('THEN a Won’t do column before Done is passed over', () => {
      expect(landingListFor({ listName: 'Done', isClosed: true }, WITH_WONT_DO)).toBe('done');
    });

    it('THEN a card closed in Won’t do lands in the other board’s Won’t do', () => {
      expect(landingListFor({ listName: 'Wont DO', isClosed: true }, WITH_WONT_DO)).toBe('wont');
    });

    it('THEN on a board with no Won’t do column it lands in that board’s Done', () => {
      expect(landingListFor({ listName: 'Wont DO', isClosed: true }, SPRINT)).toBe('done');
    });

    it('THEN a namesake that leaves cards open is passed over, rather than opening it', () => {
      const lists = [
        { id: 'wont', name: 'Wont DO', closesCards: false },
        { id: 'done', name: 'Done', closesCards: true },
      ];

      expect(landingListFor({ listName: 'Wont DO', isClosed: true }, lists)).toBe('done');
    });
  });
});

describe('GIVEN a board whose every list closes cards', () => {
  describe('WHEN an open card moves to it', () => {
    it('THEN it lands on the first list, because there is nowhere open on the board', () => {
      expect(
        landingListFor({ listName: 'In progress', isClosed: false }, [
          { id: 'only', name: 'Done', closesCards: true },
        ]),
      ).toBe('only');
    });
  });
});

describe('GIVEN a board with no lists left on it', () => {
  describe('WHEN a card moves to it', () => {
    it('THEN there is nowhere to land, and the caller is told so', () => {
      expect(landingListFor({ listName: 'Backlog', isClosed: false }, [])).toBeNull();
      expect(landingListFor({ listName: 'Done', isClosed: true }, [])).toBeNull();
    });
  });
});

describe('GIVEN a board with a Won’t do column ahead of its first open list', () => {
  const lists: readonly ListOnABoard[] = [
    { id: 'wont', name: 'Wont DO', closesCards: true },
    ...SPRINT,
  ];

  describe('WHEN where work arrives is asked', () => {
    it('THEN it is the first list that leaves cards open', () => {
      expect(arrivingListOf(lists)?.id).toBe('backlog');
    });
  });

  describe('WHEN where closed work goes is asked', () => {
    it('THEN it is the last list that closes cards, the board’s Done', () => {
      expect(closingListOf(lists)?.id).toBe('done');
    });
  });
});

describe('GIVEN a board with no list that closes cards', () => {
  describe('WHEN where closed work goes is asked', () => {
    it('THEN there is no answer, rather than a list that would leave it open', () => {
      expect(closingListOf(SPRINT.slice(0, 3))).toBeUndefined();
    });
  });
});
