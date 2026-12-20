import { describe, expect, it } from 'vitest';

import {
  changeAcross,
  changeOver,
  lastMinutesOf,
  readingDayOf,
  sampleSeriesOf,
  seriesOf,
  shiftDay,
  tileLineOf,
  type MetricReading,
  type MetricSample,
} from './metric-history.js';

/** A reading a day of subscribers, from `first`, one value per day. */
function daily(first: string, values: readonly number[]): MetricReading[] {
  return values.map((value, index) => ({
    day: shiftDay(first, index),
    figures: { subscribers: value },
  }));
}

describe('GIVEN a day readings are kept under', () => {
  describe('WHEN it is moved by a number of days', () => {
    it('THEN it crosses months and years in UTC', () => {
      expect(shiftDay('2026-12-30', 3)).toBe('2027-01-02');
      expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28');
    });
  });

  describe('WHEN a moment late in the evening west of Greenwich is read', () => {
    it('THEN its day is the UTC one', () => {
      expect(readingDayOf(new Date('2026-12-19T23:30:00-08:00'))).toBe('2026-12-20');
    });
  });
});

describe('GIVEN an item read every day for more than a week', () => {
  // 2026-12-10 to 2026-12-20, eleven days.
  const readings = daily('2026-12-10', [100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200]);

  describe('WHEN its change over 7 days is asked for', () => {
    it('THEN it is measured from the day the window opens, and says the window is whole', () => {
      expect(changeOver({ readings, figure: 'subscribers', days: 7, today: '2026-12-20' })).toEqual(
        { change: 70, since: '2026-12-13', isWholeWindow: true },
      );
    });
  });

  describe('WHEN its change over 30 days is asked for', () => {
    it('THEN it is measured from the first reading, and says it is less than 30 days', () => {
      expect(
        changeOver({ readings, figure: 'subscribers', days: 30, today: '2026-12-20' }),
      ).toEqual({ change: 100, since: '2026-12-10', isWholeWindow: false });
    });
  });

  describe('WHEN it was not read on the day the window opens', () => {
    it('THEN it is measured from the first day inside the window that was', () => {
      const gappy = readings.filter((reading) => reading.day !== '2026-12-13');

      expect(
        changeOver({ readings: gappy, figure: 'subscribers', days: 7, today: '2026-12-20' }),
      ).toEqual({ change: 60, since: '2026-12-14', isWholeWindow: false });
    });
  });

  describe('WHEN it could not be read today', () => {
    it('THEN the change runs to the last day it was', () => {
      const untilYesterday = readings.slice(0, -1);

      expect(
        changeOver({
          readings: untilYesterday,
          figure: 'subscribers',
          days: 7,
          today: '2026-12-20',
        }),
      ).toEqual({ change: 60, since: '2026-12-13', isWholeWindow: true });
    });
  });

  describe('WHEN a figure it was never read for is asked about', () => {
    it('THEN there is no change, not a change of nothing', () => {
      expect(changeOver({ readings, figure: 'likes', days: 7, today: '2026-12-20' })).toBeNull();
    });
  });
});

describe('GIVEN an item tracked today', () => {
  const readings = daily('2026-12-20', [14_881]);

  describe('WHEN its change is asked for', () => {
    it('THEN there is nothing to measure against yet', () => {
      expect(
        changeOver({ readings, figure: 'subscribers', days: 7, today: '2026-12-20' }),
      ).toBeNull();
    });
  });
});

describe('GIVEN readings where a figure was only sometimes read', () => {
  const readings: MetricReading[] = [
    { day: '2026-12-18', figures: { subscribers: 1, likes: 3 } },
    { day: '2026-12-19', figures: { subscribers: 2 } },
    { day: '2026-12-20', figures: { subscribers: 3, likes: 5 } },
  ];

  describe('WHEN its line is drawn', () => {
    it('THEN the days it was not read are left out rather than drawn as zero', () => {
      expect(seriesOf(readings, 'likes')).toEqual([
        { day: '2026-12-18', value: 3 },
        { day: '2026-12-20', value: 5 },
      ]);
    });
  });
});

/** A reading every half hour of subscribers, from `first`, one value per reading. */
function halfHourly(first: string, values: readonly number[]): MetricSample[] {
  return values.map((value, index) => ({
    at: new Date(Date.parse(first) + index * 30 * 60_000).toISOString(),
    figures: { subscribers: value },
  }));
}

