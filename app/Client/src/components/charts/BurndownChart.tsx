import { daysUntil, type BurndownDay, type ProjectBurndownView } from '@lpm/shared';
import { curveMonotoneX } from '@visx/curve';
import { useMemo } from 'react';

import { prefersLessMotion } from '../ui/motion.js';
import { Grid } from './bklit/charts/grid.js';
import { Line, LineChart } from './bklit/charts/line-chart.js';
import { ProjectionLineEndMarker } from './bklit/charts/projection-line-end-marker.js';
import { ProjectionLine } from './bklit/charts/projection-line.js';
import type { ProjectionPoint } from './bklit/charts/projection-utils.js';
import { ChartTooltip, type TooltipRow } from './bklit/charts/tooltip/index.js';
import { XAxis } from './bklit/charts/x-axis.js';
import { ChartRoot } from './ChartRoot.js';
import styles from './Charts.module.css';

const LEFT = 'var(--color-accent)';
const PACE = 'var(--color-text-dim)';

/**
 * Points left, day by day, against the pace that ends at nothing on the date.
 *
 * The real line is what the board says, and stops at today. The dashed one is
 * where it would be had the milestone burned down evenly from the day it
 * started, and runs on to the ship date, so the axis does too: above the dashes
 * is behind, how far above is how far behind, and the stretch past the end of
 * the real line is the time there is left to make it up.
 *
 * At least two days, which the caller checks: a line needs somewhere to go.
 */
export function BurndownChart({ burndown }: { burndown: ProjectBurndownView }): React.JSX.Element {
  const { days } = burndown;
  const data = useMemo(() => days.map(toPoint), [days]);
  const pace = useMemo(() => evenPace(burndown), [burndown]);
  const lessMotion = prefersLessMotion();

  return (
    <ChartRoot>
      <div role="img" aria-label={describe(burndown)}>
        <LineChart
          data={data}
          className={styles.burndown}
          aspectRatio=""
          margin={{ top: 12, right: 8, bottom: 30, left: 8 }}
          // The chart's own reveal and rescale are not motion components, so
          // `ChartRoot` cannot reach them; asked here instead.
          animationDuration={lessMotion ? 0 : undefined}
          yDomainTween={!lessMotion}
          // bklit takes every touch for its crosshair, which on a phone makes
          // the dashboard impossible to scroll past the chart.
          style={{ touchAction: 'pan-y' }}
        >
          <Grid horizontal numTicksRows={4} />
          {pace !== null && (
            <ProjectionLine data={pace} stroke={PACE} strokeWidth={1.5} showEndMarker />
          )}
          {pace !== null && <ProjectionLineEndMarker data={pace} stroke={PACE} radius={4} />}
          <Line dataKey="left" stroke={LEFT} curve={curveMonotoneX} fadeEdges={false} />
          <XAxis numTicks={Math.min(5, daysOnTheAxis(burndown))} />
          <ChartTooltip rows={rowsFor} showDatePill={false} />
        </LineChart>
      </div>

      <ul className={styles.legend}>
        <LegendItem color={LEFT} label="Points left" />
        {pace !== null && <LegendItem color={PACE} label="Even pace" dashed />}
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

/**
 * A calendar day as the chart's axis reads one.
 *
 * Local midnight, so the axis labels the day the server meant rather than the
 * one before it for anybody west of UTC.
 */
function atLocalMidnight(date: string): Date {
  return new Date(`${date}T00:00:00`);
}

/** A day as bklit reads one: a `Date` on the x axis, and a number per line. */
function toPoint(day: BurndownDay): Record<string, unknown> {
  return {
    date: atLocalMidnight(day.date),
    left: day.remainingPoints,
    // Read by the tooltip; the dashed line itself is drawn from `evenPace`.
    ...(day.idealPoints === null ? {} : { pace: day.idealPoints }),
  };
}

/**
 * The even pace, as the two ends of a straight line: everything the milestone
 * started with on its first day, and nothing on the day it ships.
 *
 * None for the whole project, which has no ship date to aim at.
 */
function evenPace(burndown: ProjectBurndownView): ProjectionPoint[] | null {
  const startingPoints = burndown.days[0]?.idealPoints ?? null;

  if (burndown.milestone === null || startingPoints === null) return null;

  return [
    { date: atLocalMidnight(burndown.milestone.startsOn), value: startingPoints },
    { date: atLocalMidnight(burndown.milestone.shipsOn), value: 0 },
  ];
}

/** How many days the axis spans: to the ship date for a milestone, to today otherwise. */
function daysOnTheAxis(burndown: ProjectBurndownView): number {
  const firstDay = burndown.days[0]?.date ?? burndown.today;
  const lastDay = burndown.milestone?.shipsOn ?? burndown.today;

  return daysUntil(lastDay, firstDay) + 1;
}

function rowsFor(point: Record<string, unknown>): TooltipRow[] {
  const rows: TooltipRow[] = [{ color: LEFT, label: 'Points left', value: Number(point.left) }];

  if (typeof point.pace === 'number') {
    rows.push({ color: PACE, label: 'Even pace', value: point.pace });
  }

  return rows;
}

/** What the picture says, for somebody who cannot see it. */
function describe(burndown: ProjectBurndownView): string {
  const today = burndown.days.at(-1);

  if (today === undefined) return 'Burndown';

  const left = `${String(today.remainingPoints)} points left today`;

  if (burndown.milestone === null || today.idealPoints === null) return `Burndown: ${left}`;

  return `Burndown: ${left}, against ${String(today.idealPoints)} at an even pace to nothing on ${burndown.milestone.shipsOn}`;
}
