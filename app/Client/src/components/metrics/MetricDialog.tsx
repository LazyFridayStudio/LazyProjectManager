import {
  changeOver,
  describeMetricFigure,
  describeMetricSource,
  figureNeedsSteamKey,
  figuresOf,
  headlineFigureOf,
  readingDayOf,
  seriesOf,
  shiftDay,
  type FigurePoint,
  type MetricFigure,
  type MetricReading,
  type MetricSummary,
} from '@lpm/shared';
import { useMemo, useRef, useState } from 'react';

import { describeFailure } from '../../api/failure-messages.js';
import { joinClassNames } from '../../lib/join-class-names.js';
import { familyOf, formatFigure } from '../../logic/metrics/format-figures.js';
import { useMetricHistory, useRemoveMetric } from '../../logic/metrics/use-metrics.js';
import { formatInstantDate, formatTimeAgo } from '../../logic/projects/format-project-values.js';
import { FigureChart } from '../charts/FigureLine.js';
import { Sparkline } from '../charts/Sparkline.js';
import {
  Button,
  ButtonIcon,
  CloseIcon,
  Loading,
  TrashIcon,
  useDisplay,
  useModalDialog,
} from '../ui/index.js';
import { prefersLessMotion } from '../ui/motion.js';
import { ChangePill } from './ChangePill.js';
import { FigureMark } from './FigureIcon.js';
import styles from './MetricDialog.module.css';

/** How far back the chart reaches. Everything is every day there is. */
const RANGES = [
  { id: 'month', label: '30 days', days: 30 },
  { id: 'quarter', label: '90 days', days: 90 },
  { id: 'everything', label: 'Everything', days: null },
] as const;

type RangeId = (typeof RANGES)[number]['id'];

/** How far back each figure's own small line reaches. */
const LINE_DAYS = 30;

/** The colour a family's chart is drawn in, the same as its marks. */
const FAMILY_LINE = {
  audience: 'var(--color-accent)',
  reception: 'var(--color-secondary)',
} as const;

export interface MetricDialogProps {
  readonly metric: MetricSummary;
  readonly canManage: boolean;
  readonly hasSteamKey: boolean;
  readonly onClose: () => void;
}

/**
 * A tracked item, opened: the figure picked, big, with its chart, and every
 * other figure under it as a tile that picks it instead.
 *
 * Its whole history is asked for here and nowhere else — the tab only ever
 * needs a month of one figure per tile.
 */
export function MetricDialog({
  metric,
  canManage,
  hasSteamKey,
  onClose,
}: MetricDialogProps): React.JSX.Element {
  const dialog = useModalDialog(onClose);

  return (
    <dialog {...dialog.dialogProps} className={styles.dialog} aria-label={metric.title}>
      <div className={styles.body}>
        <Heading metric={metric} canManage={canManage} onClose={dialog.close} />

        {metric.lastFailure !== null && (
          <p className={styles.failure} role="status">
            Not read since {formatTimeAgo(metric.lastFailure.at)}: {metric.lastFailure.reason}
          </p>
        )}

        <History metric={metric} hasSteamKey={hasSteamKey} />
      </div>
    </dialog>
  );
}

/**
 * The picture, the name, where it lives, and the two things done to the panel
 * itself: taking the item off the tab, and closing.
 *
 * Side by side in the corner, as an opened asset has them, with the red one
 * first so the close button is always in the same place.
 */
function Heading({
  metric,
  canManage,
  onClose,
}: {
  metric: MetricSummary;
  canManage: boolean;
  onClose: () => void;
}): React.JSX.Element {
  return (
    <div className={styles.heading}>
      {metric.pictureUrl !== null && (
        <img
          className={styles.picture}
          src={metric.pictureUrl}
          alt=""
          referrerPolicy="no-referrer"
        />
      )}

      <div className={styles.names}>
        <h2 className={styles.title}>{metric.title}</h2>
        <span className={styles.facts}>
          <span>{describeMetricSource(metric.source)}</span>
          <span>tracked since {formatInstantDate(metric.trackedAt)}</span>
          {metric.readAt !== null && <span>read {formatTimeAgo(metric.readAt)}</span>}
        </span>
        <a className={styles.onward} href={metric.url} target="_blank" rel="noreferrer noopener">
          Open on Steam ↗
        </a>
      </div>

      <div className={styles.headActions}>
        {canManage && <StopTracking metric={metric} onRemoved={onClose} />}
        <Button aria-label="Close" title="Close" onClick={onClose}>
          <ButtonIcon>
            <CloseIcon size={14} />
          </ButtonIcon>
        </Button>
      </div>
    </div>
  );
}

