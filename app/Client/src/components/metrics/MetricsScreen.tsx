import type { MetricSummary, MetricsView } from '@lpm/shared';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';

import { describeFailure } from '../../api/failure-messages.js';
import { failuresToSay } from '../../logic/metrics/failure-notices.js';
import { offeredRange, rangesFor } from '../../logic/metrics/metric-ranges.js';
import { useMetrics, useSetTabRange } from '../../logic/metrics/use-metrics.js';
import { LoadingProject } from '../shell/LoadingProject.js';
import { ProjectShell } from '../shell/ProjectShell.js';
import { ScreenHeader } from '../shell/ScreenHeader.js';
import { Button, ButtonIcon, PlusIcon, useDisplay, useEnters } from '../ui/index.js';
import { AddMetricDialog } from './AddMetricDialog.js';
import { CountedNumber } from './CountedNumber.js';
import { LayoutBlockDialog } from './LayoutBlockDialog.js';
import { MetricDialog } from './MetricDialog.js';
import { MetricGrid } from './MetricGrid.js';
import styles from './MetricsScreen.module.css';
import { Segmented } from './Segmented.js';

/**
 * How the project is going: its own board, and the things it has put out.
 *
 * A block each — a measure of the board, a Workshop item with its picture, or
 * the overview adding the items up — on one grid, laid out as the project
 * arranged it: moved and stretched by whoever may, the same for everybody,
 * with dividers, headings, notes and goals among them. Pressing a measure
 * opens its history, which is the part nobody else keeps.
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

/**
 * The failures already said in the corner this session: kept beyond the tab,
 * so opening it again does not say them again.
 */
const SAID_FAILURES = new Set<string>();

/**
 * Says a block's failed reading in the corner of the screen, where every
 * warning goes, rather than in the block, where it would push the figures out
 * of their places. The block itself keeps only a small mark.
 */
function useFailureNotices(metrics: readonly MetricSummary[]): void {
  const { showWarning } = useDisplay();

  useEffect(() => {
    for (const text of failuresToSay(metrics, SAID_FAILURES)) {
      showWarning(text);
    }
  }, [metrics, showWarning]);
}

function Metrics({ view }: { view: MetricsView }): React.JSX.Element {
  const [opened, setOpened] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const screen = useRef<HTMLDivElement>(null);
  const slug = view.project.slug;

  useArrivingMetric(slug, setOpened);
  useFailureNotices(view.metrics);
  // The heading's facts and switch, as the blocks under it land.
  useEnters(screen, { self: false });

  // Looked up in the view rather than held, so the panel shows the figures the
  // tab was last refreshed with, and closes itself if the item is removed in
  // another tab while it is open.
  const openedMetric = view.metrics.find((metric) => metric.id === opened);
  const editedBlock = view.layoutBlocks.find((block) => block.id === editing);

  return (
    <ProjectShell project={view.project} active="metrics">
      <div ref={screen} className={styles.screen}>
        <ScreenHeader
          title="Metrics"
          facts={
            // The window every tile's line and change are over, said once here
            // rather than beside each number: as the switch, for whoever may
            // change it, and as a fact for everybody else.
            view.metrics.length > 0 && (
              <>
                <span data-enter="slide">
                  <CountedNumber text={String(view.metrics.length)} /> tracked
                </span>
                {!view.canManage && (
                  <span data-enter="slide">
                    {offeredRange(view.range, view.readEveryMinutes).title}
                  </span>
                )}
              </>
            )
          }
          actions={
            view.canManage && (
              <>
                {view.metrics.length > 0 && (
                  <span className={styles.tabRange} data-enter="fade">
                    <TabRange view={view} />
                  </span>
                )}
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
              </>
            )
          }
        />

        <div className={styles.body}>
          {view.metrics.length === 0 && view.layoutBlocks.length === 0 ? (
            <p className={styles.empty}>Nothing tracked yet.</p>
          ) : (
            <MetricGrid view={view} onOpen={setOpened} onEditLayout={setEditing} />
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

        {editedBlock !== undefined && (
          <LayoutBlockDialog
            key={editedBlock.id}
            block={editedBlock}
            metrics={view.metrics}
            onDone={() => {
              setEditing(null);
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
            tabRange={view.range}
            items={view.metrics.filter((metric) => metric.source === 'steamWorkshop')}
            onOpenMetric={setOpened}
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
 * What every card on the tab is drawn over, unless it keeps its own: kept for
 * the project, so it is the same for everybody, and offered only as far as the
 * project's readings reach.
 *
 * Shows the range just picked while it is being kept, rather than jumping back
 * to the old one until the tab is read again.
 */
function TabRange({ view }: { view: MetricsView }): React.JSX.Element {
  const choose = useSetTabRange();
  const { showWarning } = useDisplay();
  const shown = offeredRange(view.range, view.readEveryMinutes).id;

  return (
    <Segmented
      label="What the cards show"
      options={rangesFor(view.readEveryMinutes)}
      value={choose.isPending ? choose.variables.range : shown}
      onChange={(range) => {
        if (range === shown) return;

        choose.mutate(
          { projectId: view.project.id, range },
          {
            onError: (error) => {
              showWarning(describeFailure(error));
            },
          },
        );
      }}
    />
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
