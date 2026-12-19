import type { FigurePoint } from '@lpm/shared';
import { curveMonotoneX } from '@visx/curve';
import { useMemo } from 'react';

import { formatFigure } from '../../logic/metrics/format-figures.js';
import { prefersLessMotion } from '../ui/motion.js';
import { Grid } from './bklit/charts/grid.js';
import { Line, LineChart } from './bklit/charts/line-chart.js';
import { ChartTooltip, type TooltipRow } from './bklit/charts/tooltip/index.js';
import { XAxis } from './bklit/charts/x-axis.js';
import { ChartRoot } from './ChartRoot.js';
import styles from './Charts.module.css';

const LINE = 'var(--color-accent)';

/**
 * A day as the chart's axis reads one: local midnight, so the axis labels the
 * day the server meant rather than the one before it for anybody west of UTC.
 */
function atLocalMidnight(day: string): Date {
  return new Date(`${day}T00:00:00`);
}

function toData(points: readonly FigurePoint[]): Record<string, unknown>[] {
  return points.map((point) => ({ date: atLocalMidnight(point.day), value: point.value }));
}

/**
 * One figure across the days it was read, with an axis and a reading under the
 * pointer: the chart an opened metric draws for the figure that is picked.
 *
 * At least two points, which the caller checks: a line needs somewhere to go.
 */
export function FigureChart({
  points,
  label,
}: {
  points: readonly FigurePoint[];
  /** What the figure is called: the tooltip's row and the picture's description. */
  label: string;
}): React.JSX.Element {
  const data = useMemo(() => toData(points), [points]);
  const lessMotion = prefersLessMotion();
  const rowsFor = (point: Record<string, unknown>): TooltipRow[] => [
    { color: LINE, label, value: Number(point.value) },
  ];

  return (
    <ChartRoot>
      <div role="img" aria-label={describeLine(points, label)}>
        <LineChart
          data={data}
          className={styles.figureChart}
          aspectRatio=""
          margin={{ top: 12, right: 8, bottom: 30, left: 8 }}
          animationDuration={lessMotion ? 0 : undefined}
          yDomainTween={!lessMotion}
          // bklit takes every touch for its crosshair, which on a phone makes
          // the panel impossible to scroll past the chart.
          style={{ touchAction: 'pan-y' }}
        >
          <Grid horizontal numTicksRows={4} />
          <Line dataKey="value" stroke={LINE} curve={curveMonotoneX} fadeEdges={false} />
          <XAxis numTicks={Math.min(5, points.length)} />
          <ChartTooltip rows={rowsFor} showDatePill={false} />
        </LineChart>
      </div>
    </ChartRoot>
  );
}

/**
 * The same line with nothing around it, for a tile: the shape of the last month
 * and no more.
 *
 * Nothing to point at, since the whole tile is the button that opens the chart
 * that has one. It takes no pointer, so pressing anywhere on the tile opens it.
 */
export function FigureTrend({
  points,
  label,
}: {
  points: readonly FigurePoint[];
  label: string;
}): React.JSX.Element {
  const data = useMemo(() => toData(points), [points]);
  const lessMotion = prefersLessMotion();

  return (
    <ChartRoot className={styles.trendRoot}>
      <div role="img" aria-label={describeLine(points, label)}>
        <LineChart
          data={data}
          className={styles.trend}
          aspectRatio=""
          margin={{ top: 4, right: 4, bottom: 4, left: 4 }}
          animationDuration={lessMotion ? 0 : undefined}
          yDomainTween={false}
          style={{ pointerEvents: 'none' }}
        >
          <Line dataKey="value" stroke={LINE} curve={curveMonotoneX} fadeEdges={false} />
        </LineChart>
      </div>
    </ChartRoot>
  );
}

/** What the picture says, for somebody who cannot see it. */
function describeLine(points: readonly FigurePoint[], label: string): string {
  const first = points[0];
  const last = points.at(-1);

  if (first === undefined || last === undefined) {
    return label;
  }

  return `${label}: ${formatFigure(first.value)} on ${first.day}, ${formatFigure(last.value)} on ${last.day}`;
}
