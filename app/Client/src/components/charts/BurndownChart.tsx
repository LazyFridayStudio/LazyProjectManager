import type { BurndownDay } from '@lpm/shared';
import { curveLinear, curveMonotoneX } from '@visx/curve';
import { useMemo } from 'react';

import { prefersLessMotion } from '../ui/motion.js';
import { Grid } from './bklit/charts/grid.js';
import { Line, LineChart } from './bklit/charts/line-chart.js';
import { ChartTooltip, type TooltipRow } from './bklit/charts/tooltip/index.js';
import { XAxis } from './bklit/charts/x-axis.js';
import { ChartRoot } from './ChartRoot.js';
import styles from './Charts.module.css';

const LEFT = 'var(--color-accent)';
const PACE = 'var(--color-text-dim)';

/**
 * Points left, day by day, against the pace that ends at nothing on the date.
 *
 * The real line is what the board says; the dashed one is where it would be if
 * the milestone had burned down evenly from the day it started. Above the
 * dashes is behind, and how far above is how far behind.
 *
 * At least two days, which the caller checks: a line needs somewhere to go.
 */
export function BurndownChart({ days }: { days: readonly BurndownDay[] }): React.JSX.Element {
  const data = useMemo(() => days.map(toPoint), [days]);
  const paced = days.some((day) => day.idealPoints !== null);
  const lessMotion = prefersLessMotion();

  return (
    <ChartRoot>
      <div role="img" aria-label={describe(days)}>
        <LineChart
          data={data}
          className={styles.burndown}
          aspectRatio=""
          margin={{ top: 12, right: 8, bottom: 30, left: 8 }}
          // The chart's own reveal and rescale are not motion components, so
          // `MotionConfig` cannot reach them; asked here instead.
          animationDuration={lessMotion ? 0 : undefined}
          yDomainTween={!lessMotion}
          // bklit takes every touch for its crosshair, which on a phone makes
          // the dashboard impossible to scroll past the chart.
          style={{ touchAction: 'pan-y' }}
        >
          <Grid horizontal numTicksRows={4} />
          {paced && (
            <Line
              dataKey="pace"
              stroke={PACE}
              strokeWidth={1.5}
              curve={curveLinear}
              dashFromIndex={0}
              fadeEdges={false}
              showHighlight={false}
            />
          )}
          <Line dataKey="left" stroke={LEFT} curve={curveMonotoneX} fadeEdges={false} />
          <XAxis numTicks={Math.min(5, days.length)} />
          <ChartTooltip rows={rowsFor} showDatePill={false} />
        </LineChart>
      </div>

      <ul className={styles.legend}>
        <LegendItem color={LEFT} label="Points left" />
        {paced && <LegendItem color={PACE} label="Even pace" dashed />}
      </ul>
    </ChartRoot>
  );
}

function LegendItem({
  color,
  label,
  dashed = false,
}: {
  color: string;
  label: string;
  dashed?: boolean;
}): React.JSX.Element {
  return (
    <li className={styles.legendItem}>
      <span
        className={styles.legendSwatch}
        data-dashed={dashed}
        style={{ '--legend-color': color } as React.CSSProperties}
        aria-hidden
      />
      {label}
    </li>
  );
}

/** A day as bklit reads one: a `Date` on the x axis, and a number per line. */
function toPoint(day: BurndownDay): Record<string, unknown> {
  return {
    // Local midnight, so the axis labels the day the server meant rather than
    // the one before it for anybody west of UTC.
    date: new Date(`${day.date}T00:00:00`),
    left: day.remainingPoints,
    ...(day.idealPoints === null ? {} : { pace: day.idealPoints }),
  };
}

function rowsFor(point: Record<string, unknown>): TooltipRow[] {
  const rows: TooltipRow[] = [{ color: LEFT, label: 'Points left', value: Number(point.left) }];

  if (typeof point.pace === 'number') {
    rows.push({ color: PACE, label: 'Even pace', value: point.pace });
  }

  return rows;
}

/** What the picture says, for somebody who cannot see it. */
function describe(days: readonly BurndownDay[]): string {
  const today = days.at(-1);

  if (today === undefined) return 'Burndown';

  const left = `${String(today.remainingPoints)} points left today`;

  return today.idealPoints === null
    ? `Burndown: ${left}`
    : `Burndown: ${left}, against ${String(today.idealPoints)} at an even pace`;
}
