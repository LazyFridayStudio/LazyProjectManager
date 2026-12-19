import { describe, expect, it } from 'vitest';

import { judgeDiscordAnswer, MOST_ATTEMPTS, type DiscordAnswer } from './discord-answer.js';

const NOW = new Date('2026-12-19T10:00:00.000Z');

function answer(overrides: Partial<DiscordAnswer>): DiscordAnswer {
  return { status: 200, code: null, message: null, retryAfterSeconds: null, ...overrides };
}

function secondsLater(seconds: number): Date {
  return new Date(NOW.getTime() + seconds * 1000);
}

describe('GIVEN Discord has answered a message', () => {
  describe('WHEN it took it', () => {
    it('THEN it was sent', () => {
      expect(judgeDiscordAnswer(answer({ status: 200 }), { attempts: 0, now: NOW })).toEqual({
        kind: 'sent',
      });
      expect(judgeDiscordAnswer(answer({ status: 204 }), { attempts: 3, now: NOW }).kind).toBe(
        'sent',
      );
    });
  });

  describe('WHEN it asked for a moment', () => {
    it('THEN the message waits as long as it was asked, and that is not a try', () => {
      expect(
        judgeDiscordAnswer(answer({ status: 429, retryAfterSeconds: 2.5 }), {
          attempts: 0,
          now: NOW,
        }),
      ).toMatchObject({ kind: 'retry', at: secondsLater(2.5), counts: false });
    });

    it('THEN with no time given it waits a few seconds, and never more than an hour', () => {
      expect(judgeDiscordAnswer(answer({ status: 429 }), { attempts: 0, now: NOW })).toMatchObject({
        at: secondsLater(5),
      });
      expect(
        judgeDiscordAnswer(answer({ status: 429, retryAfterSeconds: 86_400 }), {
          attempts: 0,
          now: NOW,
        }),
      ).toMatchObject({ at: secondsLater(3600) });
    });
  });

  describe('WHEN it was having a bad moment, or could not be reached', () => {
    it('THEN the message is tried again, waiting longer each time', () => {
      expect(judgeDiscordAnswer(answer({ status: 502 }), { attempts: 0, now: NOW })).toMatchObject({
        kind: 'retry',
        at: secondsLater(30),
        counts: true,
      });
      expect(judgeDiscordAnswer(answer({ status: null }), { attempts: 2, now: NOW })).toMatchObject(
        { kind: 'retry', at: secondsLater(120), counts: true },
      );
    });

    it('THEN after enough tries it is given up on, and says why', () => {
      const outcome = judgeDiscordAnswer(answer({ status: 503 }), {
        attempts: MOST_ATTEMPTS - 1,
        now: NOW,
      });

      expect(outcome).toMatchObject({ kind: 'failed', aboutThePost: false });
      expect(outcome.kind === 'failed' && outcome.reason).toMatch(/503, 6 times/);
    });
  });

  describe('WHEN the webhook is gone', () => {
    it('THEN it is not tried again, and the reason says to connect a new one', () => {
      for (const gone of [answer({ status: 401 }), answer({ status: 404, code: 10_015 })]) {
        const outcome = judgeDiscordAnswer(gone, { attempts: 0, now: NOW });

        expect(outcome).toMatchObject({ kind: 'failed', aboutThePost: false });
        expect(outcome.kind === 'failed' && outcome.reason).toMatch(/connect it again/);
      }
    });

    it('THEN a webhook no longer allowed to post says so', () => {
      expect(
        judgeDiscordAnswer(answer({ status: 403, code: 50_013 }), { attempts: 0, now: NOW }),
      ).toMatchObject({ kind: 'failed', aboutThePost: false });
    });
  });

  describe('WHEN the post is gone or locked', () => {
    it('THEN it is not tried again, and the failure is about that post', () => {
      expect(
        judgeDiscordAnswer(answer({ status: 404, code: 10_003 }), { attempts: 0, now: NOW }),
      ).toMatchObject({
        kind: 'failed',
        aboutThePost: true,
        reason: expect.stringMatching(/find/) as unknown,
      });
      expect(
        judgeDiscordAnswer(answer({ status: 403, code: 160_005 }), { attempts: 0, now: NOW }),
      ).toMatchObject({
        kind: 'failed',
        aboutThePost: true,
        reason: expect.stringMatching(/locked/) as unknown,
      });
    });
  });

  describe('WHEN it refused the message for some other reason', () => {
    it("THEN it is not tried again, and Discord's own words are kept, cut short", () => {
      const outcome = judgeDiscordAnswer(
        answer({ status: 400, code: 50_035, message: `Invalid Form Body ${'x'.repeat(400)}` }),
        { attempts: 0, now: NOW },
      );

      expect(outcome).toMatchObject({ kind: 'failed', aboutThePost: true });
      expect(outcome.kind === 'failed' && outcome.reason).toMatch(
        /^Discord refused the message \(400\): Invalid Form Body/,
      );
      expect(outcome.kind === 'failed' && outcome.reason.length).toBeLessThanOrEqual(200);
    });
  });
});