/**
 * Taking it off the tab, for whoever may.
 *
 * Red, because it takes something away, and a bin because that is where it
 * goes. Asked first, and the question says the readings go with it and wait in
 * the bin: the history is the one part nobody can get back from Steam.
 */
function StopTracking({
  metric,
  onRemoved,
}: {
  metric: MetricSummary;
  onRemoved: () => void;
}): React.JSX.Element {
  const remove = useRemoveMetric();
  const display = useDisplay();

  return (
    <Button
      tone="stop"
      aria-label="Stop tracking"
      title="Stop tracking"
      busy={remove.isPending}
      onClick={() => {
        void (async () => {
          const said = await display.askToConfirm({
            question: `Stop tracking ${metric.title}?`,
            consequence:
              'It comes off the Metrics tab with every reading it has. It waits in the bin for a week, and putting it back brings the history with it.',
            confirmLabel: 'Stop tracking',
          });

          if (!said) return;

          remove.mutate(
            { metricId: metric.id },
            {
              onSuccess: onRemoved,
              onError: (error) => {
                display.showError(describeFailure(error));
              },
            },
          );
        })();
      }}
    >
      <ButtonIcon>
        <TrashIcon size={14} />
      </ButtonIcon>
    </Button>
  );
}

/** The figures and the chart, which wait for the whole history together. */
function History({
  metric,
  hasSteamKey,
}: {
  metric: MetricSummary;
  hasSteamKey: boolean;
}): React.JSX.Element {
  const history = useMetricHistory(metric.id);

  if (history.isPending) {
    return <Loading what="Reading its history" />;
  }

  if (history.isError) {
    return (
      <p className={styles.problem} role="alert">
        {describeFailure(history.error)}
      </p>
    );
  }

  return <Figures metric={metric} readings={history.data.readings} hasSteamKey={hasSteamKey} />;
}

function Figures({
  metric,
  readings,
  hasSteamKey,
}: {
  metric: MetricSummary;
  readings: readonly MetricReading[];
  hasSteamKey: boolean;
}): React.JSX.Element {
  const [picked, setPicked] = useState<MetricFigure>(headlineFigureOf(metric.source));
  const [range, setRange] = useState<RangeId>('month');
  const picture = useRef<HTMLElement>(null);
  const today = readingDayOf(new Date());
  const shown = figuresOf(metric.source).filter(
    (figure) => !waitsForAKey(figure, metric.figures[figure], hasSteamKey),
  );

  return (
    <>
      <PickedFigure
        ref={picture}
        readings={readings}
        figure={picked}
        value={metric.figures[picked]}
        range={range}
        today={today}
        onRange={setRange}
      />

      <div className={styles.figures} role="group" aria-label="Figures">
        {shown.map((figure) => (
          <FigureButton
            key={figure}
            figure={figure}
            value={metric.figures[figure]}
            change={changeOver({ readings, figure, days: 7, today })}
            line={lastDaysOf(seriesOf(readings, figure), LINE_DAYS, today)}
            isPicked={figure === picked}
            onPick={() => {
              setPicked(figure);
              // Below the chart it changes, so on a short screen the chart may
              // be scrolled away: bring it back to show what was picked.
              picture.current?.scrollIntoView({
                block: 'nearest',
                behavior: prefersLessMotion() ? 'auto' : 'smooth',
              });
            }}
          />
        ))}
      </div>
    </>
  );
}

/**
 * Why there is no line yet, in a few words.
 *
 * A first day is the usual reason: Steam keeps no history, so the line starts
 * the day tracking did. A range with one day in it, of a longer history, is
 * the other — an item Steam would not answer for a month.
 */
