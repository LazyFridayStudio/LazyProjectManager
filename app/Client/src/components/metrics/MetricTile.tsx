import {
  describeMetricFigure,
  headlineFigureOf,
  type MetricFigure,
  type MetricSummary,
} from '@lpm/shared';

import {
  describeWindow,
  formatChange,
  formatFigure,
  toneOfChange,
} from '../../logic/metrics/format-figures.js';
import { FigureTrend } from '../charts/FigureLine.js';
import styles from './MetricTile.module.css';

/**
 * The figures a tile names under its line, when its reading has them.
 *
 * The three a person glances at after the headline. The lifetime counts are
 * left for the opened panel: beside the current ones they read as a second,
 * bigger number for the same thing.
 */
const FIGURES_UNDER_THE_LINE: readonly MetricFigure[] = ['favourites', 'visitors', 'likes'];

/**
 * One tracked item on the Metrics tab.
 *
 * Its picture, its name, the one number it is summed up by, how far that moved
 * this week, and the shape of its month. Everything else is a press away: the
 * whole tile is the button that opens it, because a card-sized target that only
 * answers on its title is how a grid of these comes to feel broken.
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
      <Picture metric={metric} />

      <span className={styles.title}>{metric.title}</span>

      <span className={styles.headline}>
        <span className={styles.headlineValue}>{formatFigure(metric.figures[headline])}</span>
        <span className={styles.headlineLabel}>{describeMetricFigure(headline)}</span>
        <WeekChange metric={metric} />
      </span>

      {metric.trend.length >= 2 ? (
        <FigureTrend
          points={metric.trend}
          label={`${describeMetricFigure(headline)} over the last month`}
        />
      ) : (
        // Said rather than left blank: an empty strip where the other tiles
        // have a line reads as a chart that failed.
        <span className={styles.noLine}>The line starts once it has been read on two days.</span>
      )}

      <span className={styles.others}>
        {figuresUnderTheLine(metric).map((figure) => (
          <span key={figure} className={styles.other}>
            <span className={styles.otherValue}>{formatFigure(metric.figures[figure])}</span>{' '}
            {describeMetricFigure(figure).toLowerCase()}
          </span>
        ))}
      </span>

      {metric.lastFailure !== null && (
        <span className={styles.failure} title={metric.lastFailure.reason}>
          Not read since the last try: {metric.lastFailure.reason}
        </span>
      )}
    </button>
  );
}

/**
 * The item's preview, or its name where the picture would be.
 *
 * The name rather than nothing, for the reason a project tile does it: a blank
 * panel reads as a picture that failed to load.
 */
function Picture({ metric }: { metric: MetricSummary }): React.JSX.Element {
  if (metric.pictureUrl === null) {
    return (
      <span className={styles.picture} aria-hidden>
        {metric.title}
      </span>
    );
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

/** How far the headline moved this week, in the colour of which way. */
function WeekChange({ metric }: { metric: MetricSummary }): React.JSX.Element | null {
  const change = metric.weekChange;

  if (change === null) {
    return null;
  }

  return (
    <span className={styles.change} data-tone={toneOfChange(change.change)}>
      {formatChange(change.change)}
      <span className={styles.changeWindow}>{describeWindow(change, 7)}</span>
    </span>
  );
}

/** The figures under the line that this reading has. */
function figuresUnderTheLine(metric: MetricSummary): MetricFigure[] {
  return FIGURES_UNDER_THE_LINE.filter((figure) => metric.figures[figure] !== undefined);
}
