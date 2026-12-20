import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MeasuringStrategy,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  type SortingStrategy,
} from '@dnd-kit/sortable';
import type { MetricSummary, MetricsView } from '@lpm/shared';
import { useLayoutEffect, useRef, useState } from 'react';

import { describeFailure } from '../../api/failure-messages.js';
import {
  blocksOf,
  columnsAcross,
  GRID,
  isSameLayout,
  moveBlock,
  resizeBlock,
  sizeAfterKey,
  sizeAfterStretch,
  spanAcross,
  type Block,
  type BlockSize,
} from '../../logic/metrics/metric-grid.js';
import { useArrangeMetrics } from '../../logic/metrics/use-metrics.js';
import { useDisplay } from '../ui/index.js';
import styles from './MetricsScreen.module.css';
import { MetricTile } from './MetricTile.js';

/**
 * The blocks move by being put in a new order, and the grid lays them out
 * again: blocks of different sizes cannot be slid aside by a transform, so
 * none is offered one.
 */
const STAYS_PUT: SortingStrategy = () => null;

/** Space picks a block up and puts it down: Enter is what opens it, as a click does. */
const KEYS = { start: ['Space'], cancel: ['Escape'], end: ['Space'] };

/** A block being stretched by its corner: which, and the size it is being pulled to. */
interface Stretching {
  readonly metricId: string;
  readonly size: BlockSize;
}

/**
 * The Metrics tab's blocks, on a grid of equal cells, as the project laid them
 * out.
 *
 * For whoever may arrange it, a block is dragged to move it — the whole tile,
 * as a card is on the board — and stretched from its corner, a cell at a time.
 * Each change is saved for the whole project as soon as it is let go, and
 * shown at once rather than when the server has answered.
 */
