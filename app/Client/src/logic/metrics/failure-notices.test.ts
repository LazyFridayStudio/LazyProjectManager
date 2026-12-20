import type { MetricSummary } from '@lpm/shared';
import { describe, expect, it } from 'vitest';

import { failuresToSay } from './failure-notices.js';

const DOWN = 'Steam could not be reached. It is asked again within the hour.';
const GONE = 'Steam no longer shows this item.';

function block(
  id: string,
  title: string,
  lastFailure: MetricSummary['lastFailure'] = null,
): MetricSummary {
  return {
    id,
    source: 'steamWorkshop',
    externalId: id,
    title,
    pictureUrl: null,
    url: null,
    boardId: null,
    scope: null,
    cards: [],
    trackedAt: '2099-01-01T00:00:00.000Z',
    readAt: '2099-01-02T00:00:00.000Z',
    lastFailure,
    figures: {},
    trend: [],
    weekChange: null,
    monthChange: null,
    width: 1,
    height: 4,
    column: null,
    row: null,
  };
}

const atHour = (hour: number) => ({ at: `2099-01-02T${String(hour).padStart(2, '0')}:00:00.000Z` });

describe('GIVEN a Metrics tab with blocks whose last reading failed', () => {
  describe('WHEN it is first shown', () => {
    it('THEN each failure is said once, named when it is one block’s and counted when it is several', () => {
      const tab = [
        block('core', 'Core', { ...atHour(1), reason: DOWN }),
        block('bar', 'Main Bar', { ...atHour(1), reason: DOWN }),
        block('old', 'Old Mod', { ...atHour(1), reason: GONE }),
        block('fine', 'Fine Mod'),
      ];

      expect(failuresToSay(tab, new Set())).toEqual([`2 blocks: ${DOWN}`, `Old Mod: ${GONE}`]);
    });
  });

  describe('WHEN it is asked again, or opened again, and a block fails anew later', () => {
    it('THEN only the new failure is said', () => {
      const said = new Set<string>();

      failuresToSay([block('core', 'Core', { ...atHour(1), reason: DOWN })], said);

      expect(failuresToSay([block('core', 'Core', { ...atHour(1), reason: DOWN })], said)).toEqual(
        [],
      );
      expect(failuresToSay([block('core', 'Core', { ...atHour(2), reason: DOWN })], said)).toEqual([
        `Core: ${DOWN}`,
      ]);
    });
  });
});
