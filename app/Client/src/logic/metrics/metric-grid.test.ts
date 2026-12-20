import { LAYOUT_BLOCK_LIMITS, METRIC_BLOCK_LIMITS, type BlockLimits } from '@lpm/shared';
import { describe, expect, it } from 'vitest';

import {
  blocksOf,
  cellUnder,
  drawnOn,
  edgeUnder,
  gridAt,
  isSameLayout,
  layOut,
  moveTo,
  resizeTo,
  sizeAfterKey,
  sizeAfterStretch,
  stackUp,
  stepOf,
  type Block,
  type PlacedBlock,
} from './metric-grid.js';

const notYetPut = (blockId: string, width = 1, height = 4): Block => ({
  blockId,
  limits: METRIC_BLOCK_LIMITS,
  isBetween: false,
  width,
  height,
  column: null,
  row: null,
});

/** A block put in a cell: a measure one column by four rows, unless it is given another shape. */
const put = (
  blockId: string,
  cell: { column: number; row: number },
  shape: { width?: number; height?: number; limits?: BlockLimits; isBetween?: boolean } = {},
): PlacedBlock => ({
  blockId,
  limits: METRIC_BLOCK_LIMITS,
  isBetween: false,
  width: 1,
  height: 4,
  ...shape,
  ...cell,
});

/** Each block as `id@column,row`, in the order they read. */
const spots = (blocks: readonly PlacedBlock[]): string[] =>
  blocks.map((block) => `${block.blockId}@${String(block.column)},${String(block.row)}`);

describe('GIVEN the width the Metrics tab has', () => {
  describe('WHEN it is as wide as the grid at full size', () => {
    it('THEN it has twelve columns, each 252 pixels across, with rows 76 tall and 14 between', () => {
      expect(gridAt(3_178)).toEqual({
        columns: 12,
        column: 252,
        row: 76,
        gap: 14,
        isStacked: false,
      });
    });
  });

  describe('WHEN it is half as wide, or twice', () => {
    it('THEN it still has twelve columns, and they, the rows and the gaps all scale with it', () => {
      expect(gridAt(1_589)).toEqual({
        columns: 12,
        column: 126,
        row: 38,
        gap: 7,
        isStacked: false,
      });
      expect(gridAt(6_356)).toEqual({
        columns: 12,
        column: 504,
        row: 152,
        gap: 28,
        isStacked: false,
      });
    });
  });

  describe('WHEN it is so narrow the gaps would almost close', () => {
    it('THEN the gaps stop at six pixels, and a cell keeps its shape', () => {
      const grid = gridAt(1_000);

      expect(grid.gap).toBe(6);
      expect(grid.column).toBeCloseTo((1_000 - 66) / 12);
      expect(grid.row / grid.column).toBeCloseTo(76 / 252);
    });
  });

  describe('WHEN it is narrower than 700 pixels, a phone', () => {
    it('THEN its blocks are stacked, across all of it, with rows at their full size', () => {
      expect(gridAt(699)).toEqual({ columns: 1, column: 699, row: 76, gap: 14, isStacked: true });
      expect(gridAt(0).isStacked).toBe(true);
      expect(gridAt(700).isStacked).toBe(false);
    });
  });

  describe('WHEN a block is moved a cell', () => {
    it('THEN it travels a cell and the gap after it, across and down', () => {
      expect(stepOf(gridAt(1_589))).toEqual({ across: 133, down: 45 });
    });
  });
});

describe('GIVEN a tab nobody has arranged', () => {
  describe('WHEN it is laid out', () => {
    it('THEN every block goes in the first gap it fits, across each row in turn', () => {
      const layout = layOut(
        [notYetPut('overview', 2), notYetPut('open'), notYetPut('core', 2), notYetPut('main')],
        3,
      );

      expect(spots(layout)).toEqual(['overview@0,0', 'open@2,0', 'core@0,4', 'main@2,4']);
    });
  });
});