export function MetricGrid({
  view,
  onOpen,
}: {
  view: MetricsView;
  onOpen: (metricId: string) => void;
}): React.JSX.Element {
  const grid = useRef<HTMLUListElement>(null);
  const columns = useColumns(grid);
  const arranging = useArranging(view);
  const byId = new Map(view.metrics.map((metric) => [metric.id, metric]));
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    // Held a moment before it lifts, so a finger on a block still scrolls the
    // tab: on a phone the blocks are most of it.
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: KEYS,
    }),
  );
  const carriedMetric = arranging.carried === null ? undefined : byId.get(arranging.carried);

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      // The blocks change places while one is carried, so where each one is
      // has to be measured again as they do.
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      accessibility={{ announcements: announcementsFor(byId), screenReaderInstructions }}
      {...arranging.dragHandlers}
    >
      <SortableContext items={arranging.order} strategy={STAYS_PUT}>
        {/* `display: grid` takes the list role off a `ul` in Chromium. */}
        <ul
          ref={grid}
          className={styles.blocks}
          role="list"
          aria-label="Metrics"
          style={{ '--columns': String(columns) } as React.CSSProperties}
        >
          {arranging.shown.map((block) => {
            const metric = byId.get(block.metricId);

            return metric === undefined ? null : (
              <MetricBlock
                key={block.metricId}
                metric={metric}
                block={block}
                columns={columns}
                canArrange={view.canManage}
                isCarried={block.metricId === arranging.carried}
                grid={grid}
                onOpen={() => {
                  onOpen(block.metricId);
                }}
                onStretch={(size) => {
                  arranging.stretch(block.metricId, size);
                }}
                onStretched={(size) => {
                  arranging.stretched(block.metricId, size);
                }}
              />
            );
          })}
        </ul>
      </SortableContext>

      <DragOverlay dropAnimation={null}>
        {carriedMetric !== undefined && (
          <div className={styles.carried}>
            <MetricTile metric={carriedMetric} onOpen={() => undefined} />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}

const screenReaderInstructions = {
  draggable:
    'To move a block, press space, use the arrow keys, and press space again. Escape puts it back.',
};

/**
 * The tab's layout while it is being arranged: what is shown, the block being
 * carried, and what a drag or a stretch does to it.
 */
function useArranging(view: MetricsView) {
  const arrange = useArrangeMetrics();
  const { showError } = useDisplay();
  const saved = blocksOf(view.metrics);
  /**
   * The layout as last arranged here, until the server says the same. Kept
   * through a drag, so the grid flows around the block being carried.
   */
  const [placed, setPlaced] = useState<readonly Block[] | null>(null);
  const [carried, setCarried] = useState<string | null>(null);
  const [stretching, setStretching] = useState<Stretching | null>(null);
  const blocks = placed ?? saved;

  if (placed !== null && carried === null && !arrange.isPending && isSettled(placed, saved)) {
    setPlaced(null);
  }

  const save = (next: readonly Block[]): void => {
    setPlaced(next);
    arrange.mutate(
      { projectId: view.project.id, blocks: [...next] },
      {
        onError: (error) => {
          // Back to what the server last said, which is still the truth.
          setPlaced(null);
          showError(describeFailure(error));
        },
      },
    );
  };

  return {
    carried,
    order: blocks.map((block) => block.metricId),
    shown: stretching === null ? blocks : resizeBlock(blocks, stretching.metricId, stretching.size),
    stretch: (metricId: string, size: BlockSize | null): void => {
      setStretching(size === null ? null : { metricId, size });
    },
    stretched: (metricId: string, size: BlockSize): void => {
      // Against the size it had before the pull, not the one drawn while it
      // was pulled, which is the size it was let go at.
      const before = blocks.find((block) => block.metricId === metricId);

      setStretching(null);

      if (before !== undefined && (size.width !== before.width || size.height !== before.height)) {
        save(resizeBlock(blocks, metricId, size));
      }
    },
    dragHandlers: {
      onDragStart: (event: DragStartEvent): void => {
        setCarried(String(event.active.id));
        setPlaced(blocks);
      },
      onDragOver: (event: DragOverEvent): void => {
        const { over } = event;

        if (over !== null) {
          setPlaced((before) =>
            moveBlock(before ?? blocks, String(event.active.id), String(over.id)),
          );
        }
      },
      onDragEnd: (): void => {
        setCarried(null);

        if (placed !== null && !isSameLayout(placed, saved)) {
          save(placed);
        } else {
          setPlaced(null);
        }
      },
      onDragCancel: (): void => {
        setCarried(null);
        setPlaced(null);
      },
    },
  };
}

/**
 * Whether the layout arranged here can be let go of: the server says the same
 * now, or the blocks are no longer the same ones — tracked or removed in
 * another tab — and what the server says is the newer truth.
 */
function isSettled(placed: readonly Block[], saved: readonly Block[]): boolean {
  const ids = new Set(saved.map((block) => block.metricId));

  return (
    isSameLayout(placed, saved) ||
    placed.length !== saved.length ||
    placed.some((block) => !ids.has(block.metricId))
  );
}

/** How many columns the grid has room for, measured as it is resized. */
function useColumns(grid: React.RefObject<HTMLUListElement | null>): number {
  const [columns, setColumns] = useState(1);

  useLayoutEffect(() => {
    const node = grid.current;

    if (node === null) {
      return undefined;
    }

    const measure = (): void => {
      setColumns(columnsAcross(node.clientWidth));
    };
    const observer = new ResizeObserver(measure);

    measure();
    observer.observe(node);

    return () => {
      observer.disconnect();
    };
  }, [grid]);

  return columns;
}

/** What a block is called, to somebody moving it without seeing it. */
function nameOf(metric: MetricSummary | undefined): string {
  if (metric === undefined) {
    return 'The block';
  }

  return metric.scope === null ? metric.title : `${metric.title}, ${metric.scope}`;
}

function announcementsFor(byId: ReadonlyMap<string, MetricSummary>): Announcements {
  const name = (id: string | number): string => nameOf(byId.get(String(id)));

  return {
    onDragStart: ({ active }) => `Picked up ${name(active.id)}.`,
    onDragOver: ({ active, over }) =>
      over === null ? undefined : `${name(active.id)} is where ${name(over.id)} was.`,
    onDragEnd: ({ active }) => `${name(active.id)} put down.`,
    onDragCancel: ({ active }) => `${name(active.id)} put back where it was.`,
  };
}

interface MetricBlockProps {
  readonly metric: MetricSummary;
  readonly block: Block;
  readonly columns: number;
  readonly canArrange: boolean;
  readonly isCarried: boolean;
  readonly grid: React.RefObject<HTMLUListElement | null>;
  readonly onOpen: () => void;
  /** The size it is being pulled to, or null when the pull was abandoned. */
  readonly onStretch: (size: BlockSize | null) => void;
  readonly onStretched: (size: BlockSize) => void;
}

/** One block: its tile, across as many cells as it covers, and its corner for whoever may stretch it. */
function MetricBlock({
  metric,
  block,
  columns,
  canArrange,
  isCarried,
  grid,
  onOpen,
  onStretch,
  onStretched,
}: MetricBlockProps): React.JSX.Element {
  const sortable = useSortable({ id: metric.id, disabled: !canArrange });

  return (
    <li
      ref={sortable.setNodeRef}
      className={styles.block}
      data-carried={isCarried}
      style={{
        gridColumn: `span ${String(spanAcross(block, columns))}`,
        gridRow: `span ${String(block.height)}`,
      }}
    >
      <MetricTile
        metric={metric}
        onOpen={onOpen}
        dragProps={canArrange ? { ...sortable.attributes, ...sortable.listeners } : undefined}
      />
      {canArrange && (
        <StretchCorner
          metric={metric}
          block={block}
          columns={columns}
          grid={grid}
          onStretch={onStretch}
          onStretched={onStretched}
        />
      )}
    </li>
  );
}

/** Where a pull on a block's corner started. */
interface Pull {
  readonly x: number;
  readonly y: number;
  readonly from: BlockSize;
  /** One cell and the gap after it, across and down, as the grid is drawn now. */
  readonly step: { readonly across: number; readonly down: number };
}

/**
 * The corner a block is stretched from: pulled with the pointer, snapping to
 * the grid as it goes, or pressed with the arrow keys a cell at a time.
 */
function StretchCorner({
  metric,
  block,
  columns,
  grid,
  onStretch,
  onStretched,
}: Omit<MetricBlockProps, 'canArrange' | 'isCarried' | 'onOpen'>): React.JSX.Element {
  const pull = useRef<Pull | null>(null);
  const sizeAt = (event: React.PointerEvent, from: Pull): BlockSize =>
    sizeAfterStretch({
      from: from.from,
      moved: { x: event.clientX - from.x, y: event.clientY - from.y },
      step: from.step,
      columns,
    });

  return (
    <button
      type="button"
      className={styles.stretch}
      aria-label={`Resize ${nameOf(metric)}, ${String(block.width)} by ${String(block.height)}`}
      title="Drag to resize, or use the arrow keys"
      onPointerDown={(event) => {
        if (event.button !== 0 || grid.current === null) return;

        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        pull.current = {
          x: event.clientX,
          y: event.clientY,
          from: block,
          step: stepOf(grid.current, columns),
        };
      }}
      onPointerMove={(event) => {
        if (pull.current !== null) onStretch(sizeAt(event, pull.current));
      }}
      onPointerUp={(event) => {
        const from = pull.current;

        pull.current = null;

        if (from !== null) onStretched(sizeAt(event, from));
      }}
      onPointerCancel={() => {
        pull.current = null;
        onStretch(null);
      }}
      onKeyDown={(event) => {
        const size = sizeAfterKey(block, event.key);

        if (size !== null) {
          event.preventDefault();
          onStretched(size);
        }
      }}
    >
      <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden>
        <path d="M9 3 3 9M9 6 6 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    </button>
  );
}

/** One cell of the grid and the gap after it, across and down, as it is drawn now. */
function stepOf(grid: HTMLElement, columns: number): { across: number; down: number } {
  const column = (grid.clientWidth - GRID.gap * (columns - 1)) / columns;

  return { across: column + GRID.gap, down: GRID.row + GRID.gap };
}
