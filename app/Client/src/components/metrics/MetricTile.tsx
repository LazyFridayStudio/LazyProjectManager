import {
  describeMetricFigure,
  headlineFigureOf,
  isBoardSource,
  type MetricCard,
  type MetricFigure,
  type MetricSummary,
} from '@lpm/shared';

import { joinClassNames } from '../../lib/join-class-names.js';
import {
  describeBoardUnit,
  describeCardDays,
  figureColorOf,
  formatCompact,
  formatFigure,
  TILE_SPAN,
} from '../../logic/metrics/format-figures.js';
import { dayPoint } from '../../logic/metrics/metric-ranges.js';
import { Sparkline } from '../charts/Sparkline.js';
import { ChangePill } from './ChangePill.js';
import { FigureMark } from './FigureIcon.js';
import styles from './MetricTile.module.css';

/**
 * The figures a Workshop tile shows under its line, the first three the
 * reading has.
 *
 * In the order somebody looks for them after the headline. Without a Steam key
 * there are no likes, and the lifetime count fills the gap rather than leaving
 * a hole in the row.
 */
const STRIP: readonly MetricFigure[] = [
  'favourites',
  'visitors',
  'likes',
  'lifetimeSubscribers',
  'comments',
];

const STRIP_LENGTH = 3;

/** The headline's colour, set on the tile for its line and its marks to read. */
function headlineColor(metric: MetricSummary): React.CSSProperties {
  return { '--figure': figureColorOf(headlineFigureOf(metric.source)) } as React.CSSProperties;
}

export interface MetricTileProps {
  readonly metric: MetricSummary;
  readonly onOpen: () => void;
}

/**
 * One block on the Metrics tab: a Workshop item, or a measure of the board.
 *
 * The whole tile is the button that opens it, because a card-sized target that
 * only answers on its title is how a grid of these comes to feel broken.
 */
export function MetricTile({ metric, onOpen }: MetricTileProps): React.JSX.Element {
  return isBoardSource(metric.source) ? (
    <BoardTile metric={metric} onOpen={onOpen} />
  ) : (
    <WorkshopTile metric={metric} onOpen={onOpen} />
  );
}

/**
 * A Workshop item: its picture with its name across the foot of it, its
 * subscribers and how far they moved, the shape of its month, three more
 * figures, and — once a key gives votes — how liked it is.
 */
function WorkshopTile({ metric, onOpen }: MetricTileProps): React.JSX.Element {
  const headline = headlineFigureOf(metric.source);

  return (
    <button
      type="button"
      className={styles.tile}
      style={headlineColor(metric)}
      aria-label={metric.title}
      onClick={onOpen}
    >
      <span className={styles.banner}>
        <Picture metric={metric} />
        <span className={styles.title}>{metric.title}</span>
      </span>

      <span className={styles.content}>
        <span className={styles.headline}>
          <FigureMark figure={headline} size="large" />
          <span className={styles.headlineText}>
            <span className={styles.valueRow}>
              <span className={styles.headlineValue}>{formatFigure(metric.figures[headline])}</span>
              <ChangePill change={metric.monthChange} figure={headline} span={TILE_SPAN} />
            </span>
            <span className={styles.headlineLabel}>{describeMetricFigure(headline)}</span>
          </span>
        </span>

        <MonthLine metric={metric} />
        <Strip metric={metric} />
        <Approval metric={metric} />
        <Failure metric={metric} />
      </span>
    </button>
  );
}

/**
 * A measure of the board: its name and what it covers, its number, and the
 * card it is mostly about. No picture — the mark says what it is.
 *
 * Open vs closed draws how much of the work is done, as a bar; the others draw
 * their month, which is what says whether a number is usual.
 */
function BoardTile({ metric, onOpen }: MetricTileProps): React.JSX.Element {
  const headline = headlineFigureOf(metric.source);
  const value = metric.figures[headline];
  const [first] = metric.cards;

  return (
    <button
      type="button"
      className={joinClassNames(styles.tile, styles.boardTile)}
      style={headlineColor(metric)}
      aria-label={metric.scope === null ? metric.title : `${metric.title}, ${metric.scope}`}
      onClick={onOpen}
    >
      <span className={styles.boardHead}>
        <FigureMark figure={headline} />
        <span className={styles.boardNames}>
          <span className={styles.boardTitle}>{metric.title}</span>
          {metric.scope !== null && <span className={styles.boardScope}>{metric.scope}</span>}
        </span>
      </span>

      <span className={styles.boardValue}>
        <span className={styles.headlineValue}>{formatFigure(value)}</span>
        <span className={styles.boardUnit}>{describeBoardUnit(metric.source, value)}</span>
        <ChangePill change={metric.monthChange} figure={headline} span={TILE_SPAN} />
      </span>

      {metric.source === 'boardOpenClosed' ? (
        <DoneBar metric={metric} />
      ) : (
        <MonthLine metric={metric} />
      )}

      {first !== undefined && <FirstCard metric={metric} card={first} />}
      <Failure metric={metric} />
    </button>
  );
}

/**
 * The item's preview, or a wash of the app's two hues where it would be.
 *
 * Not the name again: the name is already laid across the foot of the banner,
 * and a blank panel reads as a picture that failed to load.
 */