describe('GIVEN a tab arranged with gaps in it', () => {
  const TAB = [
    { ...put('overview', { column: 0, row: 0 }, { width: 2, height: 8 }) },
    { ...put('core', { column: 2, row: 0 }, { width: 1, height: 3 }) },
    { ...put('open', { column: 3, row: 0 }) },
  ];

  describe('WHEN it is laid out', () => {
    it('THEN every block sits where it was put, and one added since goes under them all', () => {
      const layout = layOut([...TAB, notYetPut('blocked')], 4);

      expect(spots(layout)).toEqual(['overview@0,0', 'core@2,0', 'open@3,0', 'blocked@0,8']);
    });
  });

  describe('WHEN a block is put under another, where a gap was', () => {
    it('THEN it sits there, and nothing else moves', () => {
      const moved = moveTo(layOut(TAB, 4), 'open', { column: 2, row: 3 });

      expect(spots(moved)).toEqual(['overview@0,0', 'core@2,0', 'open@2,3']);
    });
  });

  describe('WHEN a block is put where another one is', () => {
    it('THEN the one it lands on is pushed down out of its way, and the gap it left stays', () => {
      const moved = moveTo(layOut(TAB, 4), 'open', { column: 2, row: 1 });

      expect(spots(moved)).toEqual(['overview@0,0', 'open@2,1', 'core@2,5']);
    });

    it('THEN one pushed onto a third pushes that one down as well', () => {
      const stacked = [
        put('top', { column: 0, row: 0 }),
        put('middle', { column: 0, row: 4 }),
        put('under', { column: 0, row: 8 }),
        put('carried', { column: 1, row: 0 }),
      ];

      expect(spots(moveTo(stacked, 'carried', { column: 0, row: 2 }))).toEqual([
        'carried@0,2',
        'top@0,6',
        'middle@0,10',
        'under@0,14',
      ]);
    });
  });

  describe('WHEN a block is stretched over the one below it', () => {
    it('THEN that one is pushed down, and the block stops at the grid’s right edge', () => {
      const stretched = resizeTo(
        [put('core', { column: 2, row: 0 }), put('open', { column: 2, row: 4 })],
        { blockId: 'core', size: { width: 4, height: 6 } },
        4,
      );

      expect(stretched).toEqual([
        put('core', { column: 2, row: 0 }, { width: 2, height: 6 }),
        put('open', { column: 2, row: 6 }),
      ]);
    });
  });

  describe('WHEN it is stacked on a phone', () => {
    it('THEN its blocks go one under another in the order they read, each as tall as it is', () => {
      const stacked = stackUp([...TAB, notYetPut('blocked')]);

      expect(spots(stacked)).toEqual(['overview@0,0', 'core@0,8', 'open@0,11', 'blocked@0,15']);
      expect(stacked.map((block) => block.width)).toEqual([1, 1, 1, 1]);
    });
  });

  describe('WHEN it is compared with what the project saved', () => {
    it('THEN a block in another cell or at another size is a different layout', () => {
      const laid = layOut(TAB, 4);

      expect(isSameLayout(laid, TAB)).toBe(true);
      expect(isSameLayout(moveTo(laid, 'open', { column: 2, row: 3 }), TAB)).toBe(false);
      expect(
        isSameLayout(resizeTo(laid, { blockId: 'open', size: { width: 1, height: 5 } }, 4), TAB),
      ).toBe(false);
      expect(isSameLayout(laid, [...TAB, notYetPut('blocked')])).toBe(false);
    });
  });
});

describe('GIVEN a tab laid out on the twelve columns every screen has', () => {
  const rule = (blockId: string, row: number): PlacedBlock =>
    put(blockId, { column: 0, row }, { width: 12, height: 1, limits: LAYOUT_BLOCK_LIMITS.divider });
  const TAB = [
    put('overview', { column: 0, row: 0 }, { width: 4 }),
    put(
      'line',
      { column: 4, row: 0 },
      { limits: LAYOUT_BLOCK_LIMITS.verticalDivider, isBetween: true },
    ),
    put('board', { column: 11, row: 0 }),
    rule('ui', 4),
    put('item', { column: 9, row: 5 }, { width: 3, height: 7 }),
  ];

  describe('WHEN it is drawn', () => {
    it('THEN every block is where it was put, the right-hand column and its line included', () => {
      expect(spots(layOut(TAB, 12))).toEqual([
        'overview@0,0',
        'line@4,0',
        'board@11,0',
        'ui@0,4',
        'item@9,5',
      ]);
    });
  });

  describe('WHEN a block runs past the grid’s right edge, which the server never saves', () => {
    it('THEN it is pulled in to the edge, and cut to the grid if it is wider', () => {
      const layout = layOut(
        [
          put('over', { column: 10, row: 0 }, { width: 4 }),
          put(
            'wide',
            { column: 2, row: 4 },
            { width: 14, height: 1, limits: LAYOUT_BLOCK_LIMITS.divider },
          ),
        ],
        12,
      );

      expect(
        layout.map((block) => `${block.blockId}@${String(block.column)} ${String(block.width)}`),
      ).toEqual(['over@8 4', 'wide@0 12']);
    });
  });

  describe('WHEN it is drawn on a screen at any width', () => {
    it('THEN a desktop’s is laid out on its twelve columns, and a phone’s stacked', () => {
      expect(spots(drawnOn(TAB, gridAt(1_366)))).toEqual(spots(layOut(TAB, 12)));
      expect(spots(drawnOn(TAB, gridAt(390)))).toEqual(spots(stackUp(TAB)));
    });
  });

  describe('WHEN it is stacked on a phone', () => {
    it('THEN its blocks go one under another across it, and its line is left out', () => {
      expect(spots(stackUp(TAB))).toEqual(['overview@0,0', 'board@0,4', 'ui@0,8', 'item@0,9']);
    });
  });
});

