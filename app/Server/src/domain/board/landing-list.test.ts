import { describe, expect, it } from 'vitest';

import { landingListFor, type ListOnABoard } from './landing-list.js';

const SPRINT: readonly ListOnABoard[] = [
  { id: 'backlog', name: 'Backlog' },
  { id: 'doing', name: 'In progress' },
  { id: 'review', name: 'Ready for review' },
  { id: 'done', name: 'Done' },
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

  describe('WHEN it is open and its namesake is the list the other board finishes on', () => {
    it('THEN it lands on the first list rather than being closed by the move', () => {
      // A board that ends on `Ready for Release` and a card sitting in its own
      // `Ready for Release`, which on its old board was not the last list.
      const shipping = [...SPRINT.slice(0, 3), { id: 'release', name: 'Ready for Release' }];

      expect(landingListFor({ listName: 'Ready for Release', isClosed: false }, shipping)).toBe(
        'backlog',
      );
    });
  });

  describe('WHEN it is closed', () => {
    it('THEN it lands on the list the other board finishes on, whatever that is called', () => {
      const shipping = [...SPRINT.slice(0, 3), { id: 'shipped', name: 'Shipped' }];

      expect(landingListFor({ listName: 'Done', isClosed: true }, shipping)).toBe('shipped');
    });
  });
});

describe('GIVEN a board with only one list', () => {
  describe('WHEN an open card moves to it', () => {
    it('THEN it lands on that list, because there is nowhere else on the board', () => {
      expect(landingListFor({ listName: 'In progress', isClosed: false }, [SPRINT[0]!])).toBe(
        'backlog',
      );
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
