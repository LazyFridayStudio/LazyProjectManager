import type { MetricRangeId, MetricReading, MetricSample } from '@lpm/shared';
import { describe, expect, it } from 'vitest';

import {
  cardRangeOf,
  changeIn,
  combine,
  linePoints,
  offeredRange,
  pointsIn,
  rangesFor,
  type FigureHistory,
  type MetricRange,
} from './metric-ranges.js';

const TODAY = '2026-12-20';
const LATEST = Date.parse('2026-12-20T12:00:00.000Z');
const HALF_HOUR = 30 * 60 * 1000;

/** A reading a day for the last `days` days, subscribers climbing by ten a day. */
function daily(days: number): MetricReading[] {
  return Array.from({ length: days }, (_, index) => {
    const moment = new Date(Date.parse(`${TODAY}T00:00:00.000Z`) - (days - 1 - index) * 86_400_000);

    return {
      day: moment.toISOString().slice(0, 10),
      figures: { subscribers: 1_000 + index * 10, favourites: 0 },
    };
  });
}

/** A reading every half hour up to LATEST, `count` of them, each one subscriber more. */
function halfHourly(count: number): MetricSample[] {
  return Array.from({ length: count }, (_, index) => ({
    at: new Date(LATEST - (count - 1 - index) * HALF_HOUR).toISOString(),
    figures: { subscribers: 1_100 + index, visitors: 50 + index * 2, favourites: 0 },
  }));
}

const HISTORY: FigureHistory = { readings: daily(40), samples: halfHourly(10), today: TODAY };

function range(id: MetricRangeId): MetricRange {
  return offeredRange(id, 30);
}

describe('GIVEN how often a project is read', () => {
  describe('WHEN the ranges to offer are worked out', () => {
    it('THEN every half hour offers them all, shortest first', () => {
      expect(rangesFor(30).map((each) => each.label)).toEqual([
        '30m',
        '1h',
        '12h',
        '1d',
        '7d',
        '30d',
        '90d',
        'All',
      ]);
    });

    it('THEN a range shorter than the interval is left off, since it would hold one reading', () => {
      expect(rangesFor(60).map((each) => each.id)).not.toContain('30m');
      expect(rangesFor(1_440).map((each) => each.id)).toEqual(['1d', '7d', '30d', '90d', 'all']);
    });
  });

  describe('WHEN a range is asked for that is not offered', () => {
    it('THEN it is the shortest one offered that reaches as far, as the server draws the cards', () => {
      expect(offeredRange('30m', 60).id).toBe('1h');
      expect(offeredRange('12h', 1_440).id).toBe('1d');
      expect(offeredRange('7d', 1_440).id).toBe('7d');
    });
  });
});

describe('GIVEN a card on a tab that shows a range', () => {
  const tab = { range: '7d', readEveryMinutes: 30 } as const;

  describe('WHEN the card has no range of its own', () => {
    it("THEN it shows the tab's", () => {
      expect(cardRangeOf(null, tab).id).toBe('7d');
    });
  });

  describe('WHEN the card has its own', () => {
    it("THEN its own beats the tab's, as far as the project's readings reach", () => {
      expect(cardRangeOf('30m', tab).id).toBe('30m');
      expect(cardRangeOf('30m', { ...tab, readEveryMinutes: 60 }).id).toBe('1h');
    });
  });

  describe('WHEN its line is placed on a chart', () => {
    it('THEN a day is its local midnight, and a moment is the moment it was read', () => {
      const days = linePoints([{ at: '2026-12-19', value: 4 }], range('7d'));
      const moments = linePoints([{ at: '2026-12-20T10:30:00.000Z', value: 5 }], range('1h'));

      expect(days[0]?.at.getHours()).toBe(0);
      expect(days[0]?.at.getDate()).toBe(19);
      expect(moments[0]?.at.toISOString()).toBe('2026-12-20T10:30:00.000Z');
    });
  });
});

