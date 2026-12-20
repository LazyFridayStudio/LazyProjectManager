import { isBoardSource, type MetricSummary, type MetricsView } from '@lpm/shared';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import { describeFailure } from '../../api/failure-messages.js';
import { TILE_DAYS } from '../../logic/metrics/format-figures.js';
import {
  describeMetricOrder,
  isMetricOrder,
  METRIC_ORDERS,
  sortBoardMeasures,
  sortMetrics,
  type MetricOrder,
} from '../../logic/metrics/metric-order.js';
import { useMetrics } from '../../logic/metrics/use-metrics.js';
import { LoadingProject } from '../shell/LoadingProject.js';
import { ProjectShell } from '../shell/ProjectShell.js';
import { ScreenHeader } from '../shell/ScreenHeader.js';
import { Button, ButtonIcon, PlusIcon, Select } from '../ui/index.js';
import { AddMetricDialog } from './AddMetricDialog.js';
import { MetricDialog } from './MetricDialog.js';
import { MetricTile } from './MetricTile.js';
import styles from './MetricsScreen.module.css';

/**
 * How the project is going: its own board, and the things it has put out.
 *
 * Measures of the board first, small, in a fixed order — open against closed,
 * what is in progress and for how long, what closed this week, what is stuck
 * or late. Then the Workshop items, a tile each with its picture, biggest
 * first. Pressing any of them opens its history, which is the part nobody
 * else keeps.
 */
export function MetricsScreen({ slug }: { slug: string }): React.JSX.Element {
  const metrics = useMetrics(slug);

  if (metrics.isPending) {
    return <LoadingProject slug={slug} active="metrics" />;
  }

  if (metrics.isError) {
    return (
      <p className={styles.problem} role="alert">
        {describeFailure(metrics.error)}
      </p>
    );
  }

  return <Metrics view={metrics.data} />;
}

function Metrics({ view }: { view: MetricsView }): React.JSX.Element {
  const [order, setOrder] = useState<MetricOrder>('headline');
  const [opened, setOpened] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const slug = view.project.slug;
  const board = sortBoardMeasures(view.metrics.filter((metric) => isBoardSource(metric.source)));
  const items = view.metrics.filter((metric) => !isBoardSource(metric.source));
  const open = (metric: MetricSummary) => () => {
    setOpened(metric.id);
  };

  useArrivingMetric(slug, setOpened);

  // Looked up in the view rather than held, so the panel shows the figures the
  // tab was last refreshed with, and closes itself if the item is removed in
  // another tab while it is open.
  const openedMetric = view.metrics.find((metric) => metric.id === opened);

  return (
    <ProjectShell project={view.project} active="metrics">
      <div className={styles.screen}>
        <ScreenHeader
          title="Metrics"
          facts={
            // The window every tile's line and change are over, said once here
            // rather than beside each number.
            view.metrics.length > 0 && (
              <>
                <span>{String(view.metrics.length)} tracked</span>
                <span>Last {String(TILE_DAYS)} days</span>
              </>
            )
          }
          actions={
            <>
              {items.length > 1 && (
                <Select
                  label="Order"
                  hideLabel
                  value={order}
                  options={METRIC_ORDERS.map((each) => ({
                    value: each,
                    label: describeMetricOrder(each),
                  }))}
                  onChange={(event) => {
                    if (isMetricOrder(event.target.value)) setOrder(event.target.value);
                  }}
                />
              )}
              {view.canManage && (
                <Button
                  tone="go"
                  aria-label="Add metric"
                  title="Add metric"
                  onClick={() => {
                    setIsAdding(true);
                  }}
                >
                  <ButtonIcon>
                    <PlusIcon size={14} />
                  </ButtonIcon>
                </Button>
              )}
            </>
          }
        />

        <div className={styles.body}>
          {view.metrics.length === 0 && <p className={styles.empty}>Nothing tracked yet.</p>}

          {board.length > 0 && (
            <ul className={styles.boardGrid} aria-label="Board">
              {board.map((metric) => (
                <li key={metric.id} className={styles.cell}>
                  <MetricTile metric={metric} onOpen={open(metric)} />
                </li>
              ))}
            </ul>
          )}

          {items.length > 0 && (
            <ul className={styles.grid} aria-label="Workshop items">
              {sortMetrics(items, order).map((metric) => (
                <li key={metric.id} className={styles.cell}>
                  <MetricTile metric={metric} onOpen={open(metric)} />
                </li>
              ))}
            </ul>
          )}
        </div>

        {isAdding && (
          <AddMetricDialog
            view={view}
            onDone={() => {
              setIsAdding(false);
            }}
          />
        )}

        {openedMetric !== undefined && (
          <MetricDialog
            key={openedMetric.id}
            slug={slug}
            metric={openedMetric}
            canManage={view.canManage}
            hasSteamKey={view.steamKey !== null}
            readEveryMinutes={view.readEveryMinutes}
            onClose={() => {
              setOpened(null);
            }}
          />
        )}
      </div>
    </ProjectShell>
  );
}

/**
 * Opens the item the address names, once, and then forgets it.
 *
 * What a figure on the dashboard leads to. Cleared as soon as it is obeyed, as
 * the library's `?asset=` is: the address is an instruction rather than a
 * mirror of what is open, so a panel closed by hand leaves no stale link in the
 * bar.
 */
function useArrivingMetric(slug: string, open: (metricId: string) => void): void {
  const { metric } = useSearch({ from: '/p/$slug/metrics' });
  const navigate = useNavigate();

  useEffect(() => {
    if (metric === undefined) {
      return;
    }

    open(metric);
    void navigate({ to: '/p/$slug/metrics', params: { slug }, search: {}, replace: true });
  }, [metric, navigate, open, slug]);
}
