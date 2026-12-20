import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useSensor,
  useSensors,
  type Active,
  type Announcements,
  type KeyboardCoordinateGetter,
} from '@dnd-kit/core';
import type { MetricSummary, MetricsView } from '@lpm/shared';
import { useLayoutEffect, useRef, useState } from 'react';

import { describeFailure } from '../../api/failure-messages.js';
import {
  arrowStep,
  blocksOf,
  bottomOf,
  cellUnder,
  columnsAcross,
  GRID,
  isSameLayout,
  layOut,
  moveTo,
  resizeTo,
  sizeAfterKey,
  sizeAfterStretch,
  type Block,
  type BlockSize,
  type Cell,
  type PlacedBlock,
} from '../../logic/metrics/metric-grid.js';
import { useArrangeMetrics } from '../../logic/metrics/use-metrics.js';
import { useDisplay } from '../ui/index.js';
import styles from './MetricsScreen.module.css';
import { MetricTile } from './MetricTile.js';

/** Space picks a block up and puts it down: Enter is what opens it, as a click does. */
const KEYS = { start: ['Space'], cancel: ['Escape'], end: ['Space'] };

type GridRef = React.RefObject<HTMLUListElement | null>;

/**
 * The Metrics tab's blocks, on a grid of equal cells, each where the project
 * put it.
 *
 * For whoever may arrange it, a block is dragged to move it — the whole tile,
 * as a card is on the board — and lands in the cell under it, gaps and all;
 * whatever it lands on is pushed down out of its way. It is stretched from its
 * corner, a cell at a time. Each change is saved for the whole project as soon
 * as it is let go, and shown at once rather than when the server has answered.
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
  const arranging = useArranging(view, columns);
  const byId = new Map(view.metrics.map((metric) => [metric.id, metric]));
  // On a screen too narrow for the layout, it is drawn as near to it as fits
  // and left alone: arranging it there would undo it for every wider screen.
  const canArrange = view.canManage && arranging.isAsLaidOut;
  const landing = (active: Active): Cell | null =>
    cellOf({ active, grid: grid.current, columns, blocks: arranging.before });
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    // Held a moment before it lifts, so a finger on a block still scrolls the
    // tab: on a phone the blocks are most of it.
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: cellByCell(grid, columns), keyboardCodes: KEYS }),
  );
  const carriedMetric = arranging.carried === null ? undefined : byId.get(arranging.carried);

  return (
    <>
      {view.canManage && !arranging.isAsLaidOut && (
        <p className={styles.arrangeHint}>Widen the window to arrange.</p>
      )}

      <DndContext
        sensors={sensors}
        accessibility={{
          announcements: announcementsFor(byId, landing),
          screenReaderInstructions,
        }}
        onDragStart={(event) => {
          arranging.pickUp(String(event.active.id));
        }}
        onDragMove={(event) => {
          const cell = landing(event.active);

          if (cell !== null) arranging.carry(cell);
        }}
        onDragEnd={arranging.putDown}
        onDragCancel={arranging.putBack}
      >
        <div className={styles.frame}>
          {arranging.isMoving && <Cells columns={columns} rows={bottomOf(arranging.shown)} />}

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
                  canArrange={canArrange}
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
        </div>

        <DragOverlay dropAnimation={null}>
          {carriedMetric !== undefined && (
            <div className={styles.carried}>
              <MetricTile metric={carriedMetric} onOpen={() => undefined} />
            </div>
          )}
        </DragOverlay>
      </DndContext>
    </>
  );
}

const screenReaderInstructions = {
  draggable:
    'To move a block, press space, use the arrow keys, and press space again. Escape puts it back.',
};

/** The grid's empty cells, drawn under the blocks while one is moved, so it is plain where it can go. */
function Cells({ columns, rows }: { columns: number; rows: number }): React.JSX.Element {
  return (
    <span
      className={styles.cells}
      style={{ '--columns': String(columns) } as React.CSSProperties}
      aria-hidden
    >
      {Array.from({ length: columns * rows }, (_, index) => (
        <span key={index} className={styles.cell} />
      ))}
    </span>
  );
}

/** A block being moved or stretched: which, the tab as it was, and the tab as it would be. */
interface Moving {
  readonly metricId: string;
  readonly start: readonly PlacedBlock[];
  readonly shown: readonly PlacedBlock[];
  /** Carried under the pointer, rather than stretched from its corner. */
  readonly isCarried: boolean;
}

/**
 * The tab's layout while it is being arranged: what is drawn, the block being
 * moved, and what a drag or a stretch does to it.
 */
