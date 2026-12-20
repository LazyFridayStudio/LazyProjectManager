import { curveMonotoneX } from '@visx/curve';
import { useMemo } from 'react';

import { formatClock, formatMoment } from '../../logic/metrics/format-figures.js';
import { prefersLessMotion } from '../ui/motion.js';
import { weekdayDateFmt } from './bklit/charts/chart-formatters.js';
import { Grid } from './bklit/charts/grid.js';
import { Line, LineChart } from './bklit/charts/line-chart.js';
import { ChartTooltip, type TooltipRow } from './bklit/charts/tooltip/index.js';
import { XAxis } from './bklit/charts/x-axis.js';
import { YAxis } from './bklit/charts/y-axis.js';
import { ChartRoot } from './ChartRoot.js';
import styles from './Charts.module.css';

/** One line on the chart: what it is called, and the colour it is drawn in. */
export interface ChartSeries {
  /** Its key in every row's values. */
  readonly key: string;
  readonly label: string;
  /** A token: the hue the figure is marked in elsewhere. */
  readonly color: string;
  /** Dashed, for a line sharing its colour with another on the same chart. */
  readonly dashed?: boolean;
}

/** One moment, and each line's value at it. */
export interface ChartRow {
  readonly at: Date;
  readonly values: Readonly<Record<string, number>>;
}

/** Grid lines, and a value beside each: four reads at a glance without crowding the plot. */
const ROWS = 4;

/**
 * Up to this many points each one is marked, so a short line still shows
 * where its readings are. Past it, or with more than two lines, the marks are
 * only noise: the pointer finds a reading.
 */
const MARKED_UP_TO = 14;
const MARKED_LINES_UP_TO = 2;

/**
 * One or more figures across the moments they were read, with values up the
 * left, times or days along the bottom, and every line's reading under the
 * pointer: the chart an opened metric draws.
 *
 * At least two rows, which the caller checks: a line needs somewhere to go.
 */
export function FigureChart({
  rows,
  series,
  byTime,
  formatValues,
  describeValue,
  baseline,
  description,
}: {
  rows: readonly ChartRow[];
  series: readonly ChartSeries[];
  /** A range of hours: the axis says `10:30 am`, and the pointer the day and the time. */
  byTime: boolean;
  /** Every label up the axis at once, so a short form never says two values the same way. */
  formatValues: (values: readonly number[]) => string[];
  /** What the pointer says for one line at one moment. */
  describeValue: (row: ChartRow, key: string) => string;
  /** A value drawn as a firmer line than the grid: nought, where every percentage starts. */
  baseline?: number;
  /** What the picture says, for somebody who cannot see it. */
  description: string;
}): React.JSX.Element {
  const data = useMemo(
    () => rows.map((row, index) => ({ date: row.at, row: index, ...row.values })),
    [rows],
  );
  const lessMotion = prefersLessMotion();
  const rowsFor = (point: Record<string, unknown>): TooltipRow[] => {
    const row = rows[Number(point.row)];

    return row === undefined
      ? []
      : series.map((line) => ({
          color: line.color,
          label: line.label,
          value: describeValue(row, line.key),
        }));
  };

  return (
    <ChartRoot>
      <div role="img" aria-label={description}>
        <LineChart
          data={data}
          className={styles.figureChart}
          aspectRatio=""
          // Deep enough at the foot that the lowest value up the left and the
          // first day along the bottom never sit on each other.
          margin={{ top: 12, right: 12, bottom: 38, left: 52 }}
          animationDuration={lessMotion ? 0 : undefined}
          yDomainTween={!lessMotion}
          // Fitted to the readings rather than standing on zero: a mod with
          // fifteen thousand subscribers that gained two thousand this month
          // is a climb, and on an axis from zero it is a level line near the
          // top. The values up the left say where it is.
          yFitsData
          formatDateLabel={byTime ? formatClock : undefined}
          // bklit takes every touch for its crosshair, which on a phone makes
          // the panel impossible to scroll past the chart.
          style={{ touchAction: 'pan-y' }}
        >
          <Grid
            horizontal
            numTicksRows={ROWS}
            // Solid and the colour of a tile's edge, all the way across: the
            // kit's dashed hairline, faded at both ends, was lost on the panel.
            stroke="var(--color-divider)"
            strokeDasharray="0"
            fadeHorizontal={false}
            {...(baseline === undefined
              ? {}
              : { highlightRowValues: [baseline], highlightRowStroke: 'var(--color-text-faint)' })}
          />
          {series.map((line) => (
            <Line
              key={line.key}
              dataKey={line.key}
              stroke={line.color}
              curve={curveMonotoneX}
              fadeEdges={false}
              showMarkers={rows.length <= MARKED_UP_TO && series.length <= MARKED_LINES_UP_TO}
              {...(line.dashed === true ? { dashFromIndex: 0, dashArray: '6,4' } : {})}
            />
          ))}
          <YAxis numTicks={ROWS} formatValues={(values) => formatValues(values)} />
          <XAxis numTicks={Math.min(6, rows.length)} />
          <ChartTooltip
            rows={rowsFor}
            showDatePill={false}
            formatTitle={byTime ? formatMoment : formatDay}
          />
        </LineChart>
      </div>
    </ChartRoot>
  );
}

/** A day, as the pointer names it on a chart of days: `Sat 20 Dec`. */
function formatDay(day: Date): string {
  return weekdayDateFmt.format(day);
}
