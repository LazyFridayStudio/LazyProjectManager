import {
  changeOver,
  describeMetricFigure,
  describeMetricSource,
  figureNeedsSteamKey,
  figuresOf,
  headlineFigureOf,
  isBoardSource,
  readingDayOf,
  seriesOf,
  shiftDay,
  type FigurePoint,
  type MetricFigure,
  type MetricReading,
  type MetricSummary,
} from '@lpm/shared';
import { Link } from '@tanstack/react-router';
import { useMemo, useRef, useState } from 'react';

import { describeFailure } from '../../api/failure-messages.js';
import { joinClassNames } from '../../lib/join-class-names.js';
import {
  describeCardDays,
  figureColorOf,
  formatFigure,
} from '../../logic/metrics/format-figures.js';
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

/**
 * How far back the panel looks. One choice for everything on it — the chart,
 * every figure's line, and every change — so the window is said once, here,
 * rather than beside each number. All is every day there is.
 */
const RANGES = [
  { id: 'week', label: '7 days', days: 7 },
  { id: 'month', label: '30 days', days: 30 },
  { id: 'quarter', label: '90 days', days: 90 },
  { id: 'everything', label: 'All', days: null },
] as const;

type RangeId = (typeof RANGES)[number]['id'];

/** Further back than any history: a change over everything is from the first reading. */
const EVERY_DAY = 36_500;

export interface MetricDialogProps {
  readonly slug: string;
  readonly metric: MetricSummary;
  readonly canManage: boolean;
  readonly hasSteamKey: boolean;
  readonly onClose: () => void;
}

/**
 * A block, opened: the figure picked, big, with its chart, every other figure
 * under it as a tile that picks it instead, and — for a measure of the board —
 * the cards behind the number, each a link to itself.
 *
 * Its whole history is asked for here and nowhere else — the tab only ever
 * needs a month of one figure per tile.
 */
export function MetricDialog({
  slug,
  metric,
  canManage,
  hasSteamKey,
  onClose,
}: MetricDialogProps): React.JSX.Element {
  const dialog = useModalDialog(onClose);

  return (
    <dialog {...dialog.dialogProps} className={styles.dialog} aria-label={metric.title}>
      <div className={styles.body}>
        <Heading slug={slug} metric={metric} canManage={canManage} onClose={dialog.close} />

        {metric.lastFailure !== null && (
          <p className={styles.failure} role="status">
            {metric.lastFailure.reason}
          </p>
        )}

        <History metric={metric} hasSteamKey={hasSteamKey} />
        <Cards slug={slug} metric={metric} />
        <Footer metric={metric} />
      </div>
    </dialog>
  );
}

/**
 * The picture, the name, where it comes from — which is the link there — and
 * the two things done to the panel itself: taking the block off the tab, and
 * closing.
 *
 * Side by side in the corner, as an opened asset has them, with the red one
 * first so the close button is always in the same place.
 */
