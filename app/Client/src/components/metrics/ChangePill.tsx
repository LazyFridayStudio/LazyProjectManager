import type { FigureChange, MetricFigure } from '@lpm/shared';
import { useRef } from 'react';

import {
  describeWindow,
  directionOf,
  formatChange,
  toneOfChange,
} from '../../logic/metrics/format-figures.js';
import { useRedraws } from '../ui/index.js';
import styles from './ChangePill.module.css';

/**
 * How far a figure moved, as a pill beside its number: an arrow and the signed
 * change.
 *
 * The arrow and the sign say which way; the tint says whether that is good
 * news, which is not always the same thing — more dislikes is a rise drawn in
 * red. What the change is measured over is said once, where the window is
 * chosen, and on hover here, rather than beside every number on the screen.
 *
 * Nothing at all while there is nothing to measure against, which is the whole
 * of an item's first day.
 *
 * It snaps into place once the number beside it has counted, and again
 * whenever it says something new: another range, another reading. Once it has
 * arrived, a change that moved ticks as the light along its line reaches today.
 */
export function ChangePill({
  change,
  figure,
  span,
}: {
  change: FigureChange | null;
  figure: MetricFigure;
  /** The window the change was asked over, as `Over …` ends: `30 days`, `an hour`. */
  span: string;
}): React.JSX.Element | null {
  const ref = useRef<HTMLSpanElement>(null);

  useRedraws(ref, change === null ? undefined : formatChange(change.change));

  if (change === null) {
    return null;
  }

  const direction = directionOf(change.change);

  return (
    <span
      ref={ref}
      className={styles.pill}
      data-enter="pill"
      data-idle={direction === 'flat' ? undefined : 'tick'}
      data-tone={toneOfChange(change.change, figure)}
      title={describeWindow(change, span)}
    >
      {direction !== 'flat' && <Arrow direction={direction} />}
      {formatChange(change.change)}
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