describe('GIVEN a block carried over the grid', () => {
  const step = { across: 254, down: 90 };

  describe('WHEN it is let go part of the way into a cell', () => {
    it('THEN it lands in the nearest cell', () => {
      expect(
        cellUnder({ offset: { x: 400, y: 300 }, step, width: 1, columns: 4, lastRow: 20 }),
      ).toEqual({ column: 2, row: 3 });
    });
  });

  describe('WHEN it is carried past the grid’s edges, or below every block', () => {
    it('THEN it lands on the grid, its whole width inside it, no lower than the row under them', () => {
      expect(
        cellUnder({ offset: { x: 2_000, y: 9_000 }, step, width: 2, columns: 4, lastRow: 12 }),
      ).toEqual({ column: 2, row: 12 });
      expect(
        cellUnder({ offset: { x: -500, y: -500 }, step, width: 1, columns: 4, lastRow: 12 }),
      ).toEqual({ column: 0, row: 0 });
    });
  });
});

describe('GIVEN a block stretched from its corner', () => {
  const step = { across: 254, down: 90 };

  describe('WHEN the pointer travels part of a cell', () => {
    it('THEN the block snaps to the nearest whole cell', () => {
      expect(
        sizeAfterStretch({
          from: { width: 1, height: 4 },
          moved: { x: 140, y: 100 },
          step,
          room: 4,
          limits: METRIC_BLOCK_LIMITS,
        }),
      ).toEqual({ width: 2, height: 5 });
      expect(
        sizeAfterStretch({
          from: { width: 2, height: 4 },
          moved: { x: -100, y: -40 },
          step,
          room: 4,
          limits: METRIC_BLOCK_LIMITS,
        }),
      ).toEqual({ width: 2, height: 4 });
    });
  });

  describe('WHEN it is pulled past what the grid allows', () => {
    it('THEN it stops at the grid’s edge, four columns at most, and two to eight rows', () => {
      expect(
        sizeAfterStretch({
          from: { width: 2, height: 4 },
          moved: { x: 2_000, y: 2_000 },
          step,
          room: 3,
          limits: METRIC_BLOCK_LIMITS,
        }),
      ).toEqual({ width: 3, height: 8 });
      expect(
        sizeAfterStretch({
          from: { width: 1, height: 3 },
          moved: { x: -2_000, y: -2_000 },
          step,
          room: 4,
          limits: METRIC_BLOCK_LIMITS,
        }),
      ).toEqual({ width: 1, height: 2 });
    });
  });

  describe('WHEN its corner is pressed with the arrow keys', () => {
    it('THEN each key stretches it a cell, and any other key does nothing', () => {
      const measure = (width: number, height: number) => ({
        width,
        height,
        limits: METRIC_BLOCK_LIMITS,
      });

      expect(sizeAfterKey(measure(1, 4), 'ArrowRight')).toEqual({ width: 2, height: 4 });
      expect(sizeAfterKey(measure(1, 4), 'ArrowUp')).toEqual({ width: 1, height: 3 });
      expect(sizeAfterKey(measure(1, 2), 'ArrowUp')).toEqual({ width: 1, height: 2 });
      expect(sizeAfterKey(measure(1, 4), 'Enter')).toBeNull();
    });
  });

  describe('WHEN it is a divider', () => {
    const divider = { width: 4, height: 1, limits: LAYOUT_BLOCK_LIMITS.divider };

    it('THEN it stays one row tall, and may stretch across the whole grid', () => {
      expect(sizeAfterKey(divider, 'ArrowDown')).toEqual({ width: 4, height: 1 });
      expect(
        sizeAfterStretch({
          from: divider,
          moved: { x: 9_000, y: 9_000 },
          step,
          room: 12,
          limits: divider.limits,
        }),
      ).toEqual({ width: 12, height: 1 });
    });
  });
});