function describeWaiting(
  points: readonly FigurePoint[],
  series: readonly FigurePoint[],
  label: string,
): string {
  if (series.length === 0) {
    return `Nothing read for ${label.toLowerCase()} yet`;
  }

  if (series.length === 1) {
    return 'Day 1 of tracking — the line grows a point a day';
  }

  return points.length === 0 ? 'Not read in this range' : 'Read once in this range';
}

/** The points of a series inside the last `days` days, or all of them for none. */
function lastDaysOf(
  series: readonly FigurePoint[],
  days: number | null,
  today: string,
): readonly FigurePoint[] {
  if (days === null) {
    return series;
  }

  const opens = shiftDay(today, -days);

  return series.filter((point) => point.day >= opens);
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

/** One figure, as a tile that charts it: its mark, its count, its week and its month. */
function FigureButton({
  figure,
  value,
  change,
  line,
  isPicked,
  onPick,
}: {
  figure: MetricFigure;
  value: number | undefined;
  change: ReturnType<typeof changeOver>;
  line: readonly FigurePoint[];
  isPicked: boolean;
  onPick: () => void;
}): React.JSX.Element {
  return (
    <button
      type="button"
      className={joinClassNames(styles.figure, isPicked && styles.figurePicked)}
      data-family={familyOf(figure)}
      aria-pressed={isPicked}
      onClick={onPick}
    >
      <span className={styles.figureTop}>
        <FigureMark figure={figure} size="small" />
        <span className={styles.figureLabel}>{describeMetricFigure(figure)}</span>
      </span>
      <span className={styles.figureValue}>{formatFigure(value)}</span>
      <ChangePill change={change} figure={figure} days={7} />
      <Sparkline points={line} className={styles.figureLine} />
    </button>
  );
}

/**
 * The picked figure, big, with how far it moved over a week and a month, and
 * its chart under it.
 */
function PickedFigure({
  ref,
  readings,
  figure,
  value,
  range,
  today,
  onRange,
}: {
  ref: React.Ref<HTMLElement>;
  readings: readonly MetricReading[];
  figure: MetricFigure;
  value: number | undefined;
  range: RangeId;
  today: string;
  onRange: (range: RangeId) => void;
}): React.JSX.Element {
  const label = describeMetricFigure(figure);
  const family = familyOf(figure);
  const series = useMemo(() => seriesOf(readings, figure), [readings, figure]);
  const points = useMemo(
    () => lastDaysOf(series, RANGES.find((each) => each.id === range)?.days ?? null, today),
    [series, range, today],
  );

  return (
    <section
      ref={ref}
      className={styles.picked}
      data-family={family}
      aria-label={`${label} over time`}
    >
      <div className={styles.pickedHead}>
        <FigureMark figure={figure} size="large" />
        <div className={styles.pickedFigure}>
          <h3 className={styles.pickedLabel}>{label}</h3>
          <span className={styles.pickedValue}>{formatFigure(value)}</span>
        </div>
        <div className={styles.pickedChanges}>
          <ChangePill
            change={changeOver({ readings, figure, days: 7, today })}
            figure={figure}
            days={7}
          />
          <ChangePill
            change={changeOver({ readings, figure, days: 30, today })}
            figure={figure}
            days={30}
          />
        </div>
      </div>

      <div className={styles.ranges} role="group" aria-label="How far back">
        {RANGES.map((each) => (
          <button
            key={each.id}
            type="button"
            className={joinClassNames(styles.range, each.id === range && styles.rangePicked)}
            aria-pressed={each.id === range}
            onClick={() => {
              onRange(each.id);
            }}
          >
            {each.label}
          </button>
        ))}
      </div>

      {points.length >= 2 ? (
        <FigureChart points={points} label={label} color={FAMILY_LINE[family]} />
      ) : (
        <div className={styles.waiting}>
          <Sparkline points={points} className={styles.waitingLine} />
          <p className={styles.waitingNote}>{describeWaiting(points, series, label)}</p>
        </div>
      )}
    </section>
  );
}
