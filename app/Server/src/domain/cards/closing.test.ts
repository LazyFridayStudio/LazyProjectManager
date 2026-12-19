import { describe, expect, it } from 'vitest';

import { closingStampFor, isNewlyFinished } from './closing.js';

const NOW = new Date('2026-09-08T10:00:00.000Z');
const EARLIER = new Date('2026-09-01T09:00:00.000Z');

describe('GIVEN a card that has landed in a list', () => {
  describe('WHEN the list is the one the board finishes on', () => {
    it('THEN an open card is stamped with the moment it arrived', () => {
      expect(closingStampFor({ isFinishingList: true, closedAt: null, now: NOW })).toEqual(NOW);
    });

    it('THEN a card that was already closed keeps the stamp it had', () => {
      // Dragged up the Done column rather than finished a second time.
      expect(closingStampFor({ isFinishingList: true, closedAt: EARLIER, now: NOW })).toEqual(
        EARLIER,
      );
    });
  });

  describe('WHEN the list is any other', () => {
    it('THEN an open card stays open', () => {
      expect(closingStampFor({ isFinishingList: false, closedAt: null, now: NOW })).toBeNull();
    });

    it('THEN a card taken back out of the finishing list is opened again', () => {
      expect(closingStampFor({ isFinishingList: false, closedAt: EARLIER, now: NOW })).toBeNull();
    });
  });
});

describe('GIVEN the stamp a card had and the one it has now', () => {
  describe('WHEN it was open and now it is closed', () => {
    it('THEN it has just been finished', () => {
      expect(isNewlyFinished({ before: null, after: NOW })).toBe(true);
    });
  });

  describe('WHEN it was already closed, or is open', () => {
    it('THEN nothing was finished', () => {
      // Moved along Done, or to another board's last list, keeping its stamp.
      expect(isNewlyFinished({ before: EARLIER, after: EARLIER })).toBe(false);
      expect(isNewlyFinished({ before: EARLIER, after: null })).toBe(false);
      expect(isNewlyFinished({ before: null, after: null })).toBe(false);
    });
  });
});
