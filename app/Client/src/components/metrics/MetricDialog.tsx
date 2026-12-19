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
  type MetricFigure,
  type MetricReading,
  type MetricSummary,
} from '@lpm/shared';
import { useMemo, useState } from 'react';

import { describeFailure } from '../../api/failure-messages.js';
import { joinClassNames } from '../../lib/join-class-names.js';
import {
  describeWindow,
  formatChange,
  formatFigure,
  toneOfChange,
} from '../../logic/metrics/format-figures.js';
import { useMetricHistory, useRemoveMetric } from '../../logic/metrics/use-metrics.js';
import { formatInstantDate, formatTimeAgo } from '../../logic/projects/format-project-values.js';
import { FigureChart } from '../charts/FigureLine.js';
import {
  Button,
  ButtonIcon,
  CloseIcon,
  Loading,
  TrashIcon,
  useDisplay,
  useModalDialog,
} from '../ui/index.js';
import styles from './MetricDialog.module.css';

/** How far back the chart reaches. Everything is every day there is. */
const RANGES = [
  { id: 'month', label: '30 days', days: 30 },
  { id: 'quarter', label: '90 days', days: 90 },
  { id: 'everything', label: 'Everything', days: null },
] as const;

type RangeId = (typeof RANGES)[number]['id'];

export interface MetricDialogProps {
  readonly metric: MetricSummary;
  readonly canManage: boolean;
  readonly hasSteamKey: boolean;
  readonly onClose: () => void;
}

/**
 * A tracked item, opened: every figure it has, and a chart of the one picked.
 *
 * The figures are the buttons that pick the chart, as they are in the app this
 * was asked for after: a tile per number, the picked one lit, and its line
 * underneath. Its whole history is asked for here and nowhere else — the tab
 * only ever needs a month of one figure per tile.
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
        <Heading metric={metric} onClose={dialog.close} />

        {metric.lastFailure !== null && (
          <p className={styles.failure} role="status">
            Not read since {formatTimeAgo(metric.lastFailure.at)}: {metric.lastFailure.reason}
          </p>
        )}

        <History metric={metric} hasSteamKey={hasSteamKey} />

        <Footing metric={metric} canManage={canManage} onRemoved={dialog.close} />
      </div>
    </dialog>
  );
}

function Heading({
  metric,
  onClose,
}: {
  metric: MetricSummary;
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

      <button
        type="button"
        className={styles.close}
        aria-label="Close"
        title="Close"
        onClick={onClose}
      >
        <CloseIcon />
      </button>
    </div>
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
  const today = readingDayOf(new Date());

  return (
    <>
      <div className={styles.figures} role="group" aria-label="Figures">
        {figuresOf(metric.source).map((figure) => (
          <FigureButton
            key={figure}
            figure={figure}
            value={metric.figures[figure]}
            change={changeOver({ readings, figure, days: 7, today })}
            isPicked={figure === picked}
            hasSteamKey={hasSteamKey}
            onPick={() => {
              setPicked(figure);
            }}
          />
        ))}
      </div>

      <PickedFigure
        readings={readings}
        figure={picked}
        range={range}
        today={today}
        onRange={setRange}
      />
    </>
  );
}

/**
 * One figure, as a button that charts it.
 *
 * A figure only a key would give, on a project without one, says so rather
 * than showing a dash: a dash reads as Steam having nothing to say, and the
 * truth is nobody asked.
 */
function FigureButton({
  figure,
  value,
  change,
  isPicked,
  hasSteamKey,
  onPick,
}: {
  figure: MetricFigure;
  value: number | undefined;
  change: ReturnType<typeof changeOver>;
  isPicked: boolean;
  hasSteamKey: boolean;
  onPick: () => void;
}): React.JSX.Element {
  const waitsForAKey = value === undefined && figureNeedsSteamKey(figure) && !hasSteamKey;

  return (
    <button
      type="button"
      className={joinClassNames(styles.figure, isPicked && styles.figurePicked)}
      aria-pressed={isPicked}
      onClick={onPick}
    >
      <span className={styles.figureLabel}>{describeMetricFigure(figure)}</span>
      <span className={styles.figureValue}>{waitsForAKey ? '—' : formatFigure(value)}</span>
      {waitsForAKey ? (
        <span className={styles.figureNote}>needs a Steam key</span>
      ) : (
        change !== null && (
          <span className={styles.figureNote} data-tone={toneOfChange(change.change)}>
            {formatChange(change.change)} {describeWindow(change, 7)}
          </span>
        )
      )}
    </button>
  );
}

function PickedFigure({
  readings,
  figure,
  range,
  today,
  onRange,
}: {
  readings: readonly MetricReading[];
  figure: MetricFigure;
  range: RangeId;
  today: string;
  onRange: (range: RangeId) => void;
}): React.JSX.Element {
  const label = describeMetricFigure(figure);
  const points = useMemo(() => {
    const days = RANGES.find((each) => each.id === range)?.days ?? null;
    const series = seriesOf(readings, figure);

    return days === null ? series : series.filter((point) => point.day >= shiftDay(today, -days));
  }, [readings, figure, range, today]);
  const month = changeOver({ readings, figure, days: 30, today });

  return (
    <section className={styles.chart} aria-label={`${label} over time`}>
      <div className={styles.chartHead}>
        <h3 className={styles.chartTitle}>{label}</h3>
        {month !== null && (
          <span className={styles.chartMeta} data-tone={toneOfChange(month.change)}>
            {formatChange(month.change)} {describeWindow(month, 30)}
          </span>
        )}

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
      </div>

      {points.length >= 2 ? (
        <FigureChart points={points} label={label} />
      ) : (
        <p className={styles.empty}>
          {points.length === 0
            ? `No reading has had ${label.toLowerCase()} in it yet.`
            : 'The line starts once it has been read on two days. Steam keeps no history, so it begins the day tracking did.'}
        </p>
      )}
    </section>
  );
}

/**
 * Taking it off the tab, for whoever may.
 *
 * Red, because it takes something away. Asked first, and the question says the
 * readings go with it and wait in the bin: the history is the one part nobody
 * can get back from Steam.
 */
function Footing({
  metric,
  canManage,
  onRemoved,
}: {
  metric: MetricSummary;
  canManage: boolean;
  onRemoved: () => void;
}): React.JSX.Element | null {
  const remove = useRemoveMetric();
  const display = useDisplay();

  if (!canManage) {
    return null;
  }

  return (
    <div className={styles.footing}>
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
          <TrashIcon />
        </ButtonIcon>
        Stop tracking
      </Button>
    </div>
  );
}
