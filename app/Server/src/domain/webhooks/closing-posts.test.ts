import { describe, expect, it } from 'vitest';

import { closesThePost, type DeliveryTarget } from './card-happening.js';
import { judgeCloseAnswer } from './close-answer.js';
import type { WebhookAnswer } from './webhook-answer.js';

const NOW = new Date('2026-12-19T10:00:00.000Z');

function answer(overrides: Partial<WebhookAnswer>): WebhookAnswer {
  return { status: 200, code: null, message: null, retryAfterSeconds: null, ...overrides };
}

function judge(overrides: Partial<WebhookAnswer>, attempts = 0) {
  return judgeCloseAnswer(answer(overrides), { attempts, now: NOW });
}

const DISCORD_POST: DeliveryTarget = {
  kind: 'post',
  post: {
    platform: 'discord',
    space: '1100000000000000001',
    channelId: null,
    threadId: '1200000000000000021',
    url: 'https://discord.com/channels/1100000000000000001/1200000000000000021',
  },
};

const ALL_DONE = [
  { title: 'Gulls steal the bread', boardName: 'Main', done: true },
  { title: 'Bread respawns', boardName: 'QOL', done: true },
];

describe('GIVEN a message that went to a post', () => {
  describe('WHEN whether it closes the post is decided', () => {
    it('THEN a Discord post asked to close is closed once everything in it is done', () => {
      expect(
        closesThePost({ kind: 'discord', closePost: true, target: DISCORD_POST, parts: ALL_DONE }),
      ).toBe(true);
    });

    it('THEN a post with a part still to do stays open, as its message says', () => {
      const parts = [
        { title: 'Gulls steal the bread', boardName: 'Main', done: true },
        { title: 'Bread respawns', boardName: 'QOL', done: false },
      ];

      expect(closesThePost({ kind: 'discord', closePost: true, target: DISCORD_POST, parts })).toBe(
        false,
      );
    });

    it('THEN nothing closes without the rule asking, a Discord webhook, or a post', () => {
      expect(
        closesThePost({ kind: 'discord', closePost: false, target: DISCORD_POST, parts: ALL_DONE }),
      ).toBe(false);
      expect(
        closesThePost({ kind: 'json', closePost: true, target: DISCORD_POST, parts: ALL_DONE }),
      ).toBe(false);
      expect(
        closesThePost({
          kind: 'discord',
          closePost: true,
          target: { kind: 'channel' },
          parts: null,
        }),
      ).toBe(false);
      expect(
        closesThePost({ kind: 'discord', closePost: true, target: DISCORD_POST, parts: [] }),
      ).toBe(false);
    });
  });
});

describe('GIVEN Discord answered a bot closing a post', () => {
  describe('WHEN it took it', () => {
    it('THEN the post is closed', () => {
      expect(judge({ status: 200 })).toEqual({ kind: 'closed' });
    });

    it('THEN a post somebody had already closed counts as closed', () => {
      expect(judge({ status: 400, code: 50_083, message: 'Thread is archived' })).toEqual({
        kind: 'closed',
      });
    });
  });

  describe('WHEN it asked for a moment, or was having a bad one', () => {
    it('THEN a 429 is waited out as long as it asked, without counting as a try', () => {
      const outcome = judge({ status: 429, retryAfterSeconds: 2.5 });

      expect(outcome).toMatchObject({
        kind: 'retry',
        counts: false,
        at: new Date(NOW.getTime() + 2_500),
      });
    });

    it('THEN a 5xx or no answer is tried again later, backing off', () => {
      expect(judge({ status: 502 }, 0)).toMatchObject({
        kind: 'retry',
        counts: true,
        at: new Date(NOW.getTime() + 30_000),
      });
      expect(judge({ status: null }, 2)).toMatchObject({
        kind: 'retry',
        at: new Date(NOW.getTime() + 120_000),
      });
    });

    it('THEN after six tries the post is left open, and the webhook says so', () => {
      const outcome = judge({ status: 503 }, 5);

      expect(outcome.kind).toBe('failed');
      expect(outcome.kind === 'failed' && outcome.reason).toMatch(/left open/);
    });
  });

  describe('WHEN it said no', () => {
    it('THEN a bot missing Manage Threads is told which permission to give it, and not retried', () => {
      const outcome = judge({ status: 403, code: 50_013, message: 'Missing Permissions' });

      expect(outcome).toMatchObject({ kind: 'failed', aboutTheTarget: true });
      expect(outcome.kind === 'failed' && outcome.reason).toMatch(
        /may not close posts.*Manage Threads/,
      );
    });

    it('THEN a bot that cannot see the forum is told to be let in', () => {
      const outcome = judge({ status: 403, code: 50_001, message: 'Missing Access' });

      expect(outcome.kind === 'failed' && outcome.reason).toMatch(/cannot see.*View Channel/);
    });

    it('THEN a post that is gone is said to be, about that post', () => {
      expect(judge({ status: 404, code: 10_003 })).toMatchObject({
        kind: 'failed',
        aboutTheTarget: true,
        reason: expect.stringMatching(/could not find the post/) as unknown,
      });
    });

    it('THEN a token Discord no longer takes is the webhook’s to fix, not the post’s', () => {
      expect(judge({ status: 401 })).toMatchObject({
        kind: 'failed',
        aboutTheTarget: false,
        reason: expect.stringMatching(/bot token/) as unknown,
      });
    });

    it('THEN anything else is said in Discord’s words, cut to fit', () => {
      const outcome = judge({ status: 400, code: 50_035, message: 'x'.repeat(400) });

      expect(outcome.kind).toBe('failed');
      expect(outcome.kind === 'failed' && outcome.reason.length).toBeLessThanOrEqual(200);
    });
  });
});
