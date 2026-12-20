import { describeMetricFigure, type Goal, type LayoutBlock, type MetricSummary } from '@lpm/shared';

import { isLowerBetter } from './format-figures.js';

/** How far a goal has come: what its figure reads, how much of the bar that fills, and whether it is met. */
export interface GoalProgress {
  /** The figure's latest reading, or null when its block has none yet, or is gone. */
  readonly value: number | null;
  /** How much of the bar is filled, nought to one. */
  readonly share: number;
  readonly isMet: boolean;
  /** A figure to keep down: met at the target or under it, rather than at it or over. */
  readonly isACeiling: boolean;
}

/**
 * How far a goal has come, against the figure's latest reading.
 *
 * Most figures are aimed up at a target, and fill the bar as they climb. One to
 * keep down — blocked cards, dislikes — is a ceiling: the bar is full while it
 * stays at the target or under, and empties as it climbs past.
 */
export function goalProgress(goal: Goal, metric: MetricSummary | undefined): GoalProgress {
  const value = metric?.figures[goal.figure] ?? null;
  const isACeiling = isLowerBetter(goal.figure);

  if (value === null) {
    return { value, share: 0, isMet: false, isACeiling };
  }

  if (isACeiling) {
    return {
      value,
      share: value <= goal.target ? 1 : goal.target / value,
      isMet: value <= goal.target,
      isACeiling,
    };
  }

  return {
    value,
    share: Math.min(1, value / goal.target),
    isMet: value >= goal.target,
    isACeiling,
  };
}

/**
 * What a goal is called: what the project named it, or else its figure and
 * the block it is a figure of.
 */
export function goalName(block: LayoutBlock, metric: MetricSummary | undefined): string {
  if (block.text !== '') {
    return block.text;
  }

  if (block.goal === null) {
    return 'Goal';
  }

  const figure = describeMetricFigure(block.goal.figure);

  return metric === undefined ? figure : `${figure} · ${metric.title}`;
}
