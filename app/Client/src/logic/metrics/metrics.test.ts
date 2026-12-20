import type { MetricSource, MetricSummary } from '@lpm/shared';
import { describe, expect, it } from 'vitest';

import {
  describeBoardUnit,
  describeCardDays,
  describeWindow,
  directionOf,
  figureColorOf,
  formatAxisValues,
  formatChange,
  formatClock,
  formatCompact,
  formatFigure,
  formatMoment,
  formatPercent,
  formatPercentAxis,
  hueOf,
  toneOfChange,
} from './format-figures.js';
import { isMetricOrder, sortBoardMeasures, sortMetrics } from './metric-order.js';

function metric(
  title: string,
  subscribers: number | undefined,
  monthGrowth: number | null,
): MetricSummary {
  return {
    id: `018f8888-0000-7000-8000-${title.length.toString().padStart(12, '0')}`,
    source: 'steamWorkshop',
    externalId: '1',
    title,
    pictureUrl: null,
    url: 'https://steamcommunity.com/sharedfiles/filedetails/?id=1',
    boardId: null,
    scope: null,
    cards: [],
    trackedAt: '2026-12-01T00:00:00.000Z',
    readAt: null,
    lastFailure: null,
    figures: subscribers === undefined ? {} : { subscribers },
    trend: [],
    weekChange: null,
    monthChange:
      monthGrowth === null
        ? null
        : { change: monthGrowth, since: '2026-11-20', isWholeWindow: true },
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

  describe('WHEN they are put in order of growth over the thirty days the tiles show', () => {
    it('THEN the one moving fastest comes first, and one too new to have moved comes last', () => {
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

    it('THEN on the board, closing is good and getting stuck is not', () => {
      expect(toneOfChange(3, 'closedThisWeek')).toBe('good');
      expect(toneOfChange(2, 'blockedCards')).toBe('bad');
      expect(toneOfChange(-2, 'overdueCards')).toBe('good');
      expect(toneOfChange(4, 'daysInProgress')).toBe('bad');
    });

    it('THEN more open work is neither, so taking work on is never drawn in red', () => {
      expect(toneOfChange(5, 'openCards')).toBe('flat');
      expect(toneOfChange(-5, 'cardsInProgress')).toBe('flat');
    });

    it('THEN a small figure is written compactly, and the headline is not', () => {
      expect(formatCompact(15_281)).toBe('15.3K');
      expect(formatCompact(310)).toBe('310');
      expect(formatCompact(undefined)).toBe('—');
    });
  });

  describe('WHEN its colour is asked for', () => {
    it('THEN favourites are a yellow star, visitors green, and lifetime a colour of its own', () => {
      expect(hueOf('favourites')).toBe('yellow');
      expect(hueOf('visitors')).toBe('green');
      expect(hueOf('lifetimeSubscribers')).toBe('violet');
      expect(hueOf('subscribers')).toBe('orange');
    });

    it('THEN on the board, blocked is red and closed is green', () => {
      expect(hueOf('blockedCards')).toBe('red');
      expect(hueOf('closedCards')).toBe('green');
    });

    it('THEN it is the token for its hue, so light and dark each draw their own step', () => {
      expect(figureColorOf('favourites')).toBe('var(--color-figure-yellow)');
    });

    it('THEN no two figures on one panel share a colour, but the two stars do', () => {
      const steam = [
        'subscribers',
        'visitors',
        'lifetimeSubscribers',
        'favourites',
        'likes',
        'dislikes',
        'comments',
        'awards',
      ] as const;
      const board = [
        'openCards',
        'closedCards',
        'cardsInProgress',
        'daysInProgress',
        'closedThisWeek',
        'blockedCards',
        'overdueCards',
      ] as const;

      expect(new Set(steam.map(hueOf)).size).toBe(steam.length);
      expect(new Set(board.map(hueOf)).size).toBe(board.length);
      expect(hueOf('lifetimeFavourites')).toBe(hueOf('favourites'));
    });
  });

  describe('WHEN what its change is over is asked for, on hover', () => {
    it('THEN a whole window says how long, and a short one says since which day', () => {
      expect(
        describeWindow({ change: 1, since: '2026-12-13', isWholeWindow: true }, '7 days'),
      ).toBe('Over 7 days');
      expect(
        describeWindow({ change: 1, since: '2026-12-17', isWholeWindow: false }, '7 days'),
      ).toBe('Since 17 Dec');
    });

    it('THEN a short range of hours says since what time, and the weekday only when not today', () => {
      const now = new Date(2026, 11, 20, 12, 0);
      const thisMorning = new Date(2026, 11, 20, 10, 30).toISOString();
      const yesterday = new Date(2026, 11, 19, 15, 5).toISOString();

      expect(
        describeWindow({ change: 1, since: thisMorning, isWholeWindow: false }, 'a day', now),
      ).toBe('Since 10:30 am');
      expect(
        describeWindow({ change: 1, since: yesterday, isWholeWindow: false }, 'a day', now),
      ).toBe('Since Sat 3:05 pm');
    });
  });

  describe('WHEN it is placed on a chart', () => {
    it('THEN an axis of hours reads clock times, and the pointer the day and the time', () => {
      expect(formatClock(new Date(2026, 11, 20, 10, 30))).toBe('10:30 am');
      expect(formatMoment(new Date(2026, 11, 20, 15, 5))).toBe('Sun, 20 Dec, 3:05 pm');
    });

    it('THEN its axis is short where that still tells every value apart, and whole where not', () => {
      expect(formatAxisValues([0, 15_000, 30_000])).toEqual(['0', '15K', '30K']);
      expect(formatAxisValues([35_202, 35_210])).toEqual(['35,202', '35,210']);
    });

    it('THEN a move in percent always carries its sign, and nought on the axis does not', () => {
      expect(formatPercent(2.44)).toBe('+2.4%');
      expect(formatPercent(-0.5)).toBe('−0.5%');
      expect(formatPercent(0.01)).toBe('±0%');
      expect(formatPercentAxis([-1, 0, 1])).toEqual(['−1%', '0%', '+1%']);
    });
  });
});

function boardMeasure(source: MetricSource, scope: string, boardId: string | null): MetricSummary {
  return {
    ...metric(source, undefined, null),
    source,
    title: source,
    url: null,
    boardId,
    scope,
  };
}

describe('GIVEN the measures of a project board', () => {
  describe('WHEN they are laid out', () => {
    it('THEN they keep the order the measures are listed in, every board before one board', () => {
      const laidOut = sortBoardMeasures([
        boardMeasure('boardOverdue', 'All boards', null),
        boardMeasure('boardOpenClosed', 'QOL sprint', '018f8888-0000-7000-8000-000000000002'),
        boardMeasure('boardOpenClosed', 'Main board', '018f8888-0000-7000-8000-000000000001'),
        boardMeasure('boardOpenClosed', 'All boards', null),
      ]);

      expect(laidOut.map((each) => `${each.source} ${each.scope ?? ''}`)).toEqual([
        'boardOpenClosed All boards',
        'boardOpenClosed Main board',
        'boardOpenClosed QOL sprint',
        'boardOverdue All boards',
      ]);
    });
  });

  describe('WHEN a number is written out', () => {
    it('THEN the word after it says what is counted', () => {
      expect(describeBoardUnit('boardOpenClosed', 12)).toBe('open');
      expect(describeBoardUnit('boardLongestInProgress', 9)).toBe('days');
      expect(describeBoardUnit('boardLongestInProgress', 1)).toBe('day');
      expect(describeBoardUnit('boardBlocked', 1)).toBe('card');
      expect(describeBoardUnit('boardOverdue', 3)).toBe('cards');
    });
  });

  describe('WHEN a card behind the number says its days', () => {
    it('THEN they read as the measure counts them', () => {
      expect(describeCardDays('boardLongestInProgress', 9)).toBe('9d');
      expect(describeCardDays('boardInProgress', 0)).toBe('today');
      expect(describeCardDays('boardOverdue', 3)).toBe('3d late');
      expect(describeCardDays('boardClosedThisWeek', 2)).toBe('2d ago');
      expect(describeCardDays('boardBlocked', null)).toBeNull();
    });
  });
});
