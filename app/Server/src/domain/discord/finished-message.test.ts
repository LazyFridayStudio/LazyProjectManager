import { describe, expect, it } from 'vitest';

import {
  DISCORD_MESSAGE_LIMIT,
  MOST_PARTS_NAMED,
  writeFinishedMessage,
  type PostPart,
} from './finished-message.js';

const GULLS = { title: 'Gulls steal the bread', boardName: 'Bugs' };

function part(title: string, done: boolean, boardName = 'Bugs'): PostPart {
  return { title, boardName, done };
}

describe('GIVEN a card that answers a Discord post has been finished', () => {
  describe('WHEN it is the only card the post is about', () => {
    it("THEN the post is told it's all done", () => {
      expect(
        writeFinishedMessage({
          finished: GULLS,
          parts: [part(GULLS.title, true)],
          namesBoards: false,
        }),
      ).toBe("✅ **Done:** Gulls steal the bread\nThat's everything in this post done.");
    });
  });

  describe('WHEN other parts of the post are still to do', () => {
    it('THEN it says how many are done and names what is left, with their boards', () => {
      expect(
        writeFinishedMessage({
          finished: GULLS,
          parts: [
            part(GULLS.title, true),
            part('Bread respawns', false, 'QOL sprint'),
            part('Gull sounds', false),
          ],
          namesBoards: true,
        }),
      ).toBe(
        [
          '✅ **Done:** Gulls steal the bread (Bugs)',
          '1 of 3 parts of this post is done. Still to do:',
          '• Bread respawns (QOL sprint)',
          '• Gull sounds (Bugs)',
        ].join('\n'),
      );
    });

    it('THEN a project with one board is not told its name on every line', () => {
      expect(
        writeFinishedMessage({
          finished: GULLS,
          parts: [part('Already done', true), part(GULLS.title, true), part('Gull sounds', false)],
          namesBoards: false,
        }),
      ).toBe(
        [
          '✅ **Done:** Gulls steal the bread',
          '2 of 3 parts of this post are done. Still to do:',
          '• Gull sounds',
        ].join('\n'),
      );
    });
  });

  describe('WHEN it was the last part of several', () => {
    it('THEN it says the whole post is done', () => {
      expect(
        writeFinishedMessage({
          finished: GULLS,
          parts: [part('One', true), part('Two', true), part(GULLS.title, true)],
          namesBoards: false,
        }),
      ).toBe(
        '✅ **Done:** Gulls steal the bread\nThat was the last part: all 3 parts of this post are done.',
      );
    });
  });

  describe('WHEN the post became a great many cards', () => {
    it('THEN ten are named and the rest are counted', () => {
      const left = Array.from({ length: 14 }, (_, index) =>
        part(`Part ${String(index + 1)}`, false),
      );
      const message = writeFinishedMessage({
        finished: GULLS,
        parts: [part(GULLS.title, true), ...left],
        namesBoards: false,
      });
      const lines = message.split('\n');

      expect(lines.filter((line) => line.startsWith('• '))).toHaveLength(MOST_PARTS_NAMED);
      expect(lines.at(-1)).toBe('…and 4 more');
    });

    it('THEN long titles are cut, and the message stays under what Discord takes', () => {
      const long = 'A very long title that goes on and on '.repeat(20);
      const message = writeFinishedMessage({
        finished: { title: long, boardName: 'B'.repeat(200) },
        parts: [
          part(long, true),
          ...Array.from({ length: 40 }, () => part(long, false, 'C'.repeat(200))),
        ],
        namesBoards: true,
      });

      expect(message.length).toBeLessThanOrEqual(DISCORD_MESSAGE_LIMIT);
      expect(message.split('\n').at(-1)).toMatch(/^…and \d+ more$/);
    });
  });

  describe("WHEN a title has Discord's formatting, a link or lines in it", () => {
    it('THEN it is shown as written, on one line, and cannot format or link anything', () => {
      const message = writeFinishedMessage({
        finished: {
          title: '**Bold** _claim_ [here](https://x.example) <@123>\n# Heading',
          boardName: 'B',
        },
        parts: [],
        namesBoards: false,
      });

      expect(message.split('\n')[0]).toBe(
        '✅ **Done:** \\*\\*Bold\\*\\* \\_claim\\_ \\[here\\](https://x.example) \\<@123\\> # Heading',
      );
    });
  });
});