describe('GIVEN a tab with dividers, headings, notes and goals among its measures', () => {
  const laid = {
    id: 'board',
    text: 'Board',
    goal: null,
    width: 3,
    height: 1,
    column: 0,
    row: 0,
  };

  describe('WHEN its blocks are read', () => {
    it('THEN each is held to the sizes its kind may be, and a vertical divider runs between cells', () => {
      const blocks = blocksOf({
        metrics: [],
        layoutBlocks: [
          { ...laid, kind: 'divider' },
          { ...laid, id: 'aim', kind: 'goal', column: null, row: null },
          { ...laid, id: 'line', kind: 'verticalDivider', width: 1, height: 6, column: 2 },
        ],
      });

      expect(blocks.map((block) => [block.blockId, block.limits, block.isBetween])).toEqual([
        ['board', LAYOUT_BLOCK_LIMITS.divider, false],
        ['aim', LAYOUT_BLOCK_LIMITS.goal, false],
        ['line', LAYOUT_BLOCK_LIMITS.verticalDivider, true],
      ]);
    });
  });

  describe('WHEN two blocks were left in the same cell, one put back from the bin', () => {
    it('THEN the one that reads later is drawn under the other, and the tab can still be arranged', () => {
      const layout = layOut(
        [
          put('divider', { column: 0, row: 4 }, { width: 3, height: 1 }),
          put('restored', { column: 1, row: 2 }),
          put('main', { column: 0, row: 0 }),
        ],
        3,
      );

      expect(spots(layout)).toEqual(['main@0,0', 'restored@1,2', 'divider@0,6']);
    });
  });
});

describe('GIVEN a vertical divider down the edge between two columns', () => {
  const line = (cell: { column: number; row: number }, height = 8) =>
    put('line', cell, { height, limits: LAYOUT_BLOCK_LIMITS.verticalDivider, isBetween: true });
  const TAB = [
    put('overview', { column: 0, row: 0 }),
    put('main', { column: 1, row: 0 }),
    line({ column: 1, row: 0 }),
  ];

  describe('WHEN the tab is laid out', () => {
    it('THEN it stays on its edge beside the block there, which stays in its cell', () => {
      expect(spots(layOut(TAB, 3))).toEqual(['overview@0,0', 'main@1,0', 'line@1,0']);
    });
  });

  describe('WHEN a block is moved onto its edge, or it is moved over blocks', () => {
    it('THEN neither pushes the other', () => {
      const laid = layOut(TAB, 3);

      expect(spots(moveTo(laid, 'overview', { column: 1, row: 2 }))).toEqual([
        'line@1,0',
        'overview@1,2',
        'main@1,6',
      ]);
      expect(spots(moveTo(laid, 'line', { column: 2, row: 0 }))).toEqual([
        'overview@0,0',
        'main@1,0',
        'line@2,0',
      ]);
    });
  });

  describe('WHEN one was added and not put anywhere yet', () => {
    it('THEN it runs down the first edge at the foot of the tab', () => {
      const added = { ...notYetPut('line', 1, 4), isBetween: true };

      expect(spots(layOut([...TAB.slice(0, 2), added], 3))).toEqual([
        'overview@0,0',
        'main@1,0',
        'line@1,4',
      ]);
    });
  });

  describe('WHEN its edge is past the grid, or the tab is stacked on a phone', () => {
    it('THEN it is left out, there being no edge of its to run down', () => {
      const wide = [...TAB, line({ column: 3, row: 0 }, 4)].map((block, index) =>
        index === 3 ? { ...block, blockId: 'far' } : block,
      );

      expect(spots(layOut(wide, 3))).toEqual(['overview@0,0', 'main@1,0', 'line@1,0']);
      expect(spots(stackUp([{ ...notYetPut('line', 1, 4), isBetween: true }]))).toEqual([]);
    });
  });

  describe('WHEN it is carried and let go', () => {
    const step = { across: 254, down: 90 };

    it('THEN it lands on the nearest edge inside the grid, never the grid’s own', () => {
      // The gap before column 2 starts at 494.
      const gap = 14;

      expect(edgeUnder({ offset: { x: 480, y: 95 }, step, gap, columns: 4, lastRow: 9 })).toEqual({
        column: 2,
        row: 1,
      });
      expect(
        edgeUnder({ offset: { x: -300, y: 0 }, step, gap, columns: 4, lastRow: 9 }),
      ).toMatchObject({ column: 1 });
      expect(
        edgeUnder({ offset: { x: 5_000, y: 0 }, step, gap, columns: 4, lastRow: 9 }),
      ).toMatchObject({ column: 3 });
    });
  });
});
