import {
  describeMetricFigure,
  figureNeedsSteamKey,
  figuresOf,
  headlineFigureOf,
  isBoardSource,
  type MetricFigure,
  type MetricSummary,
} from '@lpm/shared';
import { useMemo, useRef, useState } from 'react';

import { joinClassNames } from '../../lib/join-class-names.js';
import {
  figureColorOf,
  formatAxisValues,
  formatFigure,
  formatPercent,
  formatPercentAxis,
  hueOf,
} from '../../logic/metrics/format-figures.js';
import {
  changeIn,
  combine,
  pointsIn,
  type Combined,
  type FigureHistory,
  type MetricRange,
} from '../../logic/metrics/metric-ranges.js';
import { FigureChart, type ChartRow, type ChartSeries } from '../charts/FigureLine.js';
import { Sparkline } from '../charts/Sparkline.js';
import { useEnters } from '../ui/index.js';
import { prefersLessMotion } from '../ui/motion.js';
import { ChangePill } from './ChangePill.js';
import { CountedNumber } from './CountedNumber.js';
import { FigureMark } from './FigureIcon.js';
import styles from './MetricDialog.module.css';
import { Segmented } from './Segmented.js';

/** One figure at a time, or every figure on one chart. */
type Mode = 'single' | 'combined';

const MODES = [
  { id: 'single', label: 'Single', title: 'One figure at a time' },
  { id: 'combined', label: 'Combined', title: 'Every figure on one chart' },
] as const;

/**
 * The figures of an opened block over the range picked in its heading: a
 * chart at the top, and a tile per figure under it.
 *
 * Single, the chart is one figure, big, and a tile picks which. Combined, it is
 * every figure at once, and a tile takes its line off the chart or puts it
 * back.
 */
