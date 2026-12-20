import {
  describeMetricFigure,
  describeMetricSource,
  headlineFigureOf,
  isBoardSource,
  isOverviewSource,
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
} from '../../logic/metrics/format-figures.js';
import { linePoints, type MetricRange } from '../../logic/metrics/metric-ranges.js';
import { Sparkline } from '../charts/Sparkline.js';
import { ChangePill } from './ChangePill.js';
import { CountedNumber } from './CountedNumber.js';
import { FigureIcon, FigureMark } from './FigureIcon.js';
import styles from './MetricTile.module.css';

/**
 * The figures a Workshop tile shows under its line, the first of these the
 * reading has: three, or all five on a block stretched wide enough for them.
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

/** The cards a board tile can name, the rest shown as its block is made taller. */
const MOST_CARDS = 3;

/** The headline's colour, set on the tile for its line and its marks to read. */
function headlineColor(metric: MetricSummary): React.CSSProperties {
  return { '--figure': figureColorOf(headlineFigureOf(metric.source)) } as React.CSSProperties;
}

export interface MetricTileProps {
  readonly metric: MetricSummary;
  /** What its line and change are over: its own range, or the tab's. */
  readonly range: MetricRange;
  /** Whether that is not the tab's, which the tile then says beside its change. */
  readonly isOwnRange?: boolean;
  readonly onOpen: () => void;
  /** What picks the block up to move it, for whoever may arrange the tab. */
  readonly dragProps?: React.HTMLAttributes<HTMLButtonElement>;
}

/**
 * One block on the Metrics tab: a Workshop item, the overview of all of them,
 * or a measure of the board.
 *
 * The whole tile is the button that opens it, and for whoever may arrange the
 * tab the whole tile is what drags it, as a card on the board is. It fills its
 * block, and shows as much as the block has room for: stretched taller, its
 * line has more height and a board measure names more cards; wider, a
 * Workshop tile shows more figures.
 */
export function MetricTile(props: MetricTileProps): React.JSX.Element {
  if (isBoardSource(props.metric.source)) {
    return <BoardTile {...props} />;
  }

  return isOverviewSource(props.metric.source) ? (
    <OverviewTile {...props} />
  ) : (
    <WorkshopTile {...props} />
  );
}

/**
 * A Workshop item: its picture with its name across the foot of it, its
 * subscribers and how far they moved, their line over the range, three more
 * figures, and — once a key gives votes — how liked it is.
 */
function WorkshopTile({
  metric,
  range,
  isOwnRange = false,
  onOpen,
  dragProps,
}: MetricTileProps): React.JSX.Element {
  return (
    <button
      type="button"
      className={styles.tile}
      style={headlineColor(metric)}
      aria-label={metric.title}
      onClick={onOpen}
      {...dragProps}
    >
      <span className={styles.banner}>
        <Picture metric={metric} />
        <span className={styles.title}>{metric.title}</span>
      </span>

      <span className={styles.content}>
        {/* The name again, for a block too short for its picture. */}
        <span className={styles.plainTitle}>{metric.title}</span>
        <Headline metric={metric} range={range} isOwnRange={isOwnRange} />
        <RangeLine metric={metric} range={range} />
        <Strip metric={metric} />
        <Approval metric={metric} />
      </span>
      <Failure metric={metric} />
      <Sheen />
    </button>
  );
}

/** A band of light in the tile's own colour, passing once across it as it lands. */
function Sheen(): React.JSX.Element {
  return <span className={styles.sheen} data-enter="sheen" aria-hidden />;
}

