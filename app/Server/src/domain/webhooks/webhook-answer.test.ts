import type { WebhookKind } from '@lpm/shared';
import { describe, expect, it } from 'vitest';

import { judgeWebhookAnswer, MOST_ATTEMPTS, type WebhookAnswer } from './webhook-answer.js';

const NOW = new Date('2026-12-19T10:00:00.000Z');

function answer(overrides: Partial<WebhookAnswer>): WebhookAnswer {
  return { status: 200, code: null, message: null, retryAfterSeconds: null, ...overrides };
}

function judge(given: Partial<WebhookAnswer>, kind: WebhookKind = 'discord', attempts = 0) {
  return judgeWebhookAnswer(answer(given), { kind, attempts, now: NOW });
}

function secondsLater(seconds: number): Date {
  return new Date(NOW.getTime() + seconds * 1000);
}

describe('GIVEN a platform has answered a message', () => {
  describe('WHEN it took it', () => {
    it('THEN it was sent, whichever platform it was', () => {
      expect(judge({ status: 200 })).toEqual({ kind: 'sent' });
      expect(judge({ status: 204 }, 'json', 3).kind).toBe('sent');
      expect(judge({ status: 200, message: 'ok' }, 'slack').kind).toBe('sent');
    });
  });

  describe('WHEN it asked for a moment', () => {
    it('THEN the message waits as long as it was asked, and that is not a try', () => {
      expect(judge({ status: 429, retryAfterSeconds: 2.5 })).toMatchObject({
        kind: 'retry',
        at: secondsLater(2.5),
        counts: false,
      });
      expect(judge({ status: 429, retryAfterSeconds: 30 }, 'slack')).toMatchObject({
        at: secondsLater(30),
        reason: 'Slack asked for a moment before the next message.',
      });
    });

    it('THEN with no time given it waits a few seconds, and never more than an hour', () => {
      expect(judge({ status: 429 })).toMatchObject({ at: secondsLater(5) });
      expect(judge({ status: 429, retryAfterSeconds: 86_400 })).toMatchObject({
        at: secondsLater(3600),
      });
    });
  });

  describe('WHEN it was having a bad moment, or could not be reached', () => {
    it('THEN the message is tried again, waiting longer each time', () => {
      expect(judge({ status: 502 })).toMatchObject({
        kind: 'retry',
        at: secondsLater(30),
        counts: true,
      });
      expect(judge({ status: null }, 'json', 2)).toMatchObject({
        kind: 'retry',
        at: secondsLater(120),
        counts: true,
        reason: 'The webhook could not be reached. Trying again shortly.',
      });
    });

    it('THEN after enough tries it is given up on, and says why', () => {
      const outcome = judge({ status: 503 }, 'discord', MOST_ATTEMPTS - 1);

      expect(outcome).toMatchObject({ kind: 'failed', aboutTheTarget: false });
      expect(outcome.kind === 'failed' && outcome.reason).toMatch(/503, 6 times/);
    });
  });
});

describe('GIVEN Discord refused a message', () => {
  it('THEN a webhook that is gone is not tried again, and the reason says to give it a new URL', () => {
    for (const gone of [{ status: 401 }, { status: 404, code: 10_015 }]) {
      const outcome = judge(gone);

      expect(outcome).toMatchObject({ kind: 'failed', aboutTheTarget: false });
      expect(outcome.kind === 'failed' && outcome.reason).toMatch(/give this webhook its URL/);
    }
  });

  it('THEN a webhook no longer allowed to post says so', () => {
    expect(judge({ status: 403, code: 50_013 })).toMatchObject({
      kind: 'failed',
      aboutTheTarget: false,
    });
  });

  it('THEN a post that is gone or locked is the failure of that post', () => {
    expect(judge({ status: 404, code: 10_003 })).toMatchObject({
      kind: 'failed',
      aboutTheTarget: true,
      reason: expect.stringMatching(/find/) as unknown,
    });
    expect(judge({ status: 403, code: 160_005 })).toMatchObject({
      kind: 'failed',
      aboutTheTarget: true,
      reason: expect.stringMatching(/locked/) as unknown,
    });
  });

  it("THEN anything else keeps Discord's own words, cut short", () => {
    const outcome = judge({
      status: 400,
      code: 50_035,
      message: `Invalid Form Body ${'x'.repeat(400)}`,
    });

    expect(outcome).toMatchObject({ kind: 'failed', aboutTheTarget: true });
    expect(outcome.kind === 'failed' && outcome.reason).toMatch(
      /^Discord refused the message \(400\): Invalid Form Body/,
    );
    expect(outcome.kind === 'failed' && outcome.reason.length).toBeLessThanOrEqual(200);
  });
});

describe('GIVEN Slack refused a message', () => {
  it('THEN a webhook that was removed or switched off is the webhook failing, by its word', () => {
    for (const [status, word] of [
      [404, 'no_service'],
      [403, 'invalid_token'],
      [404, 'channel_not_found'],
      [403, 'action_prohibited'],
    ] as const) {
      expect(judge({ status, message: word }, 'slack')).toMatchObject({
        kind: 'failed',
        aboutTheTarget: false,
        reason: expect.stringContaining(`(${word})`) as unknown,
      });
    }
  });

  it('THEN a thread it would not reply in is that thread failing', () => {
    expect(judge({ status: 400, message: 'invalid_thread_ts' }, 'slack')).toMatchObject({
      kind: 'failed',
      aboutTheTarget: true,
    });
  });

  it('THEN a message it would not take says what it said', () => {
    expect(judge({ status: 400, message: 'invalid_payload' }, 'slack')).toMatchObject({
      kind: 'failed',
      reason: 'Slack refused the message (400): invalid_payload',
    });
  });
});

describe('GIVEN a JSON webhook refused a message', () => {
  it('THEN an address that has gone or will not have it is the webhook failing', () => {
    for (const status of [401, 403, 404, 410]) {
      expect(judge({ status }, 'json')).toMatchObject({ kind: 'failed', aboutTheTarget: false });
    }
  });

  it('THEN anything else it said no to is kept, in its own words', () => {
    expect(judge({ status: 422, message: 'card.title is missing' }, 'json')).toMatchObject({
      kind: 'failed',
      reason: 'The webhook refused the message (422): card.title is missing',
    });
  });
});
