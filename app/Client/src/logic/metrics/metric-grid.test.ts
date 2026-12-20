import { describe, expect, it } from 'vitest';

import {
  columnsAcross,
  isSameLayout,
  moveBlock,
  resizeBlock,
  sizeAfterKey,
  sizeAfterStretch,
  spanAcross,
  type Block,
} from './metric-grid.js';

const block = (metricId: string, width = 1, height = 4): Block => ({ metricId, width, height });

const TAB = [block('open'), block('core', 2), block('overview')];

const ids = (blocks: readonly Block[]): string[] => blocks.map((each) => each.metricId);

describe('GIVEN the width the Metrics tab has', () => {
  describe('WHEN its columns are worked out', () => {
    it('THEN as many fit as are at least 240 pixels wide, and a phone has one', () => {
      expect(columnsAcross(1_100)).toBe(4);
      expect(columnsAcross(494)).toBe(2);
      expect(columnsAcross(360)).toBe(1);
      expect(columnsAcross(0)).toBe(1);
    });
  });

  describe('WHEN a block is wider than the grid', () => {
    it('THEN it spans every column there is, and keeps the width it was given', () => {
      expect(spanAcross({ width: 4, height: 4 }, 2)).toBe(2);
      expect(spanAcross({ width: 1, height: 4 }, 2)).toBe(1);
    });
  });
});

describe('GIVEN the blocks of a tab', () => {
  describe('WHEN one is dragged onto another', () => {
    it('THEN it takes that place, and the rest keep their order', () => {
      expect(ids(moveBlock(TAB, 'overview', 'open'))).toEqual(['overview', 'open', 'core']);
      expect(ids(moveBlock(TAB, 'open', 'overview'))).toEqual(['core', 'overview', 'open']);
    });

    it('THEN dropping it on itself, or on nothing there, changes nothing', () => {
      expect(moveBlock(TAB, 'core', 'core')).toEqual(TAB);
      expect(moveBlock(TAB, 'core', 'gone')).toEqual(TAB);
    });
  });

  describe('WHEN one is stretched', () => {
    it('THEN only that block changes size', () => {
      expect(resizeBlock(TAB, 'core', { width: 3, height: 6 })).toEqual([
        block('open'),
        block('core', 3, 6),
        block('overview'),
      ]);
    });

    it('THEN the layout is no longer the one the project saved', () => {
      expect(isSameLayout(TAB, [...TAB])).toBe(true);
      expect(isSameLayout(TAB, resizeBlock(TAB, 'core', { width: 3, height: 4 }))).toBe(false);
      expect(isSameLayout(TAB, moveBlock(TAB, 'overview', 'open'))).toBe(false);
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
          columns: 4,
        }),
      ).toEqual({ width: 2, height: 5 });
      expect(
        sizeAfterStretch({
          from: { width: 2, height: 4 },
          moved: { x: -100, y: -40 },
          step,
          columns: 4,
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
          columns: 3,
        }),
      ).toEqual({ width: 3, height: 8 });
      expect(
        sizeAfterStretch({
          from: { width: 1, height: 3 },
          moved: { x: -2_000, y: -2_000 },
          step,
          columns: 4,
        }),
      ).toEqual({ width: 1, height: 2 });
    });
  });

  describe('WHEN a narrow screen draws it narrower than it was given and it is only made taller', () => {
    it('THEN it keeps the width it was given, for the wider screens', () => {
      expect(
        sizeAfterStretch({
          from: { width: 4, height: 4 },
          moved: { x: 10, y: 90 },
          step,
          columns: 2,
        }),
      ).toEqual({ width: 4, height: 5 });
    });
  });

  describe('WHEN its corner is pressed with the arrow keys', () => {
    it('THEN each key stretches it a cell, and any other key does nothing', () => {
      expect(sizeAfterKey({ width: 1, height: 4 }, 'ArrowRight')).toEqual({ width: 2, height: 4 });
      expect(sizeAfterKey({ width: 1, height: 4 }, 'ArrowUp')).toEqual({ width: 1, height: 3 });
      expect(sizeAfterKey({ width: 1, height: 2 }, 'ArrowUp')).toEqual({ width: 1, height: 2 });
      expect(sizeAfterKey({ width: 1, height: 4 }, 'Enter')).toBeNull();
    });
  });
});
