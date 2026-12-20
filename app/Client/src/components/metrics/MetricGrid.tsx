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
import { isBetweenColumns, type MetricsView } from '@lpm/shared';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import { describeFailure } from '../../api/failure-messages.js';
import { joinClassNames } from '../../lib/join-class-names.js';
import {
  arrowStep,
  blocksOf,
  bottomOf,
  cellUnder,
  drawnOn,
  edgeUnder,
  gridAt,
  isSameLayout,
  moveTo,
  resizeTo,
  sizeAfterKey,
  sizeAfterStretch,
  stepOf,
  type Block,
  type BlockSize,
  type Cell,
  type GridSize,
  type PlacedBlock,
} from '../../logic/metrics/metric-grid.js';
import { cardRangeOf, offeredRange } from '../../logic/metrics/metric-ranges.js';
import { useArrangeMetrics } from '../../logic/metrics/use-metrics.js';
import { useDisplay, useEntersInTurn, useStage, type Stage } from '../ui/index.js';
import { BlockBin, type Piece } from './BlockBin.js';
import { LayoutTile, nameOfLayoutBlock } from './LayoutTile.js';
import styles from './MetricsScreen.module.css';
import { MetricTile } from './MetricTile.js';

/** Space picks a block up and puts it down: Enter is what opens it, as a click does. */
const KEYS = { start: ['Space'], cancel: ['Escape'], end: ['Space'] };

type GridRef = React.RefObject<HTMLUListElement | null>;

type DragProps = React.HTMLAttributes<HTMLButtonElement>;

/** Whether a piece is a vertical divider: a line down the gap between columns. */
function isLine(piece: Piece | undefined): boolean {
  return piece?.kind === 'layout' && isBetweenColumns(piece.block.kind);
}

function piecesOf(view: MetricsView): ReadonlyMap<string, Piece> {
  return new Map<string, Piece>([
    ...view.metrics.map((metric): [string, Piece] => [metric.id, { kind: 'metric', metric }]),
    ...view.layoutBlocks.map((block): [string, Piece] => [block.id, { kind: 'layout', block }]),
  ]);
}

/**
 * The Metrics tab's blocks, on a grid of equal cells, each where the project
 * put it.
 *
 * The grid is twelve columns on every screen, drawn at the width the tab has,
 * so a layout keeps its shape everywhere. On a tab too narrow for it, a
 * phone's, the blocks go one under another instead, and are not arranged there:
 * a phone is no place to lay out a tab everybody else sees twelve columns wide.
 *
 * The measures and the dividers, headings, notes and goals laying them out are
 * all blocks alike. The tab is only read until whoever may change it turns
 * editing on. Then the grid's cells show, and a block is dragged to move it —
 * the whole tile, as a card is on the board — and lands in the cell under it,
 * gaps and all; whatever it lands on is pushed down out of its way. It is
 * stretched from its corner, a cell at a time, as far as its kind may be, and
 * taken off the tab from the bin on its other corner. Each change is saved for
 * the whole project as soon as it is let go, and shown at once rather than when
 * the server has answered.
 *
 * A vertical divider is drawn in the gap between two columns rather than in a
 * cell, and is dragged from one column edge to another.
 *
 * As the tab opens, its blocks land in a wave from the top-left corner, and
 * one further down lands when it is scrolled to.
 */
