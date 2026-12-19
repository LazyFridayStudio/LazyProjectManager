import {
  describeMetricFigure,
  headlineFigureOf,
  type MetricFigure,
  type MetricSummary,
} from '@lpm/shared';

import { formatCompact, formatFigure } from '../../logic/metrics/format-figures.js';
import { Sparkline } from '../charts/Sparkline.js';
import { ChangePill } from './ChangePill.js';
import { FigureMark } from './FigureIcon.js';
import styles from './MetricTile.module.css';

/**
 * The figures a tile shows under its line, the first three the reading has.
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

/**
 * One tracked item on the Metrics tab.
 *
 * Its picture with its name across the foot of it, the number it is summed up
 * by and how far that moved this week, the shape of its month, a row of the
 * other figures it has, and — once a key gives votes — how liked it is.
 * Everything else is a press away: the whole tile is the button that opens it,
 * because a card-sized target that only answers on its title is how a grid of
 * these comes to feel broken.
 */
export function MetricTile({
  metric,
  onOpen,
}: {
  metric: MetricSummary;
  onOpen: () => void;
}): React.JSX.Element {
  const headline = headlineFigureOf(metric.source);

  return (
    <button type="button" className={styles.tile} aria-label={metric.title} onClick={onOpen}>
      <span className={styles.banner}>
        <Picture metric={metric} />
        <span className={styles.title}>{metric.title}</span>
      </span>

      <span className={styles.content}>
        <span className={styles.headline}>
          <FigureMark figure={headline} size="large" />
          <span className={styles.headlineText}>
            <span className={styles.headlineValue}>{formatFigure(metric.figures[headline])}</span>
            <span className={styles.headlineLabel}>{describeMetricFigure(headline)}</span>
          </span>
          <ChangePill change={metric.weekChange} figure={headline} days={7} layout="under" />
        </span>

        <MonthLine metric={metric} />
        <Strip metric={metric} />
        <Approval metric={metric} />

        {metric.lastFailure !== null && (
          <span className={styles.failure} title={metric.lastFailure.reason}>
            Not read since the last try: {metric.lastFailure.reason}
          </span>
        )}
      </span>
    </button>
  );
}

/**
 * The item's preview, or a wash of the app's two hues where it would be.
 *
 * Not the name again, as the first version drew it: the name is already laid
 * across the foot of the banner, and a blank panel reads as a picture that
 * failed to load.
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
 * The headline's last month, or where it will start.
 *
 * Steam keeps no history, so an item tracked today has one point: drawn as the
 * dot the line will grow from, and named, so it is not taken for a chart with
 * nothing in it.
 */
function MonthLine({ metric }: { metric: MetricSummary }): React.JSX.Element {
  if (metric.trend.length >= 2) {
    return <Sparkline points={metric.trend} className={styles.line} />;
  }

  return (
    <span className={styles.firstDay}>
      <Sparkline points={metric.trend} className={styles.line} />
      <span className={styles.firstDayNote}>
        {metric.trend.length === 0 ? 'Waiting for its first reading' : 'Day 1 of tracking'}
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
 * a bar of nothing reads as nobody liking it.
 */
function Approval({ metric }: { metric: MetricSummary }): React.JSX.Element | null {
  const { likes, dislikes } = metric.figures;

  if (likes === undefined || dislikes === undefined || likes + dislikes === 0) {
    return null;
  }

  const votes = likes + dislikes;

  return (
    <span className={styles.approval}>
      <span className={styles.approvalHead}>
        <span>
          <span className={styles.approvalShare}>{Math.round((likes / votes) * 100)}%</span> liked
        </span>
        <span className={styles.approvalVotes}>{formatCompact(votes)} votes</span>
      </span>
      <span className={styles.approvalBar}>
        {likes > 0 && <span className={styles.approvalUp} style={{ flexGrow: likes }} />}
        {dislikes > 0 && <span className={styles.approvalDown} style={{ flexGrow: dislikes }} />}
      </span>
    </span>
  );
}
