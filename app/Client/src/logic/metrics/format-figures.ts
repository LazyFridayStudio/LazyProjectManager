import type { FigureChange, MetricFigure } from '@lpm/shared';

import { DATE_LOCALE } from '../../lib/display-locale.js';
import { formatCalendarDate } from '../projects/format-project-values.js';

const WHOLE = new Intl.NumberFormat(DATE_LOCALE, { maximumFractionDigits: 0 });
const COMPACT = new Intl.NumberFormat(DATE_LOCALE, {
  notation: 'compact',
  maximumFractionDigits: 1,
});

/** A count as somebody reads it: `14,881`, or a dash for one that was never read. */
export function formatFigure(value: number | undefined): string {
  return value === undefined ? '—' : WHOLE.format(value);
}

/**
 * A count in as few characters as it can be read in: `15.3K`, `310`.
 *
 * For the small figures on a tile, which are glanced at rather than read, and
 * where three full counts side by side are a row of digits to wade through.
 * The headline keeps every digit; it is the one somebody quotes.
 */
export function formatCompact(value: number | undefined): string {
  return value === undefined ? '—' : COMPACT.format(value);
}

/**
 * A change with its sign, always: `+2,416`, `−12`, `±0`.
 *
 * A bare `2,416` beside a count of `14,881` reads as a second count. The minus
 * is the real one rather than a hyphen, so a column of them lines up.
 */
export function formatChange(change: number): string {
  if (change === 0) {
    return '±0';
  }

  return `${change > 0 ? '+' : '−'}${WHOLE.format(Math.abs(change))}`;
}

/** Which way a change went, for the arrow drawn beside it. */
export function directionOf(change: number): 'up' | 'down' | 'flat' {
  if (change === 0) {
    return 'flat';
  }

  return change > 0 ? 'up' : 'down';
}

/**
 * Whether a change is good news, bad news or none, for the colour it is drawn in.
 *
 * Separate from its direction, because the two part company once: more
 * dislikes is a rise, and nobody wants it painted green.
 */
export function toneOfChange(change: number, figure: MetricFigure): 'good' | 'bad' | 'flat' {
  const direction = directionOf(change);

  if (direction === 'flat') {
    return 'flat';
  }

  const isRise = direction === 'up';

  return isRise === RISING_IS_GOOD[figure] ? 'good' : 'bad';
}

const RISING_IS_GOOD: Readonly<Record<MetricFigure, boolean>> = {
  subscribers: true,
  lifetimeSubscribers: true,
  favourites: true,
  lifetimeFavourites: true,
  visitors: true,
  likes: true,
  dislikes: false,
  comments: true,
  awards: true,
};

/**
 * The family a figure belongs to, which is the colour its mark is tinted.
 *
 * Two, not nine: a tile per figure each in its own hue is a box of crayons, and
 * the question the colour answers is only "is this about who has it, or about
 * what they think of it".
 */
export function familyOf(figure: MetricFigure): 'audience' | 'reception' {
  return AUDIENCE.has(figure) ? 'audience' : 'reception';
}

const AUDIENCE: ReadonlySet<MetricFigure> = new Set([
  'subscribers',
  'lifetimeSubscribers',
  'visitors',
]);

/**
 * What a window's change is measured over, said honestly.
 *
 * `7 days` when there is a week of history, and `since 17 Dec 2026` while
 * there is less — a change that quietly means three days under a label saying
 * seven is the one number on the tile somebody would act on wrongly.
 */
export function describeWindow(change: FigureChange, days: number): string {
  return change.isWholeWindow
    ? `${String(days)} days`
    : `since ${formatCalendarDate(change.since)}`;
}