/** The headline's mark, its number and how far it moved over the range, and what it is. */
function Headline({
  metric,
  range,
  isOwnRange,
}: {
  metric: MetricSummary;
  range: MetricRange;
  isOwnRange: boolean;
}): React.JSX.Element {
  const headline = headlineFigureOf(metric.source);

  return (
    <span className={styles.headline}>
      <FigureMark figure={headline} size="large" className={styles.headMark} />
      <span className={styles.headlineText}>
        <span className={styles.valueRow}>
          <CountedNumber
            className={styles.headlineValue}
            text={formatFigure(metric.figures[headline])}
          />
          <ChangePill change={metric.change} figure={headline} span={range.span} />
          {isOwnRange && <OwnRange range={range} />}
        </span>
        <span className={styles.headlineLabel}>{describeMetricFigure(headline)}</span>
      </span>
    </span>
  );
}

/**
 * Every Workshop item, added up: how many there are, their subscribers
 * together and how far that moved, their line over the range, and the other
 * figures added up under it. No picture — it is all of them — so it is headed
 * as a board measure is.
 */
function OverviewTile({
  metric,
  range,
  isOwnRange = false,
  onOpen,
  dragProps,
}: MetricTileProps): React.JSX.Element {
  return (
    <button
      type="button"
      className={joinClassNames(styles.tile, styles.boardTile)}
      style={headlineColor(metric)}
      aria-label={`${describeMetricSource(metric.source)}, ${metric.scope ?? ''}`}
      onClick={onOpen}
      {...dragProps}
    >
      <span className={styles.boardHead}>
        <span className={styles.boardNames}>
          <span className={styles.boardTitle}>{describeMetricSource(metric.source)}</span>
          {metric.scope !== null && <span className={styles.boardScope}>{metric.scope}</span>}
        </span>
      </span>

      <Headline metric={metric} range={range} isOwnRange={isOwnRange} />
      <RangeLine metric={metric} range={range} />
      <Strip metric={metric} />
      <Sheen />
    </button>
  );
}

/**
 * A measure of the board: its name and what it covers, its number, and the
 * card it is mostly about. No picture — the mark says what it is.
 *
 * Open vs closed draws how much of the work is done, as a bar; the others draw
 * their line over the range, which is what says whether a number is usual.
 */
function BoardTile({
  metric,
  range,
  isOwnRange = false,
  onOpen,
  dragProps,
}: MetricTileProps): React.JSX.Element {
  const headline = headlineFigureOf(metric.source);
  const value = metric.figures[headline];

  return (
    <button
      type="button"
      className={joinClassNames(styles.tile, styles.boardTile)}
      style={headlineColor(metric)}
      aria-label={metric.scope === null ? metric.title : `${metric.title}, ${metric.scope}`}
      onClick={onOpen}
      {...dragProps}
    >
      <span className={styles.boardHead}>
        <FigureMark figure={headline} className={styles.headMark} />
        <span className={styles.boardNames}>
          <span className={styles.boardTitle}>{metric.title}</span>
          {metric.scope !== null && <span className={styles.boardScope}>{metric.scope}</span>}
        </span>
      </span>

      <span className={styles.boardValue}>
        <CountedNumber className={styles.headlineValue} text={formatFigure(value)} />
        <span className={styles.boardUnit}>{describeBoardUnit(metric.source, value)}</span>
        <ChangePill change={metric.change} figure={headline} span={range.span} />
        {isOwnRange && <OwnRange range={range} />}
      </span>

      {metric.source === 'boardOpenClosed' && <DoneBar metric={metric} />}
      <RangeLine metric={metric} range={range} />

      {metric.cards.length > 0 && (
        <span className={styles.cards}>
          {metric.cards.slice(0, MOST_CARDS).map((card) => (
            <FirstCard key={card.id} metric={metric} card={card} />
          ))}
        </span>
      )}
      <Failure metric={metric} />
      <Sheen />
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
    return <span className={styles.noPicture} data-idle="zoom" aria-hidden />;
  }

  return (
    <img
      className={styles.picture}
      src={metric.pictureUrl}
      alt=""
      data-enter="picture"
      data-idle="zoom"
      loading="lazy"
      // The picture is Steam's, and nothing about this install is any of
      // Steam's business.
      referrerPolicy="no-referrer"
    />
  );
}

