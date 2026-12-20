import {
  changeAcross,
  changeOver,
  isRangeOffered,
  lastMinutesOf,
  METRIC_RANGE_IDS,
  METRIC_RANGE_SPANS,
  rangeShown,
  sampleSeriesOf,
  seriesOf,
  shiftDay,
  type FigureChange,
  type FigurePoint,
  type MetricFigure,
  type MetricRangeId,
  type MetricRangeSpan,
  type MetricReading,
  type MetricSample,
  type MetricsView,
  type TilePoint,
} from '@lpm/shared';

interface RangeNames {
  /** On the switch: `30m`, `7d`. */
  readonly label: string;
  /** Under the pointer and to a screen reader: `Last 30 minutes`. */
  readonly title: string;
  /** After "Over" in a change's tooltip: `30 minutes`, `an hour`. */
  readonly span: string;
}

const NAMES: Readonly<Record<MetricRangeId, RangeNames>> = {
  '30m': { label: '30m', title: 'Last 30 minutes', span: '30 minutes' },
  '1h': { label: '1h', title: 'Last hour', span: 'an hour' },
  '12h': { label: '12h', title: 'Last 12 hours', span: '12 hours' },
  '1d': { label: '1d', title: 'Last day', span: 'a day' },
  '7d': { label: '7d', title: 'Last 7 days', span: '7 days' },
  '30d': { label: '30d', title: 'Last 30 days', span: '30 days' },
  '90d': { label: '90d', title: 'Last 90 days', span: '90 days' },
  all: { label: 'All', title: 'All time', span: 'all time' },
};

/**
 * How far back a block looks, with what it is called: minutes drawn from every
 * reading, or days drawn from a reading a day.
 */
export type MetricRange = RangeNames & { readonly id: MetricRangeId } & MetricRangeSpan;

/**
 * Every range, shortest first. One choice sets a card's line and change, or on
 * an opened block the chart, every figure's line and every change on the
 * panel, so the window is said once, on the switch.
 */
export const METRIC_RANGES: readonly MetricRange[] = METRIC_RANGE_IDS.map(rangeOf);

/** A range by its id, with what it is called and how far back it looks. */
function rangeOf(id: MetricRangeId): MetricRange {
  return { id, ...NAMES[id], ...METRIC_RANGE_SPANS[id] };
}

/**
 * The range this one is drawn over for a project read this often: itself, or
 * the shortest one offered that reaches as far, as the server draws the cards.
 */
export function offeredRange(id: MetricRangeId, readEveryMinutes: number): MetricRange {
  return rangeOf(rangeShown(id, readEveryMinutes));
}

/**
 * The ranges worth offering a project read this often.
 *
 * A range shorter than the interval would only ever hold one reading, so a
 * project read every hour has no "last 30 minutes", and one read once a day
 * starts at the last day.
 */
export function rangesFor(readEveryMinutes: number): readonly MetricRange[] {
  return METRIC_RANGES.filter((range) => isRangeOffered(range.id, readEveryMinutes));
}

/**
 * What a card on the tab is drawn over: its own range, or the tab's when it has
 * none, as far as the project's readings reach.
 */
export function cardRangeOf(
  cardRange: MetricRangeId | null,
  tab: Pick<MetricsView, 'range' | 'readEveryMinutes'>,
): MetricRange {
  return offeredRange(cardRange ?? tab.range, tab.readEveryMinutes);
}

/** One value at one moment, as a chart places it. */
export interface TimedPoint {
  readonly at: Date;
  readonly value: number;
}

/** Everything one block has been read as: a reading a day, and every reading of the last few days. */
export interface FigureHistory {
  readonly readings: readonly MetricReading[];
  readonly samples: readonly MetricSample[];
  /** Today, as readings are kept under. */
  readonly today: string;
}

/** Further back than any history: a change over all of it is from the first reading. */
const EVERY_DAY = 36_500;

/**
 * A day as a chart places it: local midnight, so the axis labels the day the
 * server meant rather than the one before it for anybody west of UTC.
 */
export function atLocalMidnight(day: string): Date {
  return new Date(`${day}T00:00:00`);
}

