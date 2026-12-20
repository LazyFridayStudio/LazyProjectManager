import type { FigureChange, MetricFigure, MetricFigures, MetricSource } from '@lpm/shared';

import { DATE_LOCALE } from '../../lib/display-locale.js';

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
  const risingIsGood = RISING_IS_GOOD[figure];

  if (direction === 'flat' || risingIsGood === null) {
    return 'flat';
  }

  const isRise = direction === 'up';

  return isRise === risingIsGood ? 'good' : 'bad';
}

/**
 * Whether a figure going up is good news. Null for one that is neither: more
 * open cards is a busy week as often as a bad one, and nobody should be told
 * off in red for taking work on.
 */
const RISING_IS_GOOD: Readonly<Record<MetricFigure, boolean | null>> = {
  subscribers: true,
  lifetimeSubscribers: true,
  favourites: true,
  lifetimeFavourites: true,
  visitors: true,
  likes: true,
  dislikes: false,
  comments: true,
  awards: true,
  openCards: null,
  closedCards: true,
  cardsInProgress: null,
  daysInProgress: false,
  closedThisWeek: true,
  blockedCards: false,
  overdueCards: false,
};

/** The families a figure can belong to, each the colour its mark is tinted. */
export type FigureFamily = 'audience' | 'reception' | 'work';

/**
 * The family a figure belongs to, which is the colour its mark is tinted.
 *
 * Three, not sixteen: a tile per figure each in its own hue is a box of
 * crayons, and the question the colour answers is only "who has it, what do
 * they think of it, or how is the work going".
 */
export function familyOf(figure: MetricFigure): FigureFamily {
  if (AUDIENCE.has(figure)) {
    return 'audience';
  }

  return WORK.has(figure) ? 'work' : 'reception';
}

const AUDIENCE: ReadonlySet<MetricFigure> = new Set([
  'subscribers',
  'lifetimeSubscribers',
  'visitors',
]);

const WORK: ReadonlySet<MetricFigure> = new Set([
  'openCards',
  'closedCards',
  'cardsInProgress',
  'daysInProgress',
  'closedThisWeek',
  'blockedCards',
  'overdueCards',
]);

const SHORT_DAY = new Intl.DateTimeFormat(DATE_LOCALE, {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

/**
 * What a window's change is measured over, as short as it can be said honestly.
 *
 * `7d` when there is a week of history, and `since 17 Dec` while there is less
 * — a change that quietly means three days under a label saying seven is the
 * one number somebody would act on wrongly.
 */
export function describeWindow(change: FigureChange, days: number): string {
  if (change.isWholeWindow) {
    return `${String(days)}d`;
  }

  const [year, month, day] = change.since.split('-').map(Number);

  if (year === undefined || month === undefined || day === undefined) {
    return `since ${change.since}`;
  }

  return `since ${SHORT_DAY.format(new Date(Date.UTC(year, month - 1, day)))}`;
}

/**
 * Whether a measure has found something that wants looking at: a card that is
 * blocked, or one that is late. Drawn in the warning hue, beside its name, so
 * the colour is never the only way to tell.
 */
export function needsLookingAt(figures: MetricFigures): boolean {
  return (figures.blockedCards ?? 0) > 0 || (figures.overdueCards ?? 0) > 0;
}

/**
 * A card's days, as the chip beside it says them, which depends on what the
 * measure counts them from: `9d` in progress, `3d late`, `2d ago` closed.
 * Null for a measure with no days to say.
 */
export function describeCardDays(source: MetricSource, days: number | null): string | null {
  if (days === null) {
    return null;
  }

  if (source === 'boardOverdue') {
    return `${String(days)}d late`;
  }

  if (days === 0) {
    return 'today';
  }

  return source === 'boardClosedThisWeek' ? `${String(days)}d ago` : `${String(days)}d`;
}

/**
 * The word after a board measure's number: `12 open`, `9 days`, `3 cards`.
 *
 * The measure's name is already over it, so this only says what is counted.
 */
export function describeBoardUnit(source: MetricSource, value: number | undefined): string {
  if (source === 'boardOpenClosed') {
    return 'open';
  }

  const one = value === 1;

  if (source === 'boardLongestInProgress') {
    return one ? 'day' : 'days';
  }

  return one ? 'card' : 'cards';
}
