import { describe, expect, it } from 'vitest';

import { addUpFigures, addUpReadings, addUpSamples } from './metric-blocks.js';
import type { MetricReading } from './metric-history.js';

describe('GIVEN the figures of several Workshop items', () => {
  describe('WHEN they are added up', () => {
    it('THEN each figure is their total, and one none of them has stays absent', () => {
      expect(
        addUpFigures([
          { subscribers: 100, favourites: 4 },
          { subscribers: 50, favourites: 1, likes: 9 },
        ]),
      ).toEqual({ subscribers: 150, favourites: 5, likes: 9 });
      expect(addUpFigures([{ subscribers: 1 }]).comments).toBeUndefined();
    });
  });
});

describe('GIVEN two items read on different days', () => {
  const core: MetricReading[] = [
    { day: '2026-12-17', figures: { subscribers: 1_000 } },
    { day: '2026-12-18', figures: { subscribers: 1_010 } },
    { day: '2026-12-20', figures: { subscribers: 1_030 } },
  ];
  const trackedLater: MetricReading[] = [
    { day: '2026-12-19', figures: { subscribers: 500 } },
    { day: '2026-12-20', figures: { subscribers: 505 } },
  ];

  describe('WHEN their days are added up', () => {
    const total = addUpReadings([core, trackedLater]);

    it('THEN there is a total for every day either was read', () => {
      expect(total.map((reading) => reading.day)).toEqual([
        '2026-12-17',
        '2026-12-18',
        '2026-12-19',
        '2026-12-20',
      ]);
    });

    it('THEN a day an item was not read counts it as it last was', () => {
      expect(total[2]?.figures.subscribers).toBe(1_010 + 500);
    });

    it('THEN before an item was tracked it counts as its first reading, so adding it is no leap', () => {
      expect(total.map((reading) => reading.figures.subscribers)).toEqual([
        1_500, 1_510, 1_510, 1_535,
      ]);
    });

    it('THEN the last day is the two items as they are now', () => {
      expect(total.at(-1)?.figures).toEqual({ subscribers: 1_535 });
    });
  });

  describe('WHEN one figure started later than its item, as likes do with a key', () => {
    it('THEN that figure is counted from its own first reading', () => {
      const keyed = addUpReadings([
        [
          { day: '2026-12-18', figures: { subscribers: 10 } },
          { day: '2026-12-19', figures: { subscribers: 11, likes: 3 } },
        ],
      ]);

      expect(keyed.map((reading) => reading.figures)).toEqual([
        { subscribers: 10, likes: 3 },
        { subscribers: 11, likes: 3 },
      ]);
    });
  });
});

describe('GIVEN items read every half hour', () => {
  describe('WHEN their samples are added up', () => {
    it('THEN each moment is the total of every item as it stood then', () => {
      expect(
        addUpSamples([
          [
            { at: '2026-12-20T10:00:00.000Z', figures: { subscribers: 10 } },
            { at: '2026-12-20T10:30:00.000Z', figures: { subscribers: 12 } },
          ],
          [
            { at: '2026-12-20T10:00:00.000Z', figures: { subscribers: 1 } },
            { at: '2026-12-20T10:30:00.000Z', figures: { subscribers: 1 } },
          ],
        ]),
      ).toEqual([
        { at: '2026-12-20T10:00:00.000Z', figures: { subscribers: 11 } },
        { at: '2026-12-20T10:30:00.000Z', figures: { subscribers: 13 } },
      ]);
    });
  });

  describe('WHEN there are none', () => {
    it('THEN there is nothing to draw', () => {
      expect(addUpSamples([])).toEqual([]);
      expect(addUpSamples([[], []])).toEqual([]);
    });
  });
});