/**
 * The headline over the range, or where it will start: a first reading is the
 * dot the line will grow from, and says so, so it is not taken for a chart
 * with nothing in it.
 */
function RangeLine({
  metric,
  range,
}: {
  metric: MetricSummary;
  range: MetricRange;
}): React.JSX.Element {
  const points = linePoints(metric.line, range);
  const keys = { drawKey: range.id, pulseKey: String(points.at(-1)?.value ?? '') };

  if (points.length >= 2) {
    return (
      <span className={styles.lineBox}>
        <Sparkline points={points} className={styles.line} {...keys} />
      </span>
    );
  }

  return (
    <span className={joinClassNames(styles.lineBox, styles.firstDay)}>
      <Sparkline points={points} className={styles.line} {...keys} />
      <span className={styles.firstDayNote}>{describeFirstPoint(points.length, range)}</span>
    </span>
  );
}

/**
 * The range a tile keeps for itself, said beside its change, as `7d`: the tab's
 * header says what every other tile is over, and a tile over something else
 * would otherwise be read as over that.
 */
function OwnRange({ range }: { range: MetricRange }): React.JSX.Element {
  return (
    <span className={styles.ownRange} title={range.title} data-enter="fade">
      {range.label}
    </span>
  );
}

/** What a line of one point or none says: a day's first reading, or a moment's. */
function describeFirstPoint(count: number, range: MetricRange): string {
  if (count === 0) {
    return 'No readings yet';
  }

  return range.kind === 'days' ? 'Day 1' : 'First reading';
}

/**
 * Three of the other figures, or five on a wide block, as short as each reads:
 * a column each, its mark loose in its own colour beside its count and its
 * name under both. No square behind the mark: that is the headline's, and five
 * more of them read as a row of badges rather than of figures.
 */
function Strip({ metric }: { metric: MetricSummary }): React.JSX.Element | null {
  const figures = STRIP.filter((figure) => metric.figures[figure] !== undefined);

  if (figures.length === 0) {
    return null;
  }

  return (
    <span className={styles.strip}>
      {figures.map((figure) => (
        <span
          key={figure}
          className={styles.stat}
          data-enter="rise"
          // The whole count, for whoever wants more than `15.3K`.
          title={`${formatFigure(metric.figures[figure])} ${describeMetricFigure(figure).toLowerCase()}`}
        >
          <span className={styles.statFigure}>
            <span
              className={styles.statIcon}
              style={{ '--figure': figureColorOf(figure) } as React.CSSProperties}
            >
              <FigureIcon figure={figure} size={14} />
            </span>
            <span className={styles.statValue}>{formatCompact(metric.figures[figure])}</span>
          </span>
          <span className={styles.statLabel}>{describeMetricFigure(figure)}</span>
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
        <CountedNumber className={styles.splitShare} text={`${String(share)}%`} /> {label}
      </span>
      <span className={styles.splitBar} data-enter="grow">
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
 * A card a measure is about — the first is the longest in progress, the
 * latest, the most late. Its title only: a tile is too narrow for the key as
 * well, and the key is a hover away, and on every row of the opened panel.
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
    <span className={styles.card} title={`${card.key} ${card.title}`} data-enter="rise">
      <span className={styles.cardTitle}>{card.title}</span>
      {days !== null && <span className={styles.cardDays}>{days}</span>}
    </span>
  );
}

/**
 * A small amber mark in the tile's corner when its last reading failed. Why is
 * said on hover here, and in the corner of the screen when the tab shows it,
 * so the tile's figures stay where they always are.
 */
function Failure({ metric }: { metric: MetricSummary }): React.JSX.Element | null {
  if (metric.lastFailure === null) {
    return null;
  }

  return (
    <span className={styles.failure} title={metric.lastFailure.reason}>
      <svg
        width="12"
        height="12"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M8 2.2 14.2 13H1.8z" />
        <path d="M8 6.6v2.8M8 11.3v.1" />
      </svg>
    </span>
  );
}
