import { LAYOUT_BLOCK_LIMITS, METRIC_BLOCK_LIMITS, type BlockLimits } from '@lpm/shared';
import { describe, expect, it } from 'vitest';

import {
  blocksOf,
  cellUnder,
  edgeUnder,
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

describe('GIVEN a tab laid out on a wide screen', () => {
  const across = (prefix: string, row: number, count: number): PlacedBlock[] =>
    Array.from({ length: count }, (_, index) =>
      put(`${prefix}${String(index)}`, { column: index, row }),
    );
  const rule = (blockId: string, row: number): PlacedBlock =>
    put(blockId, { column: 0, row }, { width: 11, height: 1, limits: LAYOUT_BLOCK_LIMITS.divider });
  // Laid out eleven columns wide: an overview and four measures with a line
  // between them, then two rows of eleven items and a row of five, each under a
  // divider.
  const WIDE = [
    put('overview', { column: 0, row: 0 }, { width: 4 }),
    ...across('board', 0, 8).slice(4),
    put(
      'line',
      { column: 4, row: 0 },
      { limits: LAYOUT_BLOCK_LIMITS.verticalDivider, isBetween: true },
    ),
    rule('ui', 4),
    ...across('first', 5, 11),
    ...across('second', 9, 11),
    rule('genes', 13),
    ...across('gene', 14, 5),
  ];
  const drawnAt = (laid: readonly PlacedBlock[], blockId: string): string => {
    const block = laid.find((each) => each.blockId === blockId);

    return block === undefined
      ? 'missing'
      : `${String(block.column)},${String(block.row)} ${String(block.width)}x${String(block.height)}`;
  };

  describe('WHEN it is drawn on a grid eight columns wide', () => {
    const layout = layOut(WIDE, 8);

    it('THEN a row too wide wraps what is past the edge onto a row under it, in order', () => {
      expect(drawnAt(layout.blocks, 'first0')).toBe('0,5 1x4');
      expect(drawnAt(layout.blocks, 'first7')).toBe('7,5 1x4');
      expect(drawnAt(layout.blocks, 'first8')).toBe('0,9 1x4');
      expect(drawnAt(layout.blocks, 'first10')).toBe('2,9 1x4');
    });

    it('THEN everything under it moves down to make room, and keeps its shape', () => {
      expect(drawnAt(layout.blocks, 'second0')).toBe('0,13 1x4');
      expect(drawnAt(layout.blocks, 'second8')).toBe('0,17 1x4');
      expect(drawnAt(layout.blocks, 'genes')).toBe('0,21 8x1');
      expect(drawnAt(layout.blocks, 'gene4')).toBe('4,22 1x4');
    });

    it('THEN a row that fits is drawn as it was laid out, its line and all', () => {
      expect(drawnAt(layout.blocks, 'overview')).toBe('0,0 4x4');
      expect(drawnAt(layout.blocks, 'board7')).toBe('7,0 1x4');
      expect(drawnAt(layout.blocks, 'line')).toBe('4,0 1x4');
    });

    it('THEN a divider wider than the grid is cut to it, and the tab is not arranged there', () => {
      expect(drawnAt(layout.blocks, 'ui')).toBe('0,4 8x1');
      expect(layout.isAsLaidOut).toBe(false);
    });

    it('THEN no two blocks are drawn on top of each other', () => {
      const covering = layout.blocks.filter((block) => !block.isBetween);

      expect(
        covering.every((block, index) =>
          covering
            .slice(index + 1)
            .every(
              (other) =>
                block.column + block.width <= other.column ||
                other.column + other.width <= block.column ||
                block.row + block.height <= other.row ||
                other.row + other.height <= block.row,
            ),
        ),
      ).toBe(true);
    });
  });

  describe('WHEN it is drawn on a grid six columns wide', () => {
    const layout = layOut(WIDE, 6);

    it('THEN the measures past the edge go under the overview’s row, and the line stays between it and the first', () => {
      expect(drawnAt(layout.blocks, 'board5')).toBe('5,0 1x4');
      expect(drawnAt(layout.blocks, 'board6')).toBe('0,4 1x4');
      expect(drawnAt(layout.blocks, 'board7')).toBe('1,4 1x4');
      expect(drawnAt(layout.blocks, 'line')).toBe('4,0 1x4');
      expect(drawnAt(layout.blocks, 'ui')).toBe('0,8 6x1');
    });
  });

  describe('WHEN a line runs down the edge the wrap broke the row at', () => {
    it('THEN it is left out, there being nothing on one side of it', () => {
      const broken = WIDE.map((block) =>
        block.blockId === 'line' ? { ...block, column: 6 } : block,
      );

      expect(drawnAt(layOut(broken, 6).blocks, 'line')).toBe('missing');
    });
  });

  describe('WHEN a block would be cut in two by the edge', () => {
    it('THEN it goes whole onto the row under, and blocks sharing a column stay together', () => {
      const layout = layOut(
        [
          put('top', { column: 0, row: 0 }, { height: 2 }),
          put('under', { column: 0, row: 2 }, { height: 2 }),
          put('tall', { column: 1, row: 0 }),
          put('wide', { column: 2, row: 0 }, { width: 2 }),
        ],
        3,
      );

      expect(spots(layout.blocks)).toEqual(['top@0,0', 'tall@1,0', 'under@0,2', 'wide@0,4']);
    });
  });

  describe('WHEN a row too wide was laid out with gaps in it', () => {
    it('THEN the part that wraps keeps its gaps, starting at its first block', () => {
      const layout = layOut(
        [
          put('one', { column: 0, row: 0 }),
          put('two', { column: 2, row: 0 }),
          put('three', { column: 5, row: 0 }),
          put('four', { column: 7, row: 0 }),
        ],
        4,
      );

      expect(spots(layout.blocks)).toEqual(['one@0,0', 'two@2,0', 'three@0,4', 'four@2,4']);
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

      expect(spots(layout.blocks)).toEqual(['main@0,0', 'restored@1,2', 'divider@0,6']);
      expect(layout.isAsLaidOut).toBe(true);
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
      const layout = layOut(TAB, 3);

      expect(spots(layout.blocks)).toEqual(['overview@0,0', 'main@1,0', 'line@1,0']);
      expect(layout.isAsLaidOut).toBe(true);
    });
  });

  describe('WHEN a block is moved onto its edge, or it is moved over blocks', () => {
    it('THEN neither pushes the other', () => {
      const laid = layOut(TAB, 3).blocks;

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

      expect(spots(layOut([...TAB.slice(0, 2), added], 3).blocks)).toEqual([
        'overview@0,0',
        'main@1,0',
        'line@1,4',
      ]);
    });
  });

  describe('WHEN the tab is drawn on a grid too narrow for it, or one column wide', () => {
    it('THEN one whose edge is past the grid is left out, there being no edge of its to run down', () => {
      const wide = [...TAB, line({ column: 3, row: 0 }, 4)].map((block, index) =>
        index === 3 ? { ...block, blockId: 'far' } : block,
      );

      expect(spots(layOut(wide, 3).blocks)).toEqual(['overview@0,0', 'main@1,0', 'line@1,0']);
      expect(spots(layOut([{ ...notYetPut('line', 1, 4), isBetween: true }], 1).blocks)).toEqual(
        [],
      );
    });
  });

  describe('WHEN it is carried and let go', () => {
    const step = { across: 254, down: 90 };

    it('THEN it lands on the nearest edge inside the grid, never the grid’s own', () => {
      // The gap before column 2 starts at 494.
      expect(edgeUnder({ offset: { x: 480, y: 95 }, step, columns: 4, lastRow: 9 })).toEqual({
        column: 2,
        row: 1,
      });
      expect(edgeUnder({ offset: { x: -300, y: 0 }, step, columns: 4, lastRow: 9 })).toMatchObject({
        column: 1,
      });
      expect(edgeUnder({ offset: { x: 5_000, y: 0 }, step, columns: 4, lastRow: 9 })).toMatchObject(
        { column: 3 },
      );
    });
  });
});
