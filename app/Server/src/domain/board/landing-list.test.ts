import { describe, expect, it } from 'vitest';

import { arrivingListOf, doneListOf, landingListFor, type ListOnABoard } from './landing-list.js';

/** A list that leaves cards open. */
function open(id: string, name: string): ListOnABoard {
  return { id, name, closesCards: false, finishesCards: false };
}

/** A list that closes cards without their being done, like Won't do. */
function closes(id: string, name: string): ListOnABoard {
  return { id, name, closesCards: true, finishesCards: false };
}

/** A list whose cards are done. */
function done(id: string, name: string): ListOnABoard {
  return { id, name, closesCards: true, finishesCards: true };
}

const SPRINT: readonly ListOnABoard[] = [
  open('backlog', 'Backlog'),
  open('doing', 'In progress'),
  open('review', 'Ready for review'),
  done('done', 'Done'),
];

/** A board with a Won't do column second, the way RimworldMods keeps one. */
const WITH_WONT_DO: readonly ListOnABoard[] = [
  open('backlog', 'Backlog'),
  closes('wont', 'Wont DO'),
  open('doing', 'In progress'),
  done('done', 'Done'),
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
      const shipping = [...SPRINT.slice(0, 3), done('release', 'Ready for Release')];

      expect(landingListFor({ listName: 'Ready for Release', isClosed: false }, shipping)).toBe(
        'backlog',
      );
    });
  });

  describe('WHEN it is closed', () => {
    it('THEN it lands on the other board’s Done list, whatever that is called', () => {
      const shipping = [...SPRINT.slice(0, 3), done('shipped', 'Shipped')];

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
      const lists = [open('wont', 'Wont DO'), done('done', 'Done')];

      expect(landingListFor({ listName: 'Wont DO', isClosed: true }, lists)).toBe('done');
    });
  });
});

describe('GIVEN a board whose every list closes cards', () => {
  describe('WHEN an open card moves to it', () => {
    it('THEN it lands on the first list, because there is nowhere open on the board', () => {
      expect(
        landingListFor({ listName: 'In progress', isClosed: false }, [done('only', 'Done')]),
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
  const lists: readonly ListOnABoard[] = [closes('wont', 'Wont DO'), ...SPRINT];

  describe('WHEN where work arrives is asked', () => {
    it('THEN it is the first list that leaves cards open', () => {
      expect(arrivingListOf(lists)?.id).toBe('backlog');
    });
  });

  describe('WHEN where done work goes is asked', () => {
    it('THEN it is the board’s Done list', () => {
      expect(doneListOf(lists)?.id).toBe('done');
    });
  });
});

describe('GIVEN a board whose Won’t do column is its last list', () => {
  const lists: readonly ListOnABoard[] = [...SPRINT, closes('wont', 'Wont DO')];

  describe('WHEN where done work goes is asked', () => {
    it('THEN it is still the Done list, because the switch says so and not the order', () => {
      expect(doneListOf(lists)?.id).toBe('done');
    });
  });
});

describe('GIVEN a board with no Done list but one that closes cards', () => {
  describe('WHEN where done work goes is asked', () => {
    it('THEN it is the last list that closes cards, so a closed issue still lands', () => {
      expect(doneListOf([open('backlog', 'Backlog'), closes('wont', 'Wont DO')])?.id).toBe('wont');
    });
  });
});

describe('GIVEN a board with no list that closes cards', () => {
  describe('WHEN where done work goes is asked', () => {
    it('THEN there is no answer, rather than a list that would leave it open', () => {
      expect(doneListOf(SPRINT.slice(0, 3))).toBeUndefined();
    });
  });
});