function useArranging(view: MetricsView, columns: number) {
  const arrange = useArrangeMetrics();
  const { showError } = useDisplay();
  const saved = blocksOf(view.metrics);
  /** The layout as last arranged here, until the server says the same. */
  const [arranged, setArranged] = useState<readonly PlacedBlock[] | null>(null);
  const [moving, setMoving] = useState<Moving | null>(null);
  const layout = layOut(arranged ?? saved, columns);

  if (arranged !== null && moving === null && !arrange.isPending && isSettled(arranged, saved)) {
    setArranged(null);
  }

  const finish = (next: readonly PlacedBlock[]): void => {
    setMoving(null);

    if (isSameLayout(next, layout.blocks)) {
      return;
    }

    setArranged(next);
    arrange.mutate(
      {
        projectId: view.project.id,
        blocks: next.map(({ metricId, column, row, width, height }) => ({
          metricId,
          column,
          row,
          width,
          height,
        })),
      },
      {
        onError: (error) => {
          // Back to what the server last said, which is still the truth.
          setArranged(null);
          showError(describeFailure(error));
        },
      },
    );
  };

  return {
    shown: moving?.shown ?? layout.blocks,
    /** The tab before the block now moving was touched: where the cell it lands in is worked out from. */
    before: moving?.start ?? layout.blocks,
    isAsLaidOut: layout.isAsLaidOut,
    isMoving: moving !== null,
    carried: moving?.isCarried === true ? moving.metricId : null,
    pickUp: (metricId: string): void => {
      setMoving({ metricId, start: layout.blocks, shown: layout.blocks, isCarried: true });
    },
    carry: (cell: Cell): void => {
      setMoving((before) =>
        before === null ? null : { ...before, shown: moveTo(before.start, before.metricId, cell) },
      );
    },
    putDown: (): void => {
      if (moving !== null) finish(moving.shown);
    },
    putBack: (): void => {
      setMoving(null);
    },
    stretch: (metricId: string, size: BlockSize | null): void => {
      if (size === null) {
        setMoving(null);
        return;
      }

      const start = moving?.start ?? layout.blocks;

      setMoving({
        metricId,
        start,
        shown: resizeTo(start, { metricId, size }, columns),
        isCarried: false,
      });
    },
    stretched: (metricId: string, size: BlockSize): void => {
      finish(resizeTo(moving?.start ?? layout.blocks, { metricId, size }, columns));
    },
  };
}

/**
 * Whether the layout arranged here can be let go of: the server says the same
 * now, or the blocks are no longer the same ones — tracked or removed in
 * another tab — and what the server says is the newer truth.
 */
function isSettled(arranged: readonly Block[], saved: readonly Block[]): boolean {
  const ids = new Set(saved.map((block) => block.metricId));

  return (
    isSameLayout(arranged, saved) ||
    arranged.length !== saved.length ||
    arranged.some((block) => !ids.has(block.metricId))
  );
}

/**
 * The cell the block being carried would land in: where its copy under the
 * pointer is, against the grid's top-left corner, rounded to the nearest.
 */
function cellOf(carrying: {
  readonly active: Active;
  readonly grid: HTMLUListElement | null;
  readonly columns: number;
  /** The tab as it was before the block was picked up. */
  readonly blocks: readonly PlacedBlock[];
}): Cell | null {
  const { active, grid, columns, blocks } = carrying;
  const carried = active.rect.current.translated;
  const block = blocks.find((each) => each.metricId === String(active.id));

  if (grid === null || carried === null || block === undefined) {
    return null;
  }

  const corner = grid.getBoundingClientRect();

  return cellUnder({
    offset: { x: carried.left - corner.left, y: carried.top - corner.top },
    step: stepOf(grid, columns),
    width: block.width,
    columns,
    lastRow: bottomOf(blocks.filter((each) => each !== block)),
  });
}

/** From the keyboard, a carried block moves a whole cell for each arrow pressed. */
function cellByCell(grid: GridRef, columns: number): KeyboardCoordinateGetter {
  return (event, { currentCoordinates }) => {
    const step = arrowStep(event.code);

    if (step === null || grid.current === null) {
      return undefined;
    }

    const cell = stepOf(grid.current, columns);

    return {
      x: currentCoordinates.x + step.x * cell.across,
      y: currentCoordinates.y + step.y * cell.down,
    };
  };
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

function announcementsFor(
  byId: ReadonlyMap<string, MetricSummary>,
  landing: (active: Active) => Cell | null,
): Announcements {
  const name = (id: string | number): string => nameOf(byId.get(String(id)));

  return {
    onDragStart: ({ active }) => `Picked up ${name(active.id)}.`,
    onDragMove: ({ active }) => {
      const cell = landing(active);

      return cell === null
        ? undefined
        : `${name(active.id)}: column ${String(cell.column + 1)}, row ${String(cell.row + 1)}.`;
    },
    onDragOver: () => undefined,
    onDragEnd: ({ active }) => `${name(active.id)} put down.`,
    onDragCancel: ({ active }) => `${name(active.id)} put back where it was.`,
  };
}

interface MetricBlockProps {
  readonly metric: MetricSummary;
  readonly block: PlacedBlock;
  readonly columns: number;
  readonly canArrange: boolean;
  readonly isCarried: boolean;
  readonly grid: GridRef;
  readonly onOpen: () => void;
  /** The size it is being pulled to, or null when the pull was abandoned. */
  readonly onStretch: (size: BlockSize | null) => void;
  readonly onStretched: (size: BlockSize) => void;
}

/** One block: its tile, in the cells it covers, and its corner for whoever may stretch it. */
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
  const draggable = useDraggable({ id: metric.id, disabled: !canArrange });

  return (
    <li
      ref={draggable.setNodeRef}
      className={styles.block}
      data-carried={isCarried}
      style={{
        gridColumn: `${String(block.column + 1)} / span ${String(block.width)}`,
        gridRow: `${String(block.row + 1)} / span ${String(block.height)}`,
      }}
    >
      <MetricTile
        metric={metric}
        onOpen={onOpen}
        dragProps={canArrange ? { ...draggable.attributes, ...draggable.listeners } : undefined}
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
      room: columns - block.column,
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