function Picture({ metric }: { metric: MetricSummary }): React.JSX.Element {
  if (metric.pictureUrl === null) {
    return <span className={styles.noPicture} aria-hidden />;
  }

  return (
    <img
      className={styles.picture}
      src={metric.pictureUrl}
      alt=""
      loading="lazy"
      // The picture is Steam's, and nothing about this install is any of
      // Steam's business.
      referrerPolicy="no-referrer"
    />
  );
}

/**
 * The headline's last month, or where it will start: a first reading is the
 * dot the line will grow from, and says so, so it is not taken for a chart
 * with nothing in it.
 */
function MonthLine({ metric }: { metric: MetricSummary }): React.JSX.Element {
  if (metric.trend.length >= 2) {
    return <Sparkline points={metric.trend.map(dayPoint)} className={styles.line} />;
  }

  return (
    <span className={styles.firstDay}>
      <Sparkline points={metric.trend.map(dayPoint)} className={styles.line} />
      <span className={styles.firstDayNote}>
        {metric.trend.length === 0 ? 'No readings yet' : 'Day 1'}
      </span>
    </span>
  );
}

/** Three of the other figures, each with its mark, as short as it reads. */
function Strip({ metric }: { metric: MetricSummary }): React.JSX.Element | null {
  const figures = STRIP.filter((figure) => metric.figures[figure] !== undefined).slice(
    0,
    STRIP_LENGTH,
  );

  if (figures.length === 0) {
    return null;
  }

  return (
    <span className={styles.strip}>
      {figures.map((figure) => (
        <span
          key={figure}
          className={styles.stat}
          // The whole count, for whoever wants more than `15.3K`.
          title={`${formatFigure(metric.figures[figure])} ${describeMetricFigure(figure).toLowerCase()}`}
        >
          <FigureMark figure={figure} size="small" />
          <span className={styles.statText}>
            <span className={styles.statValue}>{formatCompact(metric.figures[figure])}</span>
            <span className={styles.statLabel}>{describeMetricFigure(figure)}</span>
          </span>
        </span>
      ))}
    </span>
  );
}

/**
 * How liked it is: the share of votes that were up, and a bar split the same.
 *
 * Only once a Steam key has given it votes, and only with some to share out —
 * a bar of nothing reads as nobody liking it. The count of votes is a hover
 * away rather than another number on the tile.
 */
function Approval({ metric }: { metric: MetricSummary }): React.JSX.Element | null {
  const { likes, dislikes } = metric.figures;

  if (likes === undefined || dislikes === undefined || likes + dislikes === 0) {
    return null;
  }

  return (
    <Split
      done={{ figure: 'likes', count: likes }}
      left={{ figure: 'dislikes', count: dislikes }}
      label="liked"
      title={`${formatFigure(likes + dislikes)} votes`}
    />
  );
}

/** How much of the board's work is done: closed against everything, as a bar. */
function DoneBar({ metric }: { metric: MetricSummary }): React.JSX.Element | null {
  const { openCards = 0, closedCards = 0 } = metric.figures;

  if (openCards + closedCards === 0) {
    return null;
  }

  return (
    <Split
      done={{ figure: 'closedCards', count: closedCards }}
      left={{ figure: 'openCards', count: openCards }}
      label="done"
      title={`${formatFigure(closedCards)} closed, ${formatFigure(openCards)} open`}
    />
  );
}

/** One side of a split: the figure it is, in that figure's colour, and how many. */
interface SplitPart {
  readonly figure: MetricFigure;
  readonly count: number;
}

/**
 * A share, as a percentage over a bar split the same way, each side in its own
 * figure's colour: likes against dislikes, closed against open.
 */
function Split({
  done,
  left,
  label,
  title,
}: {
  done: SplitPart;
  left: SplitPart;
  label: string;
  title: string;
}): React.JSX.Element {
  const share = Math.round((done.count / (done.count + left.count)) * 100);

  return (
    <span className={styles.split} title={title}>
      <span className={styles.splitHead}>
        <span className={styles.splitShare}>{share}%</span> {label}
      </span>
      <span className={styles.splitBar}>
        {done.count > 0 && <SplitSide part={done} />}
        {left.count > 0 && <SplitSide part={left} />}
      </span>
    </span>
  );
}

function SplitSide({ part }: { part: SplitPart }): React.JSX.Element {
  return (
    <span
      className={styles.splitSide}
      style={{ flexGrow: part.count, background: figureColorOf(part.figure) }}
    />
  );
}

/**
 * The card a measure is mostly about: the longest in progress, the latest, the
 * most late. Its title only — a tile is too narrow for the key as well, and the
 * key is a hover away, and on every row of the opened panel.
 */
function FirstCard({
  metric,
  card,
}: {
  metric: MetricSummary;
  card: MetricCard;
}): React.JSX.Element {
  const days = describeCardDays(metric.source, card.days);

  return (
    <span className={styles.card} title={`${card.key} ${card.title}`}>
      <span className={styles.cardTitle}>{card.title}</span>
      {days !== null && <span className={styles.cardDays}>{days}</span>}
    </span>
  );
}

function Failure({ metric }: { metric: MetricSummary }): React.JSX.Element | null {
  if (metric.lastFailure === null) {
    return null;
  }

  return (
    <span className={styles.failure} title={metric.lastFailure.reason}>
      {metric.lastFailure.reason}
    </span>
  );
}