function Heading({
  slug,
  metric,
  canManage,
  onClose,
}: {
  slug: string;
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
        <Source slug={slug} metric={metric} />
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
 * Where the numbers come from, as the link there: the item on Steam, or the
 * board a measure is of. One line rather than a name and a separate "open"
 * link saying the same thing twice.
 */
function Source({ slug, metric }: { slug: string; metric: MetricSummary }): React.JSX.Element {
  if (metric.url !== null) {
    return (
      <a className={styles.source} href={metric.url} target="_blank" rel="noreferrer noopener">
        {describeMetricSource(metric.source)} ↗
      </a>
    );
  }

  return (
    <Link
      className={styles.source}
      to="/p/$slug/tasks"
      params={{ slug }}
      search={metric.boardId === null ? {} : { board: metric.boardId }}
    >
      {metric.scope ?? 'Board'}
    </Link>
  );
}

/**
 * Taking it off the tab, for whoever may.
 *
 * Red, because it takes something away, and a bin because that is where it
 * goes. Asked first, and the question says the readings go with it and wait in
 * the bin: the history is the one part nobody can get back.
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
  const name = metric.scope === null ? metric.title : `${metric.title} (${metric.scope})`;

  return (
    <Button
      tone="stop"
      aria-label="Stop tracking"
      title="Stop tracking"
      busy={remove.isPending}
      onClick={() => {
        void (async () => {
          const said = await display.askToConfirm({
            question: `Stop tracking ${name}?`,
            consequence: 'It goes to the bin with its history, for a week.',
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

/** When it started and how fresh it is, quietly, at the foot rather than in the heading. */
function Footer({ metric }: { metric: MetricSummary }): React.JSX.Element {
  return (
    <p className={styles.footer}>
      <span>Tracked since {formatInstantDate(metric.trackedAt)}</span>
      {isBoardSource(metric.source) ? (
        <span>Counted live</span>
      ) : (
        metric.readAt !== null && <span>Read {formatTimeAgo(metric.readAt)}</span>
      )}
    </p>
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

/** One range, as every part of the panel reads it. */
interface Window {
  readonly readings: readonly MetricReading[];
  readonly today: string;
  /** How far back, or null for every day there is. */
  readonly days: number | null;
}

function changeIn(window: Window, figure: MetricFigure): ReturnType<typeof changeOver> {
  return changeOver({
    readings: window.readings,
    figure,
    days: window.days ?? EVERY_DAY,
    today: window.today,
  });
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
  const window: Window = {
    readings,
    today: readingDayOf(new Date()),
    days: RANGES.find((each) => each.id === range)?.days ?? null,
  };
  const shown = figuresOf(metric.source).filter(
    (figure) => !waitsForAKey(figure, metric.figures[figure], hasSteamKey),
  );

  return (
    <>
      <Ranges range={range} onRange={setRange} />

      <PickedFigure ref={picture} window={window} figure={picked} value={metric.figures[picked]} />

      {/* One figure is the one above: a tile repeating it would be the same number twice. */}
      {shown.length > 1 && (
        <div className={styles.figures} role="group" aria-label="Figures">
          {shown.map((figure) => (
            <FigureButton
              key={figure}
              figure={figure}
              value={metric.figures[figure]}
              window={window}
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
      )}
    </>
  );
}

/** How far back, as one control in parts rather than a row of buttons. */
function Ranges({
  range,
  onRange,
}: {
  range: RangeId;
  onRange: (range: RangeId) => void;
}): React.JSX.Element {
  return (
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
  );
}

/**
 * Why there is no line yet, in a few words: a first day, when the line starts,
 * or a range with fewer than two days in it.
 */
function describeWaiting(series: readonly FigurePoint[]): string {
  if (series.length === 0) {
    return 'No readings yet';
  }

  return series.length === 1 ? 'Day 1' : 'Not enough readings in this range';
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

/** A figure's colour, set on an element for everything inside it to read. */
function inColor(figure: MetricFigure): React.CSSProperties {
  return { '--figure': figureColorOf(figure) } as React.CSSProperties;
}

/**
 * One figure, as a tile that charts it: its mark, its count and how far that
 * moved, and its line, all in its own colour. Picked, it is outlined in that
 * colour rather than filled, so the tile still reads.
 */
function FigureButton({
  figure,
  value,
  window,
  isPicked,
  onPick,
}: {
  figure: MetricFigure;
  value: number | undefined;
  window: Window;
  isPicked: boolean;
  onPick: () => void;
}): React.JSX.Element {
  return (
    <button
      type="button"
      className={joinClassNames(styles.figure, isPicked && styles.figurePicked)}
      style={inColor(figure)}
      aria-pressed={isPicked}
      onClick={onPick}
    >
      <span className={styles.figureTop}>
        <FigureMark figure={figure} size="small" />
        <span className={styles.figureLabel}>{describeMetricFigure(figure)}</span>
      </span>
      <span className={styles.valueRow}>
        <span className={styles.figureValue}>{formatFigure(value)}</span>
        <ChangePill
          change={changeIn(window, figure)}
          figure={figure}
          days={window.days ?? EVERY_DAY}
        />
      </span>
      <Sparkline
        points={lastDaysOf(seriesOf(window.readings, figure), window.days, window.today)}
        className={styles.figureLine}
      />
    </button>
  );
}

/** The picked figure, big, with how far it moved over the range beside it, and its chart. */
function PickedFigure({
  ref,
  window,
  figure,
  value,
}: {
  ref: React.Ref<HTMLElement>;
  window: Window;
  figure: MetricFigure;
  value: number | undefined;
}): React.JSX.Element {
  const label = describeMetricFigure(figure);
  const series = useMemo(() => seriesOf(window.readings, figure), [window.readings, figure]);
  const points = useMemo(
    () => lastDaysOf(series, window.days, window.today),
    [series, window.days, window.today],
  );

  return (
    <section
      ref={ref}
      className={styles.picked}
      style={inColor(figure)}
      aria-label={`${label} over time`}
    >
      <div className={styles.pickedHead}>
        <FigureMark figure={figure} size="large" />
        <div className={styles.pickedFigure}>
          <h3 className={styles.pickedLabel}>{label}</h3>
          <div className={styles.valueRow}>
            <span className={styles.pickedValue}>{formatFigure(value)}</span>
            <ChangePill
              change={changeIn(window, figure)}
              figure={figure}
              days={window.days ?? EVERY_DAY}
            />
          </div>
        </div>
      </div>

      {points.length >= 2 ? (
        // A chart of its own per figure: subscribers and likes share no scale,
        // so sliding one line into the other would only show the axis moving.
        <FigureChart key={figure} points={points} label={label} color={figureColorOf(figure)} />
      ) : (
        <div className={styles.waiting}>
          <Sparkline points={points} className={styles.waitingLine} />
          <p className={styles.waitingNote}>{describeWaiting(series)}</p>
        </div>
      )}
    </section>
  );
}

/**
 * The cards behind a board measure's number, the one it is about first, each
 * a link that opens it on the board.
 *
 * Nothing for a measure that is only a count, nor for a reader who may not
 * open cards: the server sends none.
 */
function Cards({
  slug,
  metric,
}: {
  slug: string;
  metric: MetricSummary;
}): React.JSX.Element | null {
  if (metric.cards.length === 0) {
    return null;
  }

  return (
    <ul className={styles.cards} aria-label="Cards">
      {metric.cards.map((card) => {
        const days = describeCardDays(metric.source, card.days);

        return (
          <li key={card.id}>
            <Link
              className={styles.cardLink}
              to="/p/$slug/tasks"
              params={{ slug }}
              search={
                metric.boardId === null
                  ? { card: card.id }
                  : { card: card.id, board: metric.boardId }
              }
            >
              <span className={styles.cardKey}>{card.key}</span>
              <span className={styles.cardTitle}>{card.title}</span>
              {days !== null && <span className={styles.cardDays}>{days}</span>}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
