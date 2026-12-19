import type { MetricsView } from '@lpm/shared';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import { describeFailure } from '../../api/failure-messages.js';
import {
  describeMetricOrder,
  isMetricOrder,
  METRIC_ORDERS,
  sortMetrics,
  type MetricOrder,
} from '../../logic/metrics/metric-order.js';
import { useMetrics } from '../../logic/metrics/use-metrics.js';
import { LoadingProject } from '../shell/LoadingProject.js';
import { ProjectShell } from '../shell/ProjectShell.js';
import { ScreenHeader } from '../shell/ScreenHeader.js';
import { Button, ButtonIcon, PlusIcon, Select } from '../ui/index.js';
import { MetricDialog } from './MetricDialog.js';
import { MetricTile } from './MetricTile.js';
import { TrackDialog } from './TrackDialog.js';
import styles from './MetricsScreen.module.css';

/**
 * How the things a project has put out there are doing.
 *
 * Workshop items for now: a tile each, biggest first, with the number it is
 * summed up by and the shape of its month. Pressing one opens everything Steam
 * says about it and the history this app has kept, which is the part nobody
 * else has — Steam shows today's figures and nothing about yesterday's.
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
  const [isTracking, setIsTracking] = useState(false);
  const slug = view.project.slug;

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
          facts={<span>{countTracked(view.metrics.length)}</span>}
          actions={
            <>
              {view.metrics.length > 1 && (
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
                  aria-label="Track Workshop items"
                  title="Track Workshop items"
                  onClick={() => {
                    setIsTracking(true);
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
          {view.metrics.length === 0 ? (
            <Empty canManage={view.canManage} />
          ) : (
            <>
              {view.steamKey === null && <NoKey slug={slug} canManage={view.canManage} />}

              <ul className={styles.grid} aria-label="Tracked items">
                {sortMetrics(view.metrics, order).map((metric) => (
                  <li key={metric.id} className={styles.cell}>
                    <MetricTile
                      metric={metric}
                      onOpen={() => {
                        setOpened(metric.id);
                      }}
                    />
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        {isTracking && (
          <TrackDialog
            projectId={view.project.id}
            onDone={() => {
              setIsTracking(false);
            }}
          />
        )}

        {openedMetric !== undefined && (
          <MetricDialog
            key={openedMetric.id}
            metric={openedMetric}
            canManage={view.canManage}
            hasSteamKey={view.steamKey !== null}
            onClose={() => {
              setOpened(null);
            }}
          />
        )}
      </div>
    </ProjectShell>
  );
}

function countTracked(count: number): string {
  return count === 1 ? '1 item tracked' : `${String(count)} items tracked`;
}

function Empty({ canManage }: { canManage: boolean }): React.JSX.Element {
  return (
    <p className={styles.empty}>
      {canManage
        ? 'Nothing tracked yet. Press + and paste the Steam Workshop links of what this project has put out — each one is read every hour from then on, and the history starts the day it is added.'
        : 'Nothing tracked yet. A lead on the project can add its Steam Workshop items here.'}
    </p>
  );
}

/**
 * Said once, above the tiles, rather than on every one of them.
 *
 * Steam gives subscribers, favourites and visitors to anybody who asks, and
 * keeps likes, comments and awards for whoever shows a key. Without one those
 * figures are not missing so much as never asked for, and the way to have them
 * is one paste in settings.
 */
function NoKey({ slug, canManage }: { slug: string; canManage: boolean }): React.JSX.Element {
  return (
    <p className={styles.note}>
      Likes, dislikes, comments and awards need a Steam Web API key.{' '}
      {canManage ? (
        <>
          Add one in{' '}
          <Link to="/p/$slug/settings" params={{ slug }} className={styles.noteLink}>
            the project&apos;s settings
          </Link>
          , under Metrics.
        </>
      ) : (
        'A lead on the project can add one in its settings.'
      )}
    </p>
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
