import { Gauge } from './bklit/charts/gauge.js';
import { ChartRoot } from './ChartRoot.js';
import styles from './Charts.module.css';

/**
 * How far along something is, as a row of notches.
 *
 * Every bar in the app that is a share of a whole draws through this: a phase
 * of the pipeline, a budget spent, the points closed on a milestone. One
 * component, so they cannot come to disagree about what full looks like or
 * what over looks like.
 */
export function ProgressGauge({
  share,
  label,
  tone = 'var(--color-accent)',
  over = false,
  thickness = 12,
  notches = 40,
}: {
  /** How much of it there is, where 1 is all of it. More than 1 draws full. */
  share: number;
  /**
   * What the bar says, in words: `Dev: 4 of 12 assets`.
   *
   * The notches are drawn for the eye and hidden from a screen reader, so this
   * is everything a screen reader is told.
   */
  label: string;
  /** The colour of the filled notches. */
  tone?: string;
  /** Past the whole, which fills it in the danger red rather than its own tone. */
  over?: boolean;
  /** How tall the track is, in pixels. */
  thickness?: number;
  /** How many notches across. A narrow cell wants fewer, or they turn to hairlines. */
  notches?: number;
}): React.JSX.Element {
  const percent = Math.min(100, Math.max(0, share * 100));

  return (
    <ChartRoot className={styles.gauge}>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percent)}
      >
        <Gauge
          orientation="linear"
          value={showsSomething(percent, notches)}
          totalNotches={notches}
          linearHeight={thickness}
          minWidth={0}
          activeFill={over ? 'var(--color-danger)' : tone}
          inactiveFill="var(--chart-background)"
          notchCornerRadius={1}
        />
      </div>
    </ChartRoot>
  );
}

/**
 * The value to draw, so that anything at all lights at least one notch.
 *
 * A notch is lit when the share rounds to it, so one asset in a hundred would
 * otherwise draw an empty track — the same picture as nothing, which is the one
 * thing the bar must never say about something that is there.
 */
function showsSomething(percent: number, notches: number): number {
  if (percent === 0) return 0;

  return Math.max(percent, 50 / notches);
}