describe('GIVEN a block read every half hour for forty days', () => {
  describe('WHEN a range of minutes is drawn', () => {
    it('THEN it is every reading from the one the range opens on', () => {
      const points = pointsIn(HISTORY, range('1h'), 'subscribers');

      expect(points.map((point) => point.value)).toEqual([1_107, 1_108, 1_109]);
      expect(points.at(-1)?.at.getTime()).toBe(LATEST);
    });

    it('THEN its change is across those readings, from a moment rather than a day', () => {
      expect(changeIn(HISTORY, range('30m'), 'subscribers')).toEqual({
        change: 1,
        since: new Date(LATEST - HALF_HOUR).toISOString(),
        isWholeWindow: true,
      });
    });
  });

  describe('WHEN a range of days is drawn', () => {
    it('THEN it is a reading a day from the day the range opens', () => {
      const points = pointsIn(HISTORY, range('7d'), 'subscribers');

      expect(points).toHaveLength(8);
      expect(points[0]?.value).toBe(1_320);
      expect(points.at(-1)?.value).toBe(1_390);
    });

    it('THEN all of it is every day there is, and its change is from the first', () => {
      expect(pointsIn(HISTORY, range('all'), 'subscribers')).toHaveLength(40);
      expect(changeIn(HISTORY, range('all'), 'subscribers')?.change).toBe(390);
    });
  });
});

describe('GIVEN several Workshop figures on one chart', () => {
  const combined = combine({
    history: HISTORY,
    range: range('1h'),
    figures: ['subscribers', 'visitors', 'favourites'],
    percent: true,
  });

  describe('WHEN they are drawn in percent', () => {
    it('THEN each starts at nought and moves by its own share', () => {
      expect(combined.rows.map((row) => row.drawn.subscribers)).toEqual([
        0,
        (1 / 1_107) * 100,
        (2 / 1_107) * 100,
      ]);
      expect(combined.rows[2]?.drawn.visitors).toBeCloseTo((4 / 64) * 100);
    });

    it('THEN the pointer still has what each read as', () => {
      expect(combined.rows[2]?.read).toEqual({ subscribers: 1_109, visitors: 68 });
    });

    it('THEN one at nought when the range opens is left out, as it has no percentage', () => {
      expect(combined.figures).toEqual(['subscribers', 'visitors']);
      expect(combined.leftOut).toEqual(['favourites']);
    });
  });

  describe('WHEN one figure was not read at every moment', () => {
    it('THEN only the moments every line has are kept, so none dips to the floor', () => {
      const gappy: FigureHistory = {
        ...HISTORY,
        samples: HISTORY.samples.map((sample, index) =>
          index === 8 ? { ...sample, figures: { subscribers: 1_108 } } : sample,
        ),
      };
      const rows = combine({
        history: gappy,
        range: range('1h'),
        figures: ['subscribers', 'visitors'],
        percent: true,
      }).rows;

      expect(rows.map((row) => row.read.subscribers)).toEqual([1_107, 1_109]);
    });
  });
});

describe('GIVEN counts of one board on one chart', () => {
  const board: FigureHistory = {
    readings: [
      { day: '2026-12-19', figures: { openCards: 0, closedCards: 4 } },
      { day: TODAY, figures: { openCards: 3, closedCards: 5 } },
    ],
    samples: [],
    today: TODAY,
  };

  describe('WHEN they are drawn as they are', () => {
    it('THEN each is its count, and one at nought is drawn like any other', () => {
      const combined = combine({
        history: board,
        range: range('7d'),
        figures: ['openCards', 'closedCards'],
        percent: false,
      });

      expect(combined.rows.map((row) => row.drawn)).toEqual([
        { openCards: 0, closedCards: 4 },
        { openCards: 3, closedCards: 5 },
      ]);
      expect(combined.leftOut).toEqual([]);
    });
  });
});