describe('GIVEN an item read every half hour', () => {
  // 10:00 to 12:00, five readings.
  const samples = halfHourly('2026-12-20T10:00:00.000Z', [100, 104, 109, 111, 120]);

  describe('WHEN the last hour of its line is drawn', () => {
    it('THEN it starts on the reading the hour opens on, so the line enters from the edge', () => {
      expect(lastMinutesOf(sampleSeriesOf(samples, 'subscribers'), 60)).toEqual([
        { at: '2026-12-20T11:00:00.000Z', value: 109 },
        { at: '2026-12-20T11:30:00.000Z', value: 111 },
        { at: '2026-12-20T12:00:00.000Z', value: 120 },
      ]);
    });
  });

  describe('WHEN its change over the last 30 minutes is asked for', () => {
    it('THEN it runs from the reading half an hour before the latest, and the window is whole', () => {
      expect(changeAcross({ samples, figure: 'subscribers', minutes: 30 })).toEqual({
        change: 9,
        since: '2026-12-20T11:30:00.000Z',
        isWholeWindow: true,
      });
    });
  });

  describe('WHEN its change over the last day is asked for, with two hours read', () => {
    it('THEN it runs from the first reading, and says the window is not whole', () => {
      expect(changeAcross({ samples, figure: 'subscribers', minutes: 1440 })).toEqual({
        change: 20,
        since: '2026-12-20T10:00:00.000Z',
        isWholeWindow: false,
      });
    });
  });

  describe('WHEN a figure it was never read for is asked about', () => {
    it('THEN there is no change and no line', () => {
      expect(changeAcross({ samples, figure: 'likes', minutes: 60 })).toBeNull();
      expect(lastMinutesOf(sampleSeriesOf(samples, 'likes'), 60)).toEqual([]);
    });
  });
});

describe('GIVEN an item read once so far', () => {
  const samples = halfHourly('2026-12-20T10:00:00.000Z', [100]);

  describe('WHEN its change over the last hour is asked for', () => {
    it('THEN there is nothing to measure against yet', () => {
      expect(changeAcross({ samples, figure: 'subscribers', minutes: 60 })).toBeNull();
    });
  });
});

describe('GIVEN a tile drawn over the range it shows', () => {
  const today = '2026-12-20';
  const readings = daily(
    '2026-12-01',
    Array.from({ length: 20 }, (_, index) => 100 + index),
  );
  const samples: MetricSample[] = [
    { at: '2026-12-20T10:00:00.000Z', figures: { subscribers: 117 } },
    { at: '2026-12-20T10:30:00.000Z', figures: { subscribers: 118 } },
    { at: '2026-12-20T11:00:00.000Z', figures: { subscribers: 119 } },
  ];
  const lineOver = (span: Parameters<typeof tileLineOf>[0]['span']) =>
    tileLineOf({ span, readings, samples, figure: 'subscribers', today });

  describe('WHEN the range is days', () => {
    it('THEN its line is a reading a day from the day the range opens, and its change over them', () => {
      const { line, change } = lineOver({ kind: 'days', days: 7 });

      expect(line.map((point) => point.at)).toEqual([
        '2026-12-13',
        '2026-12-14',
        '2026-12-15',
        '2026-12-16',
        '2026-12-17',
        '2026-12-18',
        '2026-12-19',
        '2026-12-20',
      ]);
      expect(change).toEqual({ change: 7, since: '2026-12-13', isWholeWindow: true });
    });

    it('THEN all of it is every day there is, from the first', () => {
      const { line, change } = lineOver({ kind: 'days', days: null });

      expect(line).toHaveLength(20);
      expect(change?.change).toBe(19);
    });
  });

  describe('WHEN the range is minutes', () => {
    it('THEN its line is every reading from the one the range opens on, each a moment', () => {
      const { line, change } = lineOver({ kind: 'minutes', minutes: 30 });

      expect(line).toEqual([
        { at: '2026-12-20T10:30:00.000Z', value: 118 },
        { at: '2026-12-20T11:00:00.000Z', value: 119 },
      ]);
      expect(change).toEqual({ change: 1, since: '2026-12-20T10:30:00.000Z', isWholeWindow: true });
    });
  });
});
