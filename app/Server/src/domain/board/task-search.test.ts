import { describe, expect, it } from 'vitest';

import { escapeLikePattern, readTaskSearchPatterns } from './task-search.js';

describe('GIVEN somebody searching the Tasks screens', () => {
  describe('WHEN nothing, or only spaces, has been typed', () => {
    it('THEN there is nothing to search for, so every card is shown', () => {
      expect(readTaskSearchPatterns(undefined)).toBeNull();
      expect(readTaskSearchPatterns('')).toBeNull();
      expect(readTaskSearchPatterns('   ')).toBeNull();
    });
  });

  describe('WHEN words are typed', () => {
    it('THEN they are looked for anywhere in a title or description, without the spaces around them', () => {
      expect(readTaskSearchPatterns('  crane winch ')?.anywhere).toBe('%crane winch%');
    });
  });

  describe('WHEN a key, or the end of one, is typed', () => {
    it('THEN the whole key is that key and nothing longer', () => {
      expect(readTaskSearchPatterns('SLTM-ART-31')?.wholeKey).toBe('SLTM-ART-31');
    });

    it('THEN a number is the end of a key from a dash, so 31 is not 131', () => {
      expect(readTaskSearchPatterns('31')?.keyEnd).toBe('%-31');
      expect(readTaskSearchPatterns('ART-31')?.keyEnd).toBe('%-ART-31');
    });
  });

  describe('WHEN the text holds what a pattern would read as a wildcard', () => {
    it('THEN it is searched for as written', () => {
      expect(escapeLikePattern('shadow_key')).toBe('shadow\\_key');
      expect(escapeLikePattern('100%')).toBe('100\\%');
      expect(escapeLikePattern('C:\\art')).toBe('C:\\\\art');
      expect(readTaskSearchPatterns('50%')?.anywhere).toBe('%50\\%%');
    });
  });
});
