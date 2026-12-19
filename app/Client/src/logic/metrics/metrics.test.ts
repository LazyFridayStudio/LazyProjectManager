import type { MetricSummary } from '@lpm/shared';
import { describe, expect, it } from 'vitest';

import {
  describeWindow,
  directionOf,
  familyOf,
  formatChange,
  formatCompact,
  formatFigure,
  toneOfChange,
} from './format-figures.js';
import { isMetricOrder, sortMetrics } from './metric-order.js';

function metric(
  title: string,
  subscribers: number | undefined,
  weekGrowth: number | null,
): MetricSummary {
  return {
    id: `018f8888-0000-7000-8000-${title.length.toString().padStart(12, '0')}`,
    source: 'steamWorkshop',
    externalId: '1',
    title,
    pictureUrl: null,
    url: 'https://steamcommunity.com/sharedfiles/filedetails/?id=1',
    trackedAt: '2026-12-01T00:00:00.000Z',
    readAt: null,
    lastFailure: null,
    figures: subscribers === undefined ? {} : { subscribers },
    trend: [],
    weekChange:
      weekGrowth === null ? null : { change: weekGrowth, since: '2026-12-13', isWholeWindow: true },
    monthChange: null,
  };
}

const MAIN_BAR = metric('UI Rethemed - Main Bar', 28_953, 120);
const ERA_LOOKS = metric('UI Rethemed - Era Looks', 14_881, 2_416);
const CORE = metric('UI Rethemed - Core', 40_102, 3);
const JUST_TRACKED = metric('UI Rethemed - Gizmos', undefined, null);

const titles = (metrics: readonly MetricSummary[]): string[] =>
  metrics.map((each) => each.title.replace('UI Rethemed - ', ''));

describe('GIVEN the items a project tracks', () => {
  const tracked = [MAIN_BAR, JUST_TRACKED, ERA_LOOKS, CORE];

  describe('WHEN they are put in order of subscribers', () => {
    it('THEN the biggest come first, and one with no number yet comes last', () => {
      expect(titles(sortMetrics(tracked, 'headline'))).toEqual([
        'Core',
        'Main Bar',
        'Era Looks',
        'Gizmos',
      ]);
    });
  });

  describe('WHEN they are put in order of growth this week', () => {
    it('THEN the one moving fastest comes first, and one too new for a week comes last', () => {
      expect(titles(sortMetrics(tracked, 'growth'))).toEqual([
        'Era Looks',
        'Main Bar',
        'Core',
        'Gizmos',
      ]);
    });
  });

  describe('WHEN they are put in order of name', () => {
    it('THEN they read alphabetically', () => {
      expect(titles(sortMetrics(tracked, 'name'))).toEqual([
        'Core',
        'Era Looks',
        'Gizmos',
        'Main Bar',
      ]);
    });
  });

  describe('WHEN two are level', () => {
    it('THEN their names decide, so the order does not shuffle between refreshes', () => {
      const level = [metric('B', 10, 0), metric('A', 10, 0)];

      expect(titles(sortMetrics(level, 'headline'))).toEqual(['A', 'B']);
      expect(titles(sortMetrics(level, 'growth'))).toEqual(['A', 'B']);
    });
  });

  describe('WHEN an order is read back from somewhere it was kept', () => {
    it('THEN only the real ones are taken', () => {
      expect(isMetricOrder('growth')).toBe(true);
      expect(isMetricOrder('loudest')).toBe(false);
    });
  });
});

describe('GIVEN a figure and how it moved', () => {
  describe('WHEN it is written out', () => {
    it('THEN a count is grouped, and one never read is a dash rather than nought', () => {
      expect(formatFigure(14_881)).toBe('14,881');
      expect(formatFigure(undefined)).toBe('—');
    });

    it('THEN a change always carries its sign', () => {
      expect(formatChange(2_416)).toBe('+2,416');
      expect(formatChange(-12)).toBe('−12');
      expect(formatChange(0)).toBe('±0');
    });

    it('THEN its arrow follows its direction', () => {
      expect(directionOf(5)).toBe('up');
      expect(directionOf(-5)).toBe('down');
      expect(directionOf(0)).toBe('flat');
    });

    it('THEN its colour says whether it is good news, which more dislikes is not', () => {
      expect(toneOfChange(5, 'subscribers')).toBe('good');
      expect(toneOfChange(-5, 'subscribers')).toBe('bad');
      expect(toneOfChange(5, 'dislikes')).toBe('bad');
      expect(toneOfChange(-5, 'dislikes')).toBe('good');
      expect(toneOfChange(0, 'likes')).toBe('flat');
    });

    it('THEN a small figure is written compactly, and the headline is not', () => {
      expect(formatCompact(15_281)).toBe('15.3K');
      expect(formatCompact(310)).toBe('310');
      expect(formatCompact(undefined)).toBe('—');
    });
  });

  describe('WHEN its family is asked for', () => {
    it('THEN who has it and what they think of it are told apart', () => {
      expect(familyOf('subscribers')).toBe('audience');
      expect(familyOf('visitors')).toBe('audience');
      expect(familyOf('favourites')).toBe('reception');
      expect(familyOf('dislikes')).toBe('reception');
    });
  });

  describe('WHEN its window is described', () => {
    it('THEN a whole week says seven days, and a short one says since when', () => {
      expect(describeWindow({ change: 1, since: '2026-12-13', isWholeWindow: true }, 7)).toBe(
        '7 days',
      );
      expect(describeWindow({ change: 1, since: '2026-12-17', isWholeWindow: false }, 7)).toBe(
        'since 17 Dec 2026',
      );
    });
  });
});
