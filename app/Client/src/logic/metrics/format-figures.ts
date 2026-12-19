import type { FigureChange } from '@lpm/shared';

import { DATE_LOCALE } from '../../lib/display-locale.js';
import { formatCalendarDate } from '../projects/format-project-values.js';

const WHOLE = new Intl.NumberFormat(DATE_LOCALE, { maximumFractionDigits: 0 });

/** A count as somebody reads it: `14,881`, or a dash for one that was never read. */
export function formatFigure(value: number | undefined): string {
  return value === undefined ? '—' : WHOLE.format(value);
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

/** Whether a change reads as good, bad, or neither, for the colour it is drawn in. */
export function toneOfChange(change: number): 'up' | 'down' | 'flat' {
  if (change === 0) {
    return 'flat';
  }

  return change > 0 ? 'up' : 'down';
}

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
