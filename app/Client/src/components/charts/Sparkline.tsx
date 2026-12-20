import { useId, useRef } from 'react';

import { joinClassNames } from '../../lib/join-class-names.js';
import type { TimedPoint } from '../../logic/metrics/metric-ranges.js';
import { useRedraws } from '../ui/index.js';
import styles from './Charts.module.css';

/** Room left above and below the line, so its thickness is never cut off at an edge. */
const INSET = 10;

/**
 * The shape of a figure and nothing else: a line, the ground under it faded
 * out, and a dot on today.
 *
 * Plain SVG rather than the chart kit's, because an opened item has one under
 * every figure and each is a few dozen pixels tall: no axis, no pointer,
 * nothing to measure, so none of a whole chart's machinery nine times over.
 * Drawn in `currentColor`, so whatever holds it decides the hue.
 *
 * Placed along the time rather than evenly, so a week Steam could not be asked
 * reads as a straight stretch rather than as nothing happening very quickly.
 *
 * A single reading is drawn as a dashed level with today's dot at its end: the
 * start of a line rather than an empty strip, which reads as a chart that
 * failed.
 *
 * It arrives drawing itself from its left end, with today's dot popping in as
 * the line reaches it and a ring spreading out from the dot, once its block
 * has landed. It draws itself again whenever `drawKey` changes, and the ring
 * spreads again whenever `pulseKey` does: a new range, a new reading.
 *
 * Once it has arrived it stays alive on a screen that keeps its blocks living:
 * today's dot breathes a glow in and out, and now and then a light runs along
 * the line to the dot, which rings as it gets there.
 */
export function Sparkline({
  points,
  label,
  className,
  drawKey,
  pulseKey,
}: {
  points: readonly TimedPoint[];
  /** What it shows, for somebody who cannot see it. Left out, it is hidden from them. */
  label?: string;
  className?: string;
  /** What it is drawn over, such as a range: a new one draws the line again. */
  drawKey?: string;
  /** What it last read: a new reading sends a ring out from today's dot. */
  pulseKey?: string;
}): React.JSX.Element {
  const box = useRef<HTMLSpanElement>(null);
  const ring = useRef<HTMLSpanElement>(null);

  useRedraws(box, drawKey);
  useRedraws(ring, pulseKey);

  const gradient = `spark${useId().replaceAll(/[^A-Za-z0-9]/g, '')}`;
  const glow = `${gradient}glow`;
  const placed = place(points);
  const last = placed.at(-1);
  const isLine = placed.length >= 2;
  const line = placed.map(
    ([across, down], index) => `${index === 0 ? 'M' : 'L'}${fix(across)},${fix(down)}`,
  );
  const area = isLine
    ? `${line.join('')}L${fix(last?.[0] ?? 100)},100L${fix(placed[0]?.[0] ?? 0)},100Z`
    : '';

  return (
    <span
      ref={box}
      className={joinClassNames(styles.spark, className)}
      {...(label === undefined ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
    >
      <svg
        className={styles.sparkSvg}
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        data-enter="line"
      >
        {isLine ? (
          <>
            <defs>
              <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="currentColor" stopOpacity={0.3} />
                <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
              </linearGradient>
            </defs>
            <path d={area} fill={`url(#${gradient})`} />
            <path
              d={line.join('')}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </>
        ) : (
          <path
            className={styles.sparkLevel}
            d="M0,50L100,50"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            strokeDasharray="3 4"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>

      {isLine && (
        // The line again, brighter, seen only through the window of light that
        // runs along it: unseen at rest.
        <svg
          className={styles.sparkGlint}
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          data-idle="glint"
        >
          <defs>
            <linearGradient id={glow} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity={0.45} />
              <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
            </linearGradient>
          </defs>
          <path d={area} fill={`url(#${glow})`} />
          <path
            className={styles.sparkGlintLine}
            d={line.join('')}
            fill="none"
            strokeWidth={3}
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      )}

      {last !== undefined && (
        <>
          <span className={styles.sparkHalo} style={placeOf(last, isLine)} data-idle="breathe" />
          {/* A dot of its own rather than a circle in the drawing: the drawing
              is stretched to whatever shape it is given, and a stretched circle
              is an egg. */}
          <span className={styles.sparkDot} style={placeOf(last, isLine)} data-enter="dot" />
          <span
            ref={ring}
            className={styles.sparkRing}
            style={placeOf(last, isLine)}
            data-enter="ring"
            data-idle="ring"
          />
        </>
      )}
    </span>
  );
}

/** Each point as a place in a hundred-unit box: across by its time, up by its value. */
function place(points: readonly TimedPoint[]): [number, number][] {
  if (points.length === 1) {
    return [[100, 50]];
  }

  const times = points.map((point) => point.at.getTime());
  const values = points.map((point) => point.value);
  const firstTime = Math.min(...times);
  const timeSpan = Math.max(...times) - firstTime || 1;
  const lowest = Math.min(...values);
  const valueSpan = Math.max(...values) - lowest;

  return points.map((point, index) => [
    (((times[index] ?? firstTime) - firstTime) / timeSpan) * 100,
    // A figure that never moved is a level line through the middle, not one
    // pressed flat along the bottom as if it were nothing.
    valueSpan === 0 ? 50 : INSET + (1 - (point.value - lowest) / valueSpan) * (100 - INSET * 2),
  ]);
}

/** Where today's dot and what is drawn round it sit: the line's end, or halfway up a first reading's level. */
function placeOf(last: readonly [number, number], isLine: boolean): React.CSSProperties {
  return { left: `${fix(last[0])}%`, top: `${fix(isLine ? last[1] : 50)}%` };
}

/** Two places is finer than any screen draws a forty-pixel strip at. */
function fix(value: number): string {
  return value.toFixed(2);
}
