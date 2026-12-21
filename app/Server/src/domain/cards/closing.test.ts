import { describe, expect, it } from 'vitest';

import { closingStampFor, endOfCard, isNewlyFinished } from './closing.js';

const NOW = new Date('2026-09-08T10:00:00.000Z');
const EARLIER = new Date('2026-09-01T09:00:00.000Z');

describe('GIVEN a card that has landed in a list', () => {
  describe('WHEN the list closes cards as done', () => {
    it('THEN an open card is stamped with the moment it arrived', () => {
      expect(closingStampFor({ closesAs: 'done', was: null, closedAt: null, now: NOW })).toEqual(
        NOW,
      );
    });

    it('THEN a card that was already done keeps the stamp it had', () => {
      // Dragged up the Done column rather than finished a second time.
      expect(
        closingStampFor({ closesAs: 'done', was: 'done', closedAt: EARLIER, now: NOW }),
      ).toEqual(EARLIER);
    });

    it('THEN a card brought out of Won’t do is stamped afresh, because it was done now', () => {
      expect(
        closingStampFor({ closesAs: 'done', was: 'wontDo', closedAt: EARLIER, now: NOW }),
      ).toEqual(NOW);
    });
  });

  describe('WHEN the list closes cards as won’t do', () => {
    it('THEN an open card is stamped with the moment it arrived', () => {
      expect(closingStampFor({ closesAs: 'wontDo', was: null, closedAt: null, now: NOW })).toEqual(
        NOW,
      );
    });

    it('THEN a card moved along another Won’t do column keeps the stamp it had', () => {
      expect(
        closingStampFor({ closesAs: 'wontDo', was: 'wontDo', closedAt: EARLIER, now: NOW }),
      ).toEqual(EARLIER);
    });
  });

  describe('WHEN the list leaves cards open', () => {
    it('THEN an open card stays open', () => {
      expect(closingStampFor({ closesAs: null, was: null, closedAt: null, now: NOW })).toBeNull();
    });

    it('THEN a card taken back out of a closing list is opened again', () => {
      expect(
        closingStampFor({ closesAs: null, was: 'done', closedAt: EARLIER, now: NOW }),
      ).toBeNull();
      expect(
        closingStampFor({ closesAs: null, was: 'wontDo', closedAt: EARLIER, now: NOW }),
      ).toBeNull();
    });
  });
});

describe('GIVEN a card’s stamp and the list it sits on', () => {
  describe('WHEN it has no stamp', () => {
    it('THEN it is open, whatever the list says', () => {
      expect(endOfCard({ closedAt: null, closesAs: 'done' })).toBeNull();
      expect(endOfCard({ closedAt: null, closesAs: null })).toBeNull();
    });
  });

  describe('WHEN it is stamped on a list that closes cards', () => {
    it('THEN it stands as that list closes them', () => {
      expect(endOfCard({ closedAt: EARLIER, closesAs: 'done' })).toBe('done');
      expect(endOfCard({ closedAt: EARLIER, closesAs: 'wontDo' })).toBe('wontDo');
    });
  });

  describe('WHEN it is stamped on a list that leaves cards open', () => {
    it('THEN it reads as done, the only way a card was closed before lists could say', () => {
      expect(endOfCard({ closedAt: EARLIER, closesAs: null })).toBe('done');
    });
  });
});

describe('GIVEN how a card stood before a landing and how it stands after', () => {
  describe('WHEN it was not done and now it is', () => {
    it('THEN it has just been finished', () => {
      expect(isNewlyFinished({ before: null, after: 'done' })).toBe(true);
      expect(isNewlyFinished({ before: 'wontDo', after: 'done' })).toBe(true);
    });
  });

  describe('WHEN it was closed as won’t do', () => {
    it('THEN nothing was finished, because nothing was released', () => {
      expect(isNewlyFinished({ before: null, after: 'wontDo' })).toBe(false);
      expect(isNewlyFinished({ before: 'done', after: 'wontDo' })).toBe(false);
    });
  });

  describe('WHEN it was already done, or is open', () => {
    it('THEN nothing was finished', () => {
      // Moved along Done, or to another board's Done, keeping its stamp.
      expect(isNewlyFinished({ before: 'done', after: 'done' })).toBe(false);
      expect(isNewlyFinished({ before: 'done', after: null })).toBe(false);
      expect(isNewlyFinished({ before: null, after: null })).toBe(false);
    });
  });
});
