import { BOARD_SOURCES, headlineFigureOf, type MetricSummary } from '@lpm/shared';

/**
 * The orders the Metrics tab can be read in.
 *
 * Biggest first by default, because the question the tab is opened with is
 * "how are they going", and the answer starts with the ones most people have.
 * Growth is the other question — which one is moving — and name is for
 * finding one.
 */
export const METRIC_ORDERS = ['headline', 'growth', 'name'] as const;

export type MetricOrder = (typeof METRIC_ORDERS)[number];

const ORDER_LABELS: Readonly<Record<MetricOrder, string>> = {
  headline: 'Most subscribers',
  growth: 'Growing fastest',
  name: 'Name',
};

export function describeMetricOrder(order: MetricOrder): string {
  return ORDER_LABELS[order];
}

export function isMetricOrder(value: string): value is MetricOrder {
  return (METRIC_ORDERS as readonly string[]).includes(value);
}

/**
 * The items in the order asked for.
 *
 * Growth is over the thirty days every tile's change is over, so the order and
 * the numbers on the tiles agree. An item with nothing to sort by — never read,
 * or too new to have moved — goes last rather than first: a tile with no number
 * at the top of "most subscribers" reads as the biggest. Ties fall back to the
 * name, so the order never shuffles between two refreshes that changed nothing.
 */
export function sortMetrics(
  metrics: readonly MetricSummary[],
  order: MetricOrder,
): MetricSummary[] {
  const byName = (first: MetricSummary, second: MetricSummary): number =>
    first.title.localeCompare(second.title, undefined, { numeric: true, sensitivity: 'base' });

  if (order === 'name') {
    return [...metrics].sort(byName);
  }

  const measure = order === 'headline' ? headlineOf : growthOf;

  return [...metrics].sort((first, second) => {
    const difference = (measure(second) ?? -Infinity) - (measure(first) ?? -Infinity);

    return difference === 0 || Number.isNaN(difference) ? byName(first, second) : difference;
  });
}

function headlineOf(metric: MetricSummary): number | undefined {
  return metric.figures[headlineFigureOf(metric.source)];
}

function growthOf(metric: MetricSummary): number | undefined {
  return metric.monthChange?.change;
}

/**
 * The board's measures, always in the same order: the measure, as the list of
 * them reads, then every board before any one board, then the boards by name.
 *
 * Not sortable, as the items are: there are six of them at most per board, and
 * a block that stays where it was put is one somebody finds without reading.
 */
export function sortBoardMeasures(metrics: readonly MetricSummary[]): MetricSummary[] {
  const place = (metric: MetricSummary): number =>
    (BOARD_SOURCES as readonly string[]).indexOf(metric.source);

  return [...metrics].sort(
    (first, second) =>
      place(first) - place(second) ||
      Number(first.boardId !== null) - Number(second.boardId !== null) ||
      (first.scope ?? '').localeCompare(second.scope ?? '', undefined, { sensitivity: 'base' }),
  );
}
