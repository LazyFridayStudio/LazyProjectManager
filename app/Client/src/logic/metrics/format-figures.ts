import type { FigureChange, MetricFigure, MetricSource } from '@lpm/shared';

import { DATE_LOCALE } from '../../lib/display-locale.js';
import type { FigureHue } from '../../tokens/metric-figure-colors.js';

/**
 * What every tile's line and change are over: the thirty days the tab is sent.
 * The tab says so once, in its header, rather than beside every number.
 */
export const TILE_DAYS = 30;

/** The same window, as a change's tooltip says it: `Over 30 days`. */
export const TILE_SPAN = `${String(TILE_DAYS)} days`;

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
 * Whether a figure is one to keep down — dislikes, blocked or overdue cards,
 * days a card has sat in progress — rather than one to raise.
 */
export function isLowerBetter(figure: MetricFigure): boolean {
  return RISING_IS_GOOD[figure] === false;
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

/**
 * The hue each figure is drawn in: its mark, its line, its chart.
 *
 * A figure keeps its colour everywhere, so the eye finds favourites by the
 * yellow star before it reads the word. Eight hues for sixteen figures: an
 * item's and a board's are never on one panel, and the two stars share one
 * because they are the same thing counted twice. Blocked is red because it is
 * a stop sign, and closed is green because it is done.
 */
const HUE_OF: Readonly<Record<MetricFigure, FigureHue>> = {
  subscribers: 'orange',
  visitors: 'green',
  lifetimeSubscribers: 'violet',
  favourites: 'yellow',
  lifetimeFavourites: 'yellow',
  likes: 'blue',
  dislikes: 'red',
  comments: 'teal',
  awards: 'amber',
  openCards: 'blue',
  closedCards: 'green',
  cardsInProgress: 'orange',
  daysInProgress: 'violet',
  closedThisWeek: 'teal',
  blockedCards: 'red',
  overdueCards: 'yellow',
};

export function hueOf(figure: MetricFigure): FigureHue {
  return HUE_OF[figure];
}

/** A figure's colour, as a stylesheet reads it. */
export function figureColorOf(figure: MetricFigure): string {
  return `var(--color-figure-${HUE_OF[figure]})`;
}

const SHORT_DAY = new Intl.DateTimeFormat(DATE_LOCALE, {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

const CLOCK = new Intl.DateTimeFormat(DATE_LOCALE, { hour: 'numeric', minute: '2-digit' });
const WEEKDAY = new Intl.DateTimeFormat(DATE_LOCALE, { weekday: 'short' });
const WEEKDAY_AND_DAY = new Intl.DateTimeFormat(DATE_LOCALE, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

/** A time of day, as an axis of hours labels it: `10:30 am`. */
export function formatClock(moment: Date): string {
  return CLOCK.format(moment);
}

/** A moment, as the pointer names it on a chart of hours: `Sat 20 Dec, 10:30 am`. */
export function formatMoment(moment: Date): string {
  return `${WEEKDAY_AND_DAY.format(moment)}, ${CLOCK.format(moment)}`;
}

/**
 * What a change is measured over, for its tooltip: `Over 30 days`, or while
 * there is less history than that, where it starts — `Since 17 Dec` for a
 * range of days, `Since 10:30 am` for one of hours, with the weekday when it
 * was not today.
 *
 * Said once where the window is chosen, and here only on hover: written
 * beside every number it was the same words nine times over.
 */
export function describeWindow(change: FigureChange, span: string, now = new Date()): string {
  if (change.isWholeWindow) {
    return `Over ${span}`;
  }

  if (change.since.length > 10) {
    const since = new Date(change.since);
    const sameDay = since.toDateString() === now.toDateString();

    return `Since ${sameDay ? '' : `${WEEKDAY.format(since)} `}${CLOCK.format(since)}`;
  }

  const [year, month, day] = change.since.split('-').map(Number);

  if (year === undefined || month === undefined || day === undefined) {
    return `Since ${change.since}`;
  }

  return `Since ${SHORT_DAY.format(new Date(Date.UTC(year, month - 1, day)))}`;
}

/**
 * The values up a chart's axis: short (`35.2K`) when that still tells every
 * one apart, and every digit (`35,202`) when two would read the same.
 */
export function formatAxisValues(values: readonly number[]): string[] {
  const short = values.map((value) => COMPACT.format(value));

  return new Set(short).size === short.length ? short : values.map((value) => WHOLE.format(value));
}

const PERCENT = new Intl.NumberFormat(DATE_LOCALE, { maximumFractionDigits: 1 });

/** How far something moved in percent, always signed: `+2.4%`, `−0.5%`, `±0%`. */
export function formatPercent(value: number): string {
  const rounded = Math.round(value * 10) / 10;

  if (rounded === 0) {
    return '±0%';
  }

  return `${rounded > 0 ? '+' : '−'}${PERCENT.format(Math.abs(rounded))}%`;
}

/** Percentages up an axis: `+2%`, `0%`. Nought unsigned, as the line everything starts from. */
export function formatPercentAxis(values: readonly number[]): string[] {
  return values.map((value) => (value === 0 ? '0%' : formatPercent(value)));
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
