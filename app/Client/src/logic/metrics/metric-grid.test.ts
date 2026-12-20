import { LAYOUT_BLOCK_LIMITS, METRIC_BLOCK_LIMITS, type BlockLimits } from '@lpm/shared';
import { describe, expect, it } from 'vitest';

import {
  blocksOf,
  cellUnder,
  columnsAcross,
  isSameLayout,
  layOut,
  moveTo,
  resizeTo,
  sizeAfterKey,
  sizeAfterStretch,
  type Block,
  type PlacedBlock,
} from './metric-grid.js';

const notYetPut = (blockId: string, width = 1, height = 4): Block => ({
  blockId,
  limits: METRIC_BLOCK_LIMITS,
  width,
  height,
  column: null,
  row: null,
});

/** A block put in a cell: a measure one column by four rows, unless it is given another shape. */
const put = (
  blockId: string,
  cell: { column: number; row: number },
  shape: { width?: number; height?: number; limits?: BlockLimits } = {},
): PlacedBlock => ({
  blockId,
  limits: METRIC_BLOCK_LIMITS,
  width: 1,
  height: 4,
  ...shape,
  ...cell,
});

/** Each block as `id@column,row`, in the order they read. */
const spots = (blocks: readonly PlacedBlock[]): string[] =>
  blocks.map((block) => `${block.blockId}@${String(block.column)},${String(block.row)}`);

describe('GIVEN the width the Metrics tab has', () => {
  describe('WHEN its columns are worked out', () => {
    it('THEN as many fit as are at least 240 pixels wide, and a phone has one', () => {
      expect(columnsAcross(1_100)).toBe(4);
      expect(columnsAcross(494)).toBe(2);
      expect(columnsAcross(360)).toBe(1);
      expect(columnsAcross(0)).toBe(1);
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

      expect(spots(layout.blocks)).toEqual(['overview@0,0', 'open@2,0', 'core@0,4', 'main@2,4']);
      expect(layout.isAsLaidOut).toBe(true);
    });
  });
});

describe('GIVEN a tab arranged with gaps in it', () => {
  const TAB = [
    { ...put('overview', { column: 0, row: 0 }, { width: 2, height: 8 }) },
    { ...put('core', { column: 2, row: 0 }, { width: 1, height: 3 }) },
    { ...put('open', { column: 3, row: 0 }) },
  ];

  describe('WHEN it is laid out on a grid wide enough for it', () => {
    it('THEN every block sits where it was put, and one added since goes under them all', () => {
      const layout = layOut([...TAB, notYetPut('blocked')], 4);

      expect(spots(layout.blocks)).toEqual(['overview@0,0', 'core@2,0', 'open@3,0', 'blocked@0,8']);
      expect(layout.isAsLaidOut).toBe(true);
    });
  });

  describe('WHEN a block is put under another, where a gap was', () => {
    it('THEN it sits there, and nothing else moves', () => {
      const moved = moveTo(layOut(TAB, 4).blocks, 'open', { column: 2, row: 3 });

      expect(spots(moved)).toEqual(['overview@0,0', 'core@2,0', 'open@2,3']);
    });
  });

  describe('WHEN a block is put where another one is', () => {
    it('THEN the one it lands on is pushed down out of its way, and the gap it left stays', () => {
      const moved = moveTo(layOut(TAB, 4).blocks, 'open', { column: 2, row: 1 });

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

  describe('WHEN it is laid out on a grid too narrow for it', () => {
    it('THEN the blocks are pulled in and stacked in the order they read, and not rearranged there', () => {
      const layout = layOut(TAB, 1);

      expect(spots(layout.blocks)).toEqual(['overview@0,0', 'core@0,8', 'open@0,11']);
      expect(layout.blocks[0]?.width).toBe(1);
      expect(layout.isAsLaidOut).toBe(false);
    });
  });

  describe('WHEN it is compared with what the project saved', () => {
    it('THEN a block in another cell or at another size is a different layout', () => {
      const laid = layOut(TAB, 4).blocks;

      expect(isSameLayout(laid, TAB)).toBe(true);
      expect(isSameLayout(moveTo(laid, 'open', { column: 2, row: 3 }), TAB)).toBe(false);
      expect(
        isSameLayout(resizeTo(laid, { blockId: 'open', size: { width: 1, height: 5 } }, 4), TAB),
      ).toBe(false);
      expect(isSameLayout(laid, [...TAB, notYetPut('blocked')])).toBe(false);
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
    it('THEN each is held to the sizes its kind may be', () => {
      const blocks = blocksOf({
        metrics: [],
        layoutBlocks: [
          { ...laid, kind: 'divider' },
          { ...laid, id: 'aim', kind: 'goal', column: null, row: null },
        ],
      });

      expect(blocks.map((block) => [block.blockId, block.limits])).toEqual([
        ['board', LAYOUT_BLOCK_LIMITS.divider],
        ['aim', LAYOUT_BLOCK_LIMITS.goal],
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

      expect(spots(layout.blocks)).toEqual(['main@0,0', 'restored@1,2', 'divider@0,6']);
      expect(layout.isAsLaidOut).toBe(true);
    });
  });
});
