import { describe, expect, it } from 'vitest';

import { closingStampFor, isNewlyFinished } from './closing.js';

const NOW = new Date('2026-09-08T10:00:00.000Z');
const EARLIER = new Date('2026-09-01T09:00:00.000Z');

describe('GIVEN a card that has landed in a list', () => {
  describe('WHEN the list closes cards', () => {
    it('THEN a card closing afresh is stamped with the moment it arrived', () => {
      expect(closingStampFor({ closesCards: true, closedAt: null, now: NOW })).toEqual(NOW);
    });

    it('THEN a card that stays closed keeps the stamp it had', () => {
      // Dragged up the Done column, or filed on another board, rather than
      // closed a second time.
      expect(closingStampFor({ closesCards: true, closedAt: EARLIER, now: NOW })).toEqual(EARLIER);
    });
  });

  describe('WHEN the list leaves cards open', () => {
    it('THEN an open card stays open', () => {
      expect(closingStampFor({ closesCards: false, closedAt: null, now: NOW })).toBeNull();
    });

    it('THEN a card taken back out of a list that closed it is opened again', () => {
      expect(closingStampFor({ closesCards: false, closedAt: EARLIER, now: NOW })).toBeNull();
    });
  });
});

describe('GIVEN a card that has landed on a Done list', () => {
  const done = { finishesCards: true };

  describe('WHEN it was open and now it is closed', () => {
    it('THEN it has just been done', () => {
      expect(isNewlyFinished({ ...done, before: null, after: NOW })).toBe(true);
    });
  });

  describe('WHEN it was closed in another list and is closed afresh here', () => {
    it('THEN it has just been done', () => {
      // Out of Won't do and into Done: given up on, and then done after all.
      expect(isNewlyFinished({ ...done, before: EARLIER, after: NOW })).toBe(true);
    });
  });

  describe('WHEN it kept its stamp, or is open', () => {
    it('THEN nothing was done', () => {
      // Moved along Done, or to another board's Done, keeping its stamp.
      expect(isNewlyFinished({ ...done, before: EARLIER, after: new Date(EARLIER) })).toBe(false);
      expect(isNewlyFinished({ ...done, before: EARLIER, after: null })).toBe(false);
      expect(isNewlyFinished({ ...done, before: null, after: null })).toBe(false);
    });
  });
});

describe('GIVEN a card that has landed on a list that closes it without its being done', () => {
  describe('WHEN it was open and now it is closed', () => {
    it('THEN it is not done, because Won’t do is not Done', () => {
      expect(isNewlyFinished({ finishesCards: false, before: null, after: NOW })).toBe(false);
    });
  });
});
