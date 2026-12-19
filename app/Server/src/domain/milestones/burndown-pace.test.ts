import { describe, expect, it } from 'vitest';

import { idealPointsOn } from './burndown-pace.js';

describe('GIVEN a fortnight that started with 28 points', () => {
  const pace = { startsOn: '2026-08-24', shipsOn: '2026-09-07', startingPoints: 28 };

  describe('WHEN the pace is read on the first day', () => {
    it('THEN it is everything the milestone started with', () => {
      expect(idealPointsOn(pace, '2026-08-24')).toBe(28);
    });
  });

  describe('WHEN the pace is read halfway', () => {
    it('THEN half of it is left', () => {
      expect(idealPointsOn(pace, '2026-08-31')).toBe(14);
    });
  });

  describe('WHEN the pace is read on the ship date', () => {
    it('THEN nothing is left', () => {
      expect(idealPointsOn(pace, '2026-09-07')).toBe(0);
    });
  });

  describe('WHEN the pace is read after the ship date', () => {
    it('THEN it stays at nothing rather than going below it', () => {
      expect(idealPointsOn(pace, '2026-09-20')).toBe(0);
    });
  });

  describe('WHEN a day falls between whole points', () => {
    it('THEN it is rounded to a tenth', () => {
      expect(idealPointsOn({ ...pace, startingPoints: 10 }, '2026-08-27')).toBe(7.9);
    });
  });
});

describe('GIVEN a milestone that starts and ships on the same day', () => {
  describe('WHEN the pace is read on that day', () => {
    it('THEN nothing is left rather than dividing by a span of nothing', () => {
      expect(
        idealPointsOn(
          { startsOn: '2026-08-24', shipsOn: '2026-08-24', startingPoints: 5 },
          '2026-08-24',
        ),
      ).toBe(0);
    });
  });
});
