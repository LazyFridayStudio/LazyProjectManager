import { describe, expect, it } from 'vitest';

import { closingSwitchesFor } from './closing-switches.js';

const OPEN = { closesCards: false, finishesCards: false };
const WONT_DO = { closesCards: true, finishesCards: false };
const DONE = { closesCards: true, finishesCards: true };

describe('GIVEN a list that leaves cards open', () => {
  describe('WHEN it is told to close cards', () => {
    it('THEN it closes them, and they are not done', () => {
      expect(closingSwitchesFor({ closesCards: true }, OPEN)).toEqual(WONT_DO);
    });
  });

  describe('WHEN it is told its cards are done', () => {
    it('THEN it closes them as well, because done is a kind of closed', () => {
      expect(closingSwitchesFor({ finishesCards: true }, OPEN)).toEqual(DONE);
    });
  });

  describe('WHEN nothing is said about either switch', () => {
    it('THEN both stay as they were', () => {
      expect(closingSwitchesFor({}, OPEN)).toEqual(OPEN);
    });
  });
});

describe('GIVEN a Done list', () => {
  describe('WHEN closing is switched off', () => {
    it('THEN done goes off with it', () => {
      expect(closingSwitchesFor({ closesCards: false }, DONE)).toEqual(OPEN);
    });
  });

  describe('WHEN only done is switched off', () => {
    it('THEN it still closes cards, the way Won’t do does', () => {
      expect(closingSwitchesFor({ finishesCards: false }, DONE)).toEqual(WONT_DO);
    });
  });

  describe('WHEN closing is switched off and done on, both at once', () => {
    it('THEN closing off wins, rather than a list that is done with open cards', () => {
      expect(closingSwitchesFor({ closesCards: false, finishesCards: true }, DONE)).toEqual(OPEN);
    });
  });
});

describe('GIVEN a Won’t do list', () => {
  describe('WHEN it is saved again with closing on and nothing said about done', () => {
    it('THEN its cards are still not done', () => {
      expect(closingSwitchesFor({ closesCards: true }, WONT_DO)).toEqual(WONT_DO);
    });
  });
});