export function MetricFigures({
  metric,
  history,
  range,
  hasSteamKey,
}: {
  metric: MetricSummary;
  history: FigureHistory;
  range: MetricRange;
  hasSteamKey: boolean;
}): React.JSX.Element {
  const [picked, setPicked] = useState<MetricFigure>(headlineFigureOf(metric.source));
  const [mode, setMode] = useState<Mode>('single');
  const [hidden, setHidden] = useState<ReadonlySet<MetricFigure>>(new Set());
  const picture = useRef<HTMLElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const shown = figuresOf(metric.source).filter(
    (figure) => !waitsForAKey(figure, metric.figures[figure], hasSteamKey),
  );
  const canCombine = shown.length > 1;
  // A few hundred points at most, so worked out on each draw rather than kept.
  const combined =
    mode === 'combined' && canCombine
      ? combine({
          history,
          range,
          figures: shown.filter((figure) => !hidden.has(figure)),
          percent: !isBoardSource(metric.source),
        })
      : null;
  const modeSwitch = canCombine ? (
    <Segmented label="Chart" options={MODES} value={mode} onChange={setMode} />
  ) : null;

  // As the panel opens: the number counts, and the tiles under it rise in turn.
  useEnters(root, { self: false });

  const onTile = (figure: MetricFigure): void => {
    if (combined !== null) {
      setHidden((before) => toggled(before, figure, shown));
      return;
    }

    setPicked(figure);
    // Below the chart it changes, so on a short screen the chart may be
    // scrolled away: bring it back to show what was picked.
    picture.current?.scrollIntoView({
      block: 'nearest',
      behavior: prefersLessMotion() ? 'auto' : 'smooth',
    });
  };

  return (
    <div ref={root} className={styles.figuresRoot}>
      {combined === null ? (
        <PickedFigure
          ref={picture}
          history={history}
          range={range}
          figure={picked}
          value={metric.figures[picked]}
          modeSwitch={modeSwitch}
        />
      ) : (
        <CombinedFigures
          ref={picture}
          combined={combined}
          range={range}
          percent={!isBoardSource(metric.source)}
          modeSwitch={modeSwitch}
        />
      )}

      {/* One figure is the one above: a tile repeating it would be the same number twice. */}
      {canCombine && (
        <div className={styles.figures} role="group" aria-label="Figures">
          {shown.map((figure) => (
            <FigureButton
              key={figure}
              figure={figure}
              value={metric.figures[figure]}
              history={history}
              range={range}
              isPicked={combined === null ? figure === picked : combined.figures.includes(figure)}
              isLeftOut={combined?.leftOut.includes(figure) ?? false}
              isCombined={combined !== null}
              onPick={() => {
                onTile(figure);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** The set with this figure taken out, or put back; never the last one out, which leaves no chart. */
function toggled(
  hidden: ReadonlySet<MetricFigure>,
  figure: MetricFigure,
  shown: readonly MetricFigure[],
): ReadonlySet<MetricFigure> {
  const next = new Set(hidden);

  if (next.has(figure)) {
    next.delete(figure);
  } else if (shown.some((each) => each !== figure && !next.has(each))) {
    next.add(figure);
  }

  return next;
}

/**
 * A figure only a key would give, on a project without one.
 *
 * Left off the panel rather than shown as a dash with a note under it: four
 * tiles saying the same thing is a wall of words, and the project's settings
 * are where a key is added.
 */
function waitsForAKey(
  figure: MetricFigure,
  value: number | undefined,
  hasSteamKey: boolean,
): boolean {
  return value === undefined && figureNeedsSteamKey(figure) && !hasSteamKey;
}

/** A figure's colour, set on an element for everything inside it to read. */
function inColor(figure: MetricFigure): React.CSSProperties {
  return { '--figure': figureColorOf(figure) } as React.CSSProperties;
}

/** Why there is no line yet, in a few words. */
function describeWaiting(count: number): string {
  return count === 0 ? 'No readings in this range yet' : 'One reading so far';
}

/** The picked figure, big, with how far it moved over the range beside it, and its chart. */
function PickedFigure({
  ref,
  history,
  range,
  figure,
  value,
  modeSwitch,
}: {
  ref: React.Ref<HTMLElement>;
  history: FigureHistory;
  range: MetricRange;
  figure: MetricFigure;
  value: number | undefined;
  modeSwitch: React.ReactNode;
}): React.JSX.Element {
  const label = describeMetricFigure(figure);
  const points = useMemo(() => pointsIn(history, range, figure), [history, range, figure]);
  const rows: ChartRow[] = points.map((point) => ({
    at: point.at,
    values: { [figure]: point.value },
  }));

  return (
    <section ref={ref} className={styles.picked} style={inColor(figure)} aria-label={label}>
      <div className={styles.pickedHead}>
        <FigureMark figure={figure} size="large" />
        <div className={styles.pickedFigure}>
          <h3 className={styles.pickedLabel}>{label}</h3>
          <div className={styles.valueRow}>
            <CountedNumber className={styles.pickedValue} text={formatFigure(value)} />
            <ChangePill
              change={changeIn(history, range, figure)}
              figure={figure}
              span={range.span}
            />
          </div>
        </div>
        {modeSwitch}
      </div>

      {rows.length >= 2 ? (
        // A chart of its own per figure and range: subscribers and likes share
        // no scale, so sliding one line into the other would only move the axis.
        <FigureChart
          key={`${figure}-${range.id}`}
          rows={rows}
          series={[{ key: figure, label, color: figureColorOf(figure) }]}
          byTime={range.kind === 'minutes'}
          formatValues={formatAxisValues}
          describeValue={(row, key) => formatFigure(row.values[key])}
          description={`${label}, ${range.title.toLowerCase()}: ${describeEnds(rows, figure)}`}
        />
      ) : (
        <Waiting points={points.length} />
      )}
    </section>
  );
}

/** As tall as the chart it stands in for, so picking a figure does not jump the panel. */
function Waiting({ points }: { points: number }): React.JSX.Element {
  return (
    <div className={styles.waiting}>
      <p className={styles.waitingNote}>{describeWaiting(points)}</p>
    </div>
  );
}

/** `28,000 to 28,953`: where a line starts and ends, for somebody who cannot see it. */
function describeEnds(rows: readonly ChartRow[], key: string): string {
  return `${formatFigure(rows[0]?.values[key])} to ${formatFigure(rows.at(-1)?.values[key])}`;
}

/**
 * Every figure on one chart, each in its own colour, with a key to them over
 * it. A figure that shares its colour with one already drawn — the two
 * favourites — is dashed, so the two lines are never told apart by colour
 * alone.
 */
function CombinedFigures({
  ref,
  combined,
  range,
  percent,
  modeSwitch,
}: {
  ref: React.Ref<HTMLElement>;
  combined: Combined;
  range: MetricRange;
  percent: boolean;
  modeSwitch: React.ReactNode;
}): React.JSX.Element {
  const series = seriesOf(combined.figures);
  const rows: ChartRow[] = combined.rows.map((row) => ({ at: row.at, values: row.drawn }));

  return (
    <section ref={ref} className={styles.picked} aria-label="All figures">
      <div className={styles.pickedHead}>
        <div className={styles.pickedFigure}>
          <h3 className={styles.pickedLabel}>
            {percent ? 'All figures · % change' : 'All figures'}
          </h3>
          <Legend series={series} />
        </div>
        {modeSwitch}
      </div>

      {rows.length >= 2 ? (
        <FigureChart
          key={`combined-${range.id}-${combined.figures.join()}`}
          rows={rows}
          series={series}
          byTime={range.kind === 'minutes'}
          formatValues={percent ? formatPercentAxis : formatAxisValues}
          describeValue={(row, key) => {
            const read = combined.rows.find((each) => each.at === row.at)?.read[key];

            return percent
              ? `${formatFigure(read)} · ${formatPercent(row.values[key] ?? 0)}`
              : formatFigure(read);
          }}
          baseline={percent ? 0 : undefined}
          description={`${series.map((line) => line.label).join(', ')}, ${range.title.toLowerCase()}`}
        />
      ) : (
        <Waiting points={rows.length} />
      )}
    </section>
  );
}

/** A line per figure, in its colour, dashed where an earlier one has that colour already. */
function seriesOf(figures: readonly MetricFigure[]): ChartSeries[] {
  return figures.map((figure, index) => ({
    key: figure,
    label: describeMetricFigure(figure),
    color: figureColorOf(figure),
    dashed: figures.slice(0, index).some((earlier) => hueOf(earlier) === hueOf(figure)),
  }));
}

/** Which line is which: a short stroke of each, as it is drawn, and its name. */
function Legend({ series }: { series: readonly ChartSeries[] }): React.JSX.Element {
  return (
    <ul className={styles.legend} aria-label="Key">
      {series.map((line) => (
        <li key={line.key} className={styles.legendItem}>
          <span
            className={styles.legendSwatch}
            data-dashed={line.dashed === true}
            style={{ '--figure': line.color } as React.CSSProperties}
          />
          {line.label}
        </li>
      ))}
    </ul>
  );
}

/** What pressing a tile does, under the pointer, on the combined chart only: a picked tile says nothing new. */
function describeTile(tile: {
  isLeftOut: boolean;
  isCombined: boolean;
  isPicked: boolean;
}): string | undefined {
  if (tile.isLeftOut) {
    return 'At 0 when the range opens, so it has no % change to draw';
  }

  if (!tile.isCombined) {
    return undefined;
  }

  return tile.isPicked ? 'Take off the chart' : 'Put on the chart';
}

/**
 * One figure, as a tile: its mark, its count and how far that moved, and its
 * line, all in its own colour. Picked — or on the combined chart — it is
 * outlined in that colour rather than filled, so the tile still reads.
 */
function FigureButton({
  figure,
  value,
  history,
  range,
  isPicked,
  isLeftOut,
  isCombined,
  onPick,
}: {
  figure: MetricFigure;
  value: number | undefined;
  history: FigureHistory;
  range: MetricRange;
  isPicked: boolean;
  /** On the combined chart's list but not drawn: nought when the range opens has no percentage. */
  isLeftOut: boolean;
  /** Pressing it takes its line off the combined chart, or puts it back, rather than picking it. */
  isCombined: boolean;
  onPick: () => void;
}): React.JSX.Element {
  return (
    <button
      type="button"
      className={joinClassNames(
        styles.figure,
        isPicked && styles.figurePicked,
        isLeftOut && styles.figureLeftOut,
      )}
      style={inColor(figure)}
      aria-pressed={isPicked}
      title={describeTile({ isLeftOut, isCombined, isPicked })}
      onClick={onPick}
      data-enter="rise"
    >
      <span className={styles.figureTop}>
        <FigureMark figure={figure} size="small" />
        <span className={styles.figureLabel}>{describeMetricFigure(figure)}</span>
      </span>
      <span className={styles.valueRow}>
        <CountedNumber className={styles.figureValue} text={formatFigure(value)} />
        <ChangePill change={changeIn(history, range, figure)} figure={figure} span={range.span} />
      </span>
      <Sparkline
        points={pointsIn(history, range, figure)}
        className={styles.figureLine}
        drawKey={range.id}
      />
    </button>
  );
}
