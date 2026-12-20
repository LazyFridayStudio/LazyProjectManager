import { describe, expect, it } from 'vitest';

import { isRangeOffered, METRIC_RANGE_IDS, rangeShown } from './metric-ranges.js';
import { tileLineOf } from './metric-history.js';

describe('GIVEN the ranges a block can be looked at over', () => {
  describe('WHEN a project is read every half hour', () => {
    it('THEN every range is offered, and each is shown as asked', () => {
      expect(METRIC_RANGE_IDS.every((range) => isRangeOffered(range, 30))).toBe(true);
      expect(rangeShown('30m', 30)).toBe('30m');
    });
  });

  describe('WHEN a project is read less often than a range is long', () => {
    it('THEN the range is not offered, and a card asking for it shows the shortest one that is', () => {
      expect(isRangeOffered('30m', 60)).toBe(false);
      expect(rangeShown('30m', 60)).toBe('1h');
      expect(rangeShown('1h', 720)).toBe('12h');
      expect(rangeShown('30m', 1440)).toBe('1d');
      expect(rangeShown('30d', 1440)).toBe('30d');
    });
  });
});

describe('GIVEN a figure read every half hour and every day', () => {
  const samples = ['10:00', '10:30', '11:00', '11:30'].map((time, index) => ({
    at: `2026-12-20T${time}:00.000Z`,
    figures: { subscribers: 100 + index * 5 },
  }));
  const readings = ['2026-11-01', '2026-12-13', '2026-12-19', '2026-12-20'].map((day, index) => ({
    day,
    figures: { subscribers: 50 + index * 10 },
  }));
  const request = { readings, samples, figure: 'subscribers' as const, today: '2026-12-20' };

  describe('WHEN a tile shows the last hour', () => {
    it('THEN its line runs from the reading the hour opens on, and the change is across it', () => {
      const tile = tileLineOf({ ...request, span: { kind: 'minutes', minutes: 60 } });

      expect(tile.line.map((point) => point.value)).toEqual([105, 110, 115]);
      expect(tile.line[0]?.at).toBe('2026-12-20T10:30:00.000Z');
      expect(tile.change).toMatchObject({ change: 10, isWholeWindow: true });
    });
  });

  describe('WHEN a tile shows the last 7 days, or all of it', () => {
    it('THEN its line is a point a day inside the window, and the change is from where it opens', () => {
      const week = tileLineOf({ ...request, span: { kind: 'days', days: 7 } });
      const all = tileLineOf({ ...request, span: { kind: 'days', days: null } });

      expect(week.line).toEqual([
        { at: '2026-12-13', value: 60 },
        { at: '2026-12-19', value: 70 },
        { at: '2026-12-20', value: 80 },
      ]);
      expect(week.change).toMatchObject({ change: 20, since: '2026-12-13' });
      expect(all.line).toHaveLength(4);
      expect(all.change).toMatchObject({ change: 30, since: '2026-11-01' });
    });
  });
});
