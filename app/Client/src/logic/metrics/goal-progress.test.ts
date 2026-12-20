import type { LayoutBlock, MetricFigures, MetricSummary } from '@lpm/shared';
import { describe, expect, it } from 'vitest';

import { goalName, goalProgress } from './goal-progress.js';

const MAIN_BAR = '018f8888-0000-7000-8000-000000000001';

function itemReading(figures: MetricFigures): MetricSummary {
  return {
    id: MAIN_BAR,
    source: 'steamWorkshop',
    externalId: '3826865706',
    title: 'Main Bar',
    pictureUrl: null,
    url: null,
    boardId: null,
    scope: null,
    cards: [],
    trackedAt: '2099-01-01T00:00:00.000Z',
    readAt: '2099-01-02T00:00:00.000Z',
    lastFailure: null,
    figures,
    trend: [],
    weekChange: null,
    monthChange: null,
    width: 1,
    height: 4,
    column: null,
    row: null,
  };
}

function goalBlock(text: string): LayoutBlock {
  return {
    id: '018f8888-0000-7000-8000-0000000000a1',
    kind: 'goal',
    text,
    goal: { metricId: MAIN_BAR, figure: 'subscribers', target: 30_000 },
    width: 1,
    height: 2,
    column: null,
    row: null,
  };
}

describe('GIVEN a goal aimed up at a number', () => {
  const goal = { metricId: MAIN_BAR, figure: 'subscribers', target: 30_000 } as const;

  describe('WHEN its figure is on the way there', () => {
    it('THEN the bar is filled as far as the figure has come, and it is not met', () => {
      expect(goalProgress(goal, itemReading({ subscribers: 7_500 }))).toEqual({
        value: 7_500,
        share: 0.25,
        isMet: false,
        isACeiling: false,
      });
    });
  });

  describe('WHEN its figure has passed the target', () => {
    it('THEN the bar is full, and no fuller, and it is met', () => {
      expect(goalProgress(goal, itemReading({ subscribers: 45_000 }))).toMatchObject({
        share: 1,
        isMet: true,
      });
    });
  });

  describe('WHEN its block has no reading of the figure, or is gone', () => {
    it('THEN there is nothing to show, and the bar is empty', () => {
      expect(goalProgress(goal, itemReading({}))).toMatchObject({ value: null, share: 0 });
      expect(goalProgress(goal, undefined)).toMatchObject({ value: null, isMet: false });
    });
  });
});

describe('GIVEN a goal on a figure to keep down', () => {
  const goal = { metricId: MAIN_BAR, figure: 'dislikes', target: 20 } as const;

  describe('WHEN the figure is under its ceiling', () => {
    it('THEN the bar is full, and it is met', () => {
      expect(goalProgress(goal, itemReading({ dislikes: 12 }))).toEqual({
        value: 12,
        share: 1,
        isMet: true,
        isACeiling: true,
      });
    });
  });

  describe('WHEN the figure has climbed past it', () => {
    it('THEN the bar empties as far as it has gone over', () => {
      expect(goalProgress(goal, itemReading({ dislikes: 80 }))).toMatchObject({
        share: 0.25,
        isMet: false,
      });
    });
  });
});

describe('GIVEN a goal on the tab', () => {
  describe('WHEN the project named it', () => {
    it('THEN it is called what it was named', () => {
      expect(goalName(goalBlock('Thirty thousand'), itemReading({}))).toBe('Thirty thousand');
    });
  });

  describe('WHEN it was left unnamed', () => {
    it('THEN it is called by its figure and its block, or its figure alone once the block is gone', () => {
      expect(goalName(goalBlock(''), itemReading({}))).toBe('Subscribers · Main Bar');
      expect(goalName(goalBlock(''), undefined)).toBe('Subscribers');
    });
  });
});