export function MetricGrid({
  view,
  isEditing,
  onOpen,
  onEditLayout,
}: {
  view: MetricsView;
  /**
   * Whether the tab is being changed, by whoever may: only then are its blocks
   * moved, stretched, opened to change and taken off. Otherwise it is read.
   */
  isEditing: boolean;
  onOpen: (metricId: string) => void;
  /** Opens a divider, heading, note or goal to change. */
  onEditLayout: (blockId: string) => void;
}): React.JSX.Element {
  const grid = useRef<HTMLUListElement>(null);
  const stage = useStage();
  const size = useGridSize(grid);
  const arranging = useArranging(view, size);
  const byId = piecesOf(view);
  const tileOf = (piece: Piece, dragProps?: DragProps): React.JSX.Element => (
    <PieceTile
      piece={piece}
      view={view}
      isEditing={isEditing}
      onOpen={onOpen}
      onEditLayout={onEditLayout}
      dragProps={dragProps}
    />
  );
  const canArrange = isEditing && !size.isStacked;
  const landing = (active: Active): Cell | null =>
    cellOf({ active, grid: grid.current, size, blocks: arranging.before });
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    // Held a moment before it lifts, so a finger on a block still scrolls the
    // tab: on a phone the blocks are most of it.
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: cellByCell(size), keyboardCodes: KEYS }),
  );
  const carried = arranging.carried === null ? undefined : byId.get(arranging.carried);

  return (
    <>
      {isEditing && size.isStacked && (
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
          {canArrange && <Cells size={size} rows={bottomOf(arranging.shown)} />}

          {/* `display: grid` takes the list role off a `ul` in Chromium. */}
          <ul
            ref={grid}
            className={styles.blocks}
            role="list"
            aria-label="Metrics"
            style={drawnAt(size)}
          >
            {arranging.shown.map((block) => {
              const piece = byId.get(block.blockId);
              const name = nameOf(piece, byId);

              return piece === undefined ? null : (
                <MetricBlock
                  key={block.blockId}
                  name={name}
                  block={block}
                  size={size}
                  canArrange={canArrange}
                  isCarried={block.blockId === arranging.carried}
                  stage={stage}
                  tile={(dragProps) => tileOf(piece, dragProps)}
                  bin={isEditing && <BlockBin piece={piece} name={name} />}
                  onStretch={(size) => {
                    arranging.stretch(block.blockId, size);
                  }}
                  onStretched={(size) => {
                    arranging.stretched(block.blockId, size);
                  }}
                />
              );
            })}
          </ul>
        </div>

        <DragOverlay dropAnimation={null}>
          {carried !== undefined && (
            <div className={joinClassNames(styles.carried, isLine(carried) && styles.carriedLine)}>
              {tileOf(carried)}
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

/** The grid's columns, rows and gaps, as the tab's stylesheet draws them, at the size it is drawn. */
function drawnAt(size: GridSize): React.CSSProperties {
  return {
    '--columns': String(size.columns),
    '--row': `${String(size.row)}px`,
    '--gap': `${String(size.gap)}px`,
  } as React.CSSProperties;
}

/** The grid's empty cells, drawn under the blocks while the tab is arranged, so it is plain where a block can go. */
function Cells({ size, rows }: { size: GridSize; rows: number }): React.JSX.Element {
  return (
    <span className={styles.cells} style={drawnAt(size)} aria-hidden>
      {Array.from({ length: size.columns * rows }, (_, index) => (
        <span key={index} className={styles.cell} />
      ))}
    </span>
  );
}

/**
 * A block's tile: a measure's, which opens it, or a layout block's, which opens
 * to change while the tab is being edited and otherwise presses through to the
 * block a goal aims at.
 */
function PieceTile({
  piece,
  view,
  isEditing,
  onOpen,
  onEditLayout,
  dragProps,
}: {
  piece: Piece;
  view: MetricsView;
  isEditing: boolean;
  onOpen: (metricId: string) => void;
  onEditLayout: (blockId: string) => void;
  dragProps: DragProps | undefined;
}): React.JSX.Element {
  if (piece.kind === 'metric') {
    const range = cardRangeOf(piece.metric.range, view);

    return (
      <MetricTile
        metric={piece.metric}
        range={range}
        isOwnRange={range.id !== offeredRange(view.range, view.readEveryMinutes).id}
        dragProps={dragProps}
        onOpen={() => {
          onOpen(piece.metric.id);
        }}
      />
    );
  }

  const { block } = piece;
  const metric = view.metrics.find((each) => each.id === block.goal?.metricId);
  const onPress = isEditing
    ? () => {
        onEditLayout(block.id);
      }
    : metric === undefined
      ? null
      : () => {
          onOpen(metric.id);
        };

  return <LayoutTile block={block} metric={metric} onPress={onPress} dragProps={dragProps} />;
}

/** A block being moved or stretched: which, the tab as it was, and the tab as it would be. */
interface Moving {
  readonly blockId: string;
  readonly start: readonly PlacedBlock[];
  readonly shown: readonly PlacedBlock[];
  /** Carried under the pointer, rather than stretched from its corner. */
  readonly isCarried: boolean;
}

/**
 * The tab's layout while it is being arranged: what is drawn, the block being
 * moved, and what a drag or a stretch does to it.
 */
function useArranging(view: MetricsView, drawn: GridSize) {
  const arrange = useArrangeMetrics();
  const { showError } = useDisplay();
  const saved = blocksOf(view);
  /** The layout as last arranged here, until the server says the same. */
  const [arranged, setArranged] = useState<readonly PlacedBlock[] | null>(null);
  const [moving, setMoving] = useState<Moving | null>(null);
  const { columns } = drawn;
  const layout = drawnOn(arranged ?? saved, drawn);

  if (arranged !== null && moving === null && !arrange.isPending && isSettled(arranged, saved)) {
    setArranged(null);
  }

  const finish = (next: readonly PlacedBlock[]): void => {
    setMoving(null);

    if (isSameLayout(next, layout)) {
      return;
    }

    setArranged(next);
    arrange.mutate(
      {
        projectId: view.project.id,
        blocks: next.map(({ blockId, column, row, width, height }) => ({
          blockId,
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
    shown: moving?.shown ?? layout,
    /** The tab before the block now moving was touched: where the cell it lands in is worked out from. */
    before: moving?.start ?? layout,
    isMoving: moving !== null,
    carried: moving?.isCarried === true ? moving.blockId : null,
    pickUp: (blockId: string): void => {
      setMoving({ blockId, start: layout, shown: layout, isCarried: true });
    },
    carry: (cell: Cell): void => {
      setMoving((before) =>
        before === null ? null : { ...before, shown: moveTo(before.start, before.blockId, cell) },
      );
    },
    putDown: (): void => {
      if (moving !== null) finish(moving.shown);
    },
    putBack: (): void => {
      setMoving(null);
    },
    stretch: (blockId: string, size: BlockSize | null): void => {
      if (size === null) {
        setMoving(null);
        return;
      }

      const start = moving?.start ?? layout;

      setMoving({
        blockId,
        start,
        shown: resizeTo(start, { blockId, size }, columns),
        isCarried: false,
      });
    },
    stretched: (blockId: string, size: BlockSize): void => {
      finish(resizeTo(moving?.start ?? layout, { blockId, size }, columns));
    },
  };
}

/**
 * Whether the layout arranged here can be let go of: the server says the same
 * now, or the blocks are no longer the same ones — tracked or removed in
 * another tab — and what the server says is the newer truth.
 */
function isSettled(arranged: readonly Block[], saved: readonly Block[]): boolean {
  const ids = new Set(saved.map((block) => block.blockId));

  return (
    isSameLayout(arranged, saved) ||
    arranged.length !== saved.length ||
    arranged.some((block) => !ids.has(block.blockId))
  );
}

/**
 * The cell the block being carried would land in: where its copy under the
 * pointer is, against the grid's top-left corner, rounded to the nearest. A
 * vertical divider lands on the nearest column edge instead.
 */
function cellOf(carrying: {
  readonly active: Active;
  readonly grid: HTMLUListElement | null;
  readonly size: GridSize;
  /** The tab as it was before the block was picked up. */
  readonly blocks: readonly PlacedBlock[];
}): Cell | null {
  const { active, grid, size, blocks } = carrying;
  const { columns, gap } = size;
  const carried = active.rect.current.translated;
  const block = blocks.find((each) => each.blockId === String(active.id));

  if (grid === null || carried === null || block === undefined) {
    return null;
  }

  const corner = grid.getBoundingClientRect();
  const offset = { x: carried.left - corner.left, y: carried.top - corner.top };
  const step = stepOf(size);
  const lastRow = bottomOf(blocks.filter((each) => each !== block));

  return block.isBetween
    ? edgeUnder({ offset, step, gap, columns, lastRow })
    : cellUnder({ offset, step, width: block.width, columns, lastRow });
}

/** From the keyboard, a carried block moves a whole cell for each arrow pressed. */
function cellByCell(size: GridSize): KeyboardCoordinateGetter {
  return (event, { currentCoordinates }) => {
    const step = arrowStep(event.code);

    if (step === null) {
      return undefined;
    }

    const cell = stepOf(size);

    return {
      x: currentCoordinates.x + step.x * cell.across,
      y: currentCoordinates.y + step.y * cell.down,
    };
  };
}

/** The grid at the width it has, measured as it is resized. */
function useGridSize(grid: GridRef): GridSize {
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const node = grid.current;

    if (node === null) {
      return undefined;
    }

    const measure = (): void => {
      setWidth(node.clientWidth);
    };
    const observer = new ResizeObserver(measure);

    measure();
    observer.observe(node);

    return () => {
      observer.disconnect();
    };
  }, [grid]);

  return gridAt(width);
}

/** What a block is called, to somebody moving it without seeing it. */
function nameOf(piece: Piece | undefined, byId: ReadonlyMap<string, Piece>): string {
  if (piece === undefined) {
    return 'The block';
  }

  if (piece.kind === 'layout') {
    const aimedAt = piece.block.goal === null ? undefined : byId.get(piece.block.goal.metricId);

    return nameOfLayoutBlock(piece.block, aimedAt?.kind === 'metric' ? aimedAt.metric : undefined);
  }

  const { metric } = piece;

  return metric.scope === null ? metric.title : `${metric.title}, ${metric.scope}`;
}

function announcementsFor(
  byId: ReadonlyMap<string, Piece>,
  landing: (active: Active) => Cell | null,
): Announcements {
  const name = (id: string | number): string => nameOf(byId.get(String(id)), byId);
  // A vertical divider's column is the one whose left edge it runs down.
  const across = (id: string | number, cell: Cell): string =>
    isLine(byId.get(String(id)))
      ? `between columns ${String(cell.column)} and ${String(cell.column + 1)}`
      : `column ${String(cell.column + 1)}`;

  return {
    onDragStart: ({ active }) => `Picked up ${name(active.id)}.`,
    onDragMove: ({ active }) => {
      const cell = landing(active);

      return cell === null
        ? undefined
        : `${name(active.id)}: ${across(active.id, cell)}, row ${String(cell.row + 1)}.`;
    },
    onDragOver: () => undefined,
    onDragEnd: ({ active }) => `${name(active.id)} put down.`,
    onDragCancel: ({ active }) => `${name(active.id)} put back where it was.`,
  };
}

interface MetricBlockProps {
  /** What the block is called, for its corner's label. */
  readonly name: string;
  readonly block: PlacedBlock;
  /** The grid as it is drawn now. */
  readonly size: GridSize;
  readonly canArrange: boolean;
  readonly isCarried: boolean;
  /** Where the block waits to land as the tab opens. */
  readonly stage: Stage;
  /** The block's tile, given what picks it up for whoever may arrange the tab. */
  readonly tile: (dragProps: DragProps | undefined) => React.ReactNode;
  /** What takes it off the tab, while the tab is being edited. */
  readonly bin: React.ReactNode;
  /** The size it is being pulled to, or null when the pull was abandoned. */
  readonly onStretch: (size: BlockSize | null) => void;
  readonly onStretched: (size: BlockSize) => void;
}

/**
 * One block: its tile, in the cells it covers, and while the tab is being
 * edited, its bin and the corner it is stretched from. A vertical divider is
 * drawn in the gap after the column to its left, covering none of that
 * column's cell.
 */
function MetricBlock({
  name,
  block,
  size,
  canArrange,
  isCarried,
  stage,
  tile,
  bin,
  onStretch,
  onStretched,
}: MetricBlockProps): React.JSX.Element {
  const draggable = useDraggable({ id: block.blockId, disabled: !canArrange });
  const node = useRef<HTMLLIElement | null>(null);
  const { setNodeRef } = draggable;
  // The same element is what is dragged and what lands as the tab opens.
  const ref = useCallback(
    (element: HTMLLIElement | null) => {
      node.current = element;
      setNodeRef(element);
    },
    [setNodeRef],
  );

  useEntersInTurn(node, stage);

  return (
    <li
      ref={ref}
      className={joinClassNames(styles.block, block.isBetween && styles.between)}
      data-arranged={canArrange}
      data-carried={isCarried}
      style={{
        gridColumn: block.isBetween
          ? `${String(block.column)} / span 1`
          : `${String(block.column + 1)} / span ${String(block.width)}`,
        gridRow: `${String(block.row + 1)} / span ${String(block.height)}`,
      }}
    >
      {tile(canArrange ? { ...draggable.attributes, ...draggable.listeners } : undefined)}
      {bin}
      {canArrange && (
        <StretchCorner
          name={name}
          block={block}
          size={size}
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
  name,
  block,
  size,
  onStretch,
  onStretched,
}: Omit<
  MetricBlockProps,
  'canArrange' | 'isCarried' | 'stage' | 'tile' | 'bin'
>): React.JSX.Element {
  const pull = useRef<Pull | null>(null);
  const sizeAt = (event: React.PointerEvent, from: Pull): BlockSize =>
    sizeAfterStretch({
      from: from.from,
      moved: { x: event.clientX - from.x, y: event.clientY - from.y },
      step: from.step,
      room: size.columns - block.column,
      limits: block.limits,
    });

  return (
    <button
      type="button"
      className={styles.stretch}
      aria-label={
        block.isBetween
          ? `Lengthen ${name}, ${String(block.height)} rows`
          : `Resize ${name}, ${String(block.width)} by ${String(block.height)}`
      }
      title={
        block.isBetween
          ? 'Drag to lengthen, or use the arrow keys'
          : 'Drag to resize, or use the arrow keys'
      }
      onPointerDown={(event) => {
        if (event.button !== 0) return;

        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        pull.current = {
          x: event.clientX,
          y: event.clientY,
          from: block,
          step: stepOf(size),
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
        <path
          d={block.isBetween ? 'M2.5 4h5M2.5 7h5' : 'M9 3 3 9M9 6 6 9'}
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    </button>
  );
}
