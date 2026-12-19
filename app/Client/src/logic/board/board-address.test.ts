import { describe, expect, it } from 'vitest';

import {
  boardQueryParams,
  boardViewKey,
  readBoardId,
  storedBoardKey,
  taskListKey,
} from './board-address.js';

const SPRINT = '6ffafe22-a4d9-4bb8-b335-2d6e2910d903';
const BASE_URL = 'http://localhost:24571';

describe('GIVEN a board somebody looked at last time in a project', () => {
  describe('WHEN it was kept', () => {
    it('THEN opens that board', () => {
      expect(readBoardId(SPRINT)).toBe(SPRINT);
    });
  });

  describe('WHEN nothing was ever kept', () => {
    it('THEN opens the main board', () => {
      expect(readBoardId(null)).toBeUndefined();
    });
  });

  describe('WHEN what was kept is not a board id', () => {
    it('THEN opens the main board rather than asking for one the server would refuse', () => {
      expect(readBoardId('QOL sprint')).toBeUndefined();
      expect(readBoardId('')).toBeUndefined();
    });
  });

  describe('WHEN two projects each keep one', () => {
    it('THEN each is kept under its own project', () => {
      expect(storedBoardKey('saltmarsh')).not.toBe(storedBoardKey('rimworldmods'));
    });
  });
});

describe('GIVEN the boards of one project in the cache', () => {
  describe('WHEN the main board and a sprint board are both asked for', () => {
    it('THEN each is kept apart, so one is never drawn for the other', () => {
      expect(
        boardViewKey(BASE_URL, { slug: 'saltmarsh', boardId: undefined, search: '' }),
      ).not.toEqual(boardViewKey(BASE_URL, { slug: 'saltmarsh', boardId: SPRINT, search: '' }));
    });
  });

  describe('WHEN one board is asked for whole and then searched', () => {
    it('THEN the two answers are kept apart, so the whole board is never drawn as the search', () => {
      const whole = { slug: 'saltmarsh', boardId: SPRINT, search: '' };
      const searched = { ...whole, search: 'crane' };

      expect(boardViewKey(BASE_URL, whole)).not.toEqual(boardViewKey(BASE_URL, searched));
      expect(taskListKey(BASE_URL, whole)).not.toEqual(taskListKey(BASE_URL, searched));
    });
  });

  describe('WHEN the project is refreshed by its prefix', () => {
    const prefix = ['board', BASE_URL, 'saltmarsh'];

    it('THEN every board of it begins with that prefix', () => {
      expect(
        boardViewKey(BASE_URL, { slug: 'saltmarsh', boardId: SPRINT, search: '' }).slice(0, 3),
      ).toEqual(prefix);
      expect(
        boardViewKey(BASE_URL, { slug: 'saltmarsh', boardId: undefined, search: '' }).slice(0, 3),
      ).toEqual(prefix);
    });

    it('THEN a searched board begins with it too, so a change to a card reaches it', () => {
      expect(
        boardViewKey(BASE_URL, { slug: 'saltmarsh', boardId: SPRINT, search: 'crane' }).slice(0, 3),
      ).toEqual(prefix);
    });

    it('THEN every task list of it begins with the task list prefix', () => {
      expect(
        taskListKey(BASE_URL, { slug: 'saltmarsh', boardId: SPRINT, search: '' }).slice(0, 4),
      ).toEqual(['board', BASE_URL, 'tasks', 'saltmarsh']);
    });
  });
});

describe('GIVEN a board on screen being asked of the server', () => {
  describe('WHEN it is searched', () => {
    it('THEN the search is sent beside the board', () => {
      expect(boardQueryParams({ slug: 'saltmarsh', boardId: SPRINT, search: 'crane' })).toEqual({
        slug: 'saltmarsh',
        boardId: SPRINT,
        search: 'crane',
      });
    });
  });

  describe('WHEN it is not', () => {
    it('THEN no search is sent, so the whole board is asked for as it always was', () => {
      expect(boardQueryParams({ slug: 'saltmarsh', boardId: undefined, search: '' }).search).toBe(
        undefined,
      );
    });
  });
});