/** A day's point, placed at its local midnight. */
export function dayPoint(point: FigurePoint): TimedPoint {
  return { at: atLocalMidnight(point.day), value: point.value };
}

/** A card's line as a chart places it: each day at its local midnight, each moment as it was. */
export function linePoints(line: readonly TilePoint[], range: MetricRange): readonly TimedPoint[] {
  return line.map((point) => ({
    at: range.kind === 'days' ? atLocalMidnight(point.at) : new Date(point.at),
    value: point.value,
  }));
}

/** One figure's points over a range, oldest first, from the reading the range opens on. */
export function pointsIn(
  history: FigureHistory,
  range: MetricRange,
  figure: MetricFigure,
): readonly TimedPoint[] {
  if (range.kind === 'minutes') {
    return lastMinutesOf(sampleSeriesOf(history.samples, figure), range.minutes).map((point) => ({
      at: new Date(point.at),
      value: point.value,
    }));
  }

  const series = seriesOf(history.readings, figure);
  const opens = range.days === null ? null : shiftDay(history.today, -range.days);

  return series.filter((point) => opens === null || point.day >= opens).map(dayPoint);
}

/** How far one figure moved over a range, or null with nothing to measure against. */
export function changeIn(
  history: FigureHistory,
  range: MetricRange,
  figure: MetricFigure,
): FigureChange | null {
  if (range.kind === 'minutes') {
    return changeAcross({ samples: history.samples, figure, minutes: range.minutes });
  }

  return changeOver({
    readings: history.readings,
    figure,
    days: range.days ?? EVERY_DAY,
    today: history.today,
  });
}

/** One moment on a combined chart: each figure's point, and what it read as. */
export interface CombinedRow {
  readonly at: Date;
  /** Where each figure is drawn, by figure: its count, or how far it has moved in percent. */
  readonly drawn: Readonly<Record<string, number>>;
  /** What each figure read as, by figure, for the pointer to say. */
  readonly read: Readonly<Record<string, number>>;
}

export interface Combined {
  readonly rows: readonly CombinedRow[];
  /** The figures drawn, in the order asked for. */
  readonly figures: readonly MetricFigure[];
  /** Asked for, and left out: a figure at nought when the range opens has no percentage. */
  readonly leftOut: readonly MetricFigure[];
}

/**
 * Several figures on one chart.
 *
 * Counts of one thing — a board's open and closed cards — are drawn as they
 * are, on one axis. A Workshop item's figures are not one thing: thirty-five
 * thousand subscribers beside three hundred favourites is a line along the
 * top and one along the floor. So, as `percent` asks, each is drawn as how
 * far it has moved since the range opened, which puts them on one scale
 * without a second axis; the pointer still says what each read as.
 *
 * Only the moments every figure drawn was read at, so no line dips to the
 * floor where a figure was missing.
 */
export function combine(request: {
  readonly history: FigureHistory;
  readonly range: MetricRange;
  readonly figures: readonly MetricFigure[];
  readonly percent: boolean;
}): Combined {
  const all = request.figures.map((figure) => ({
    figure,
    points: pointsIn(request.history, request.range, figure),
  }));
  const startsAtNought = all.filter(
    ({ points }) => request.percent && points.length > 0 && points[0]?.value === 0,
  );
  const drawable = all.filter((each) => each.points.length > 0 && !startsAtNought.includes(each));
  const moments = new Map<
    number,
    { drawn: Record<string, number>; read: Record<string, number> }
  >();

  for (const { figure, points } of drawable) {
    const base = points[0]?.value ?? 0;

    for (const point of points) {
      const time = point.at.getTime();
      const row = moments.get(time) ?? { drawn: {}, read: {} };

      row.read[figure] = point.value;
      row.drawn[figure] = request.percent ? ((point.value - base) / base) * 100 : point.value;
      moments.set(time, row);
    }
  }

  const rows = [...moments.entries()]
    .filter(([, row]) => drawable.every(({ figure }) => row.drawn[figure] !== undefined))
    .sort(([first], [second]) => first - second)
    .map(([time, row]) => ({ at: new Date(time), ...row }));

  return {
    rows,
    figures: drawable.map(({ figure }) => figure),
    leftOut: startsAtNought.map(({ figure }) => figure),
  };
}
