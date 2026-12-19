import type { FigureChange, MetricFigure } from '@lpm/shared';

import {
  describeWindow,
  directionOf,
  formatChange,
  toneOfChange,
} from '../../logic/metrics/format-figures.js';
import styles from './ChangePill.module.css';

/**
 * How far a figure moved, as a pill: an arrow, the signed change, and what it
 * was measured over.
 *
 * The arrow and the sign say which way; the tint says whether that is good
 * news, which is not always the same thing — more dislikes is a rise drawn in
 * red. Neither the tint nor the arrow is the only way to tell: the number
 * carries its sign either way.
 *
 * Nothing at all while there is nothing to measure against, which is the whole
 * of an item's first day.
 */
export function ChangePill({
  change,
  figure,
  days,
  layout = 'beside',
}: {
  change: FigureChange | null;
  figure: MetricFigure;
  /** The window the change was asked over: 7 for a week. */
  days: number;
  /** Where the window is said: beside the pill, or under it for a narrow corner. */
  layout?: 'beside' | 'under';
}): React.JSX.Element | null {
  if (change === null) {
    return null;
  }

  const direction = directionOf(change.change);

  return (
    <span className={styles.change} data-layout={layout}>
      <span className={styles.pill} data-tone={toneOfChange(change.change, figure)}>
        {direction !== 'flat' && <Arrow direction={direction} />}
        {formatChange(change.change)}
      </span>
      <span className={styles.window}>{describeWindow(change, days)}</span>
    </span>
  );
}

/** A small solid triangle, pointing the way the figure went. */
function Arrow({ direction }: { direction: 'up' | 'down' }): React.JSX.Element {
  return (
    <svg className={styles.arrow} width="8" height="8" viewBox="0 0 8 8" aria-hidden>
      <path d={direction === 'up' ? 'M4 1 7.5 7h-7z' : 'M4 7 .5 1h7z'} fill="currentColor" />
    </svg>
  );
}
