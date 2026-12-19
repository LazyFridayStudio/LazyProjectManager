import { createTestDatabase, seedInstall, type TestDatabase } from '@lpm/database/testing';
import type { CardDetailView, WebhookRuleInput, WebhookView } from '@lpm/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createWebhookPlanner, drainDomainEvents } from '../../outbox/index.js';
import { createServer } from '../../server/create-server.js';
import { readEnvironment } from '../../server/environment.js';
import { createStubObjectStore } from '../../storage/index.js';
import { createStubRedis } from '../../testing/index.js';
import { hashPassword } from '../identity/password-hasher.js';
import { sendDueWebhookDeliveries } from './index.js';

const PASSWORD = 'correct-horse-battery';
const OWNER_EMAIL = 'jake@northwind.test';
const APP_SECRET = 'a key this test server was started with';
const BASE_URL = 'http://localhost:24571';

const DISCORD_API = 'https://discord.com/api/v10';
const GUILD = '1100000000000000001';
const FORUM = '1300000000000000003';
const OTHER_FORUM = '1300000000000000009';
const WEBHOOK_ID = '1400000000000000004';
const TOKEN = 'tok3n_SECRET-'.repeat(6);
const DISCORD_URL = `https://discord.com/api/webhooks/${WEBHOOK_ID}/${TOKEN}`;
const OTHER_URL = `https://discord.com/api/webhooks/1400000000000000008/${TOKEN}`;
const POST_A = '1200000000000000021';

// Built from parts, and nothing like a real one: three parts with dots between.
const BOT_TOKEN = ['test-bot', 'not-real', 'b0tS3CRET'.repeat(4)].join('.');
const NEW_BOT_TOKEN = ['test-bot', 'not-real', 'n3wS3CRET'.repeat(4)].join('.');
const BOT_NAME = 'LPM Closer';

const testEnvironment = readEnvironment({
  NODE_ENV: 'test',
  BASE_URL,
  APP_SECRET,
  DATABASE_URL: 'postgres://unused',
  REDIS_URL: 'redis://unused',
  S3_ENDPOINT: 'http://unused:9000',
  S3_BUCKET: 'lpm-test',
  S3_ACCESS_KEY: 'unused',
  S3_SECRET_KEY: 'unused',
});

const CLOSING: WebhookRuleInput = { event: 'card.finished', target: 'posts', closePost: true };

function postUrl(threadId: string): string {
  return `https://discord.com/channels/${GUILD}/${threadId}`;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** A moment the worker would come round at, comfortably after anything was written. */
function later(seconds = 0): Date {
  return new Date(Date.now() + 60_000 + seconds * 1000);
}

interface RemoteCall {
  readonly url: string;
  readonly method: string;
  readonly body: Record<string, unknown> | null;
  readonly headers: Record<string, string>;
}

type Answer = () => Promise<Response>;

describe('GIVEN a Discord webhook with a bot that closes the posts it answers', () => {
  let testDatabase: TestDatabase;
  let server: FastifyInstance;
  let passwordHash: string;
  let ownerCookie: string;
  let projectId: string;
  let commandCount = 0;

  const redis = createStubRedis();

  /** Everything Discord was asked, in order. */
  let calls: RemoteCall[];
  /** What Discord says about the webhook, the bot and the channels the bot is asked about. */
  let webhookAnswer: (url: string) => Promise<Response>;
  let botAnswer: Answer;
  let channelAnswer: (channelId: string) => Promise<Response>;
  /** What the next messages and the next closes are answered with; success once these run out. */
  let messageAnswers: Answer[];
  let closeAnswers: Answer[];

  /** Answered by the test rather than by Discord: nothing here ever leaves the machine. */
  function remote(url: string, init?: RequestInit): Promise<Response> {
    const { method } = record(url, init);

    if (method === 'GET') {
      return asked(url);
    }

    if (method === 'PATCH') {
      return closeAnswers.shift()?.() ?? Promise.resolve(json(200, { id: POST_A }));
    }

    return messageAnswers.shift()?.() ?? Promise.resolve(json(200, { id: '1500000000000000005' }));
  }

  function record(url: string, init?: RequestInit): RemoteCall {
    const raw = typeof init?.body === 'string' ? init.body : null;
    const call: RemoteCall = {
      url,
      method: init?.method ?? 'GET',
      body: raw === null ? null : (JSON.parse(raw) as Record<string, unknown>),
      headers: (init?.headers ?? {}) as Record<string, string>,
    };

    calls.push(call);

    return call;
  }

  /** What Discord says when it is asked about the webhook, the bot or a channel. */
  function asked(url: string): Promise<Response> {
    if (url.startsWith(`${DISCORD_API}/webhooks/`)) {
      return webhookAnswer(url);
    }

    if (url === `${DISCORD_API}/users/@me`) {
      return botAnswer();
    }

    return channelAnswer(url.slice(`${DISCORD_API}/channels/`.length));
  }

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    passwordHash = await hashPassword(PASSWORD);
    server = await createServer({
      database: testDatabase.database,
      redis,
      storage: createStubObjectStore(),
      environment: testEnvironment,
      fetch: (url, init) => remote(url, init),
    });
    await server.ready();
  }, 60_000);

  afterAll(async () => {
    await server.close();
    await testDatabase.close();
  });

  beforeEach(async () => {
    await testDatabase.truncateAllTables();
    redis.forgetEverything();
    calls = [];
    messageAnswers = [];
    closeAnswers = [];
    webhookAnswer = (url) =>
      Promise.resolve(
        json(200, {
          id: WEBHOOK_ID,
          type: 1,
          name: 'LPM',
          channel_id: url.includes('1400000000000000008') ? OTHER_FORUM : FORUM,
          guild_id: GUILD,
        }),
      );
    botAnswer = () =>
      Promise.resolve(json(200, { id: '1600000000000000006', username: BOT_NAME, bot: true }));
    channelAnswer = (channelId) =>
      Promise.resolve(json(200, { id: channelId, type: 15, guild_id: GUILD }));

    await seedInstall(testDatabase.database, {
      email: OWNER_EMAIL,
      passwordHash,
      displayName: 'Jake Winters',
    });

    ownerCookie = await signIn(OWNER_EMAIL);
    projectId = (await command('projects.create', { name: 'Saltmarsh', code: 'SLTM' })).json<{
      id: string;
    }>().id;
  });

  function nextCommandId(): string {
    commandCount += 1;

    return `018f8888-0000-7000-8000-${String(commandCount).padStart(12, '0')}`;
  }

  async function signIn(email: string): Promise<string> {
    const response = await server.inject({
      method: 'POST',
      url: '/api/c/identity.signIn',
      payload: { commandId: nextCommandId(), email, password: PASSWORD },
    });
    const cookie = response.cookies.find((candidate) => candidate.name === 'lpm_session');

    if (cookie === undefined) {
      throw new Error(`${email} could not sign in.`);
    }

    return cookie.value;
  }

  async function command(name: string, body: Record<string, unknown>) {
    return server.inject({
      method: 'POST',
      url: `/api/c/${name}`,
      payload: { commandId: nextCommandId(), ...body },
      cookies: { lpm_session: ownerCookie },
    });
  }

  async function query<T>(path: string): Promise<T> {
    const response = await server.inject({
      method: 'GET',
      url: `/api/q/${path}`,
      cookies: { lpm_session: ownerCookie },
    });

    return response.json<{ data: T }>().data;
  }

  async function readWebhook(): Promise<WebhookView | undefined> {
    return (await query<{ webhooks: WebhookView[] }>(`webhooks.list?projectId=${projectId}`))
      .webhooks[0];
  }

  async function listOn(boardId: string, name: string): Promise<string> {
    const list = await testDatabase.database
      .selectFrom('list')
      .select('id')
      .where('boardId', '=', boardId)
      .where('name', '=', name)
      .executeTakeFirstOrThrow();

    return list.id;
  }

  async function makeCard(title: string): Promise<string> {
    const board = await testDatabase.database
      .selectFrom('board')
      .select('id')
      .where('projectId', '=', projectId)
      .orderBy('position')
      .executeTakeFirstOrThrow();
    const response = await command('board.createCard', {
      projectId,
      listId: await listOn(board.id, 'Backlog'),
      title,
    });

    return response.json<{ id: string }>().id;
  }

  async function finish(cardId: string): Promise<void> {
    const card = await query<CardDetailView>(`board.cardDetail?cardId=${cardId}`);
    const response = await command('board.moveCard', {
      cardId,
      toListId: await listOn(card.boardId, 'Done'),
    });

    expect(response.statusCode).toBe(200);
  }

  async function makeWebhook(body: Record<string, unknown>) {
    return command('webhooks.create', {
      projectId,
      name: 'Forum',
      kind: 'discord',
      url: DISCORD_URL,
      ...body,
    });
  }

  /** The webhook the forum wants: a bot, and one rule that tells a finished card's posts and closes them. */
  async function connectWithBot(rules: readonly WebhookRuleInput[] = [CLOSING]): Promise<string> {
    const response = await makeWebhook({ botToken: BOT_TOKEN, rules });

    expect(response.statusCode).toBe(200);

    return response.json<{ id: string }>().id;
  }

  /** A card linked to the post, and the whole of the post. */
  async function onePartPost(): Promise<string> {
    const cardId = await makeCard('Gulls steal the bread');

    await command('board.linkPost', { cardId, url: postUrl(POST_A) });

    return cardId;
  }

  async function workerPass(now = later()): Promise<void> {
    await drainDomainEvents({
      database: testDatabase.database,
      consumers: [createWebhookPlanner(testDatabase.database, { baseUrl: BASE_URL })],
      onConsumerError: (_name, _event, error) => {
        throw error;
      },
    });
    await sendDueWebhookDeliveries({
      database: testDatabase.database,
      appSecret: APP_SECRET,
      fetch: remote,
      now,
    });
  }

  function messages(): RemoteCall[] {
    return calls.filter((call) => call.method === 'POST');
  }

  function closes(): RemoteCall[] {
    return calls.filter((call) => call.method === 'PATCH');
  }

  async function deliveries() {
    return testDatabase.database
      .selectFrom('webhookDelivery')
      .select(['state', 'closePost', 'sentAt', 'closedAt', 'attempts', 'failure'])
      .orderBy('createdAt')
      .execute();
  }

  function fieldOf(response: { json: () => unknown }, field: string): string | undefined {
    return (response.json() as { fields?: Record<string, string> }).fields?.[field];
  }

  describe('WHEN a Discord webhook is given a bot', () => {
    it('THEN Discord is asked who the bot is and whether it sees the forum, and only its name is shown', async () => {
      await connectWithBot();

      const asked = calls.filter(
        (call) => call.method === 'GET' && !call.url.includes('/webhooks/'),
      );

      expect(asked.map((call) => call.url)).toEqual([
        `${DISCORD_API}/users/@me`,
        `${DISCORD_API}/channels/${FORUM}`,
      ]);
      expect(asked[0]?.headers.authorization).toBe(`Bot ${BOT_TOKEN}`);
      expect(await readWebhook()).toMatchObject({
        botName: BOT_NAME,
        rules: [{ event: 'card.finished', target: 'posts', closePost: true }],
      });
    });

    it('THEN the token is kept encrypted, and nothing anybody can read gives it back', async () => {
      await connectWithBot();

      const stored = await testDatabase.database
        .selectFrom('webhook')
        .select(['botTokenEnc', 'botName'])
        .executeTakeFirstOrThrow();
      const events = await testDatabase.database
        .selectFrom('domainEvent')
        .select('payload')
        .execute();
      const listed = await server.inject({
        method: 'GET',
        url: `/api/q/webhooks.list?projectId=${projectId}`,
        cookies: { lpm_session: ownerCookie },
      });

      expect(stored.botTokenEnc).not.toBeNull();
      expect(stored.botTokenEnc).not.toContain(BOT_TOKEN);
      expect(JSON.stringify(events)).not.toContain(BOT_TOKEN);
      expect(listed.body).not.toContain(BOT_TOKEN);
    });

    it('THEN a token Discord does not know is refused on the field, and nothing is kept', async () => {
      botAnswer = () => Promise.resolve(json(401, { message: '401: Unauthorized', code: 0 }));

      const response = await makeWebhook({ botToken: BOT_TOKEN, rules: [CLOSING] });

      expect(response.statusCode).toBe(422);
      expect(fieldOf(response, 'botToken')).toMatch(/Reset Token/);
      expect(await readWebhook()).toBeUndefined();
    });

    it('THEN a token that is somebody’s own rather than a bot’s is refused', async () => {
      botAnswer = () => Promise.resolve(json(200, { id: '17', username: 'jake' }));

      const response = await makeWebhook({ botToken: BOT_TOKEN });

      expect(response.statusCode).toBe(422);
      expect(fieldOf(response, 'botToken')).toMatch(/not a bot/);
    });

    it('THEN a bot that cannot see the forum is told what to give it, and nothing is kept', async () => {
      channelAnswer = () => Promise.resolve(json(403, { message: 'Missing Access', code: 50001 }));

      const response = await makeWebhook({ botToken: BOT_TOKEN });

      expect(response.statusCode).toBe(422);
      expect(fieldOf(response, 'botToken')).toMatch(
        /LPM Closer cannot see.*View Channel and Manage Threads/,
      );
      expect(await readWebhook()).toBeUndefined();
    });

    it('THEN a rule may not close posts until the webhook has a bot', async () => {
      const response = await makeWebhook({ rules: [CLOSING] });

      expect(response.statusCode).toBe(422);
      expect(fieldOf(response, 'rules.0.closePost')).toMatch(/needs a bot/);
    });

    it('THEN no other kind of webhook takes a bot, or closes anything', async () => {
      const withBot = await makeWebhook({
        kind: 'json',
        url: 'https://hooks.northwind.test/lpm',
        botToken: BOT_TOKEN,
      });
      const closing = await makeWebhook({
        kind: 'json',
        url: 'https://hooks.northwind.test/lpm',
        rules: [CLOSING],
      });

      expect(fieldOf(withBot, 'botToken')).toMatch(/Only a Discord webhook/);
      expect(fieldOf(closing, 'rules.0.closePost')).toMatch(/Only a Discord webhook/);
    });
  });

  describe('WHEN a webhook’s bot is changed', () => {
    it('THEN one given later lets a rule close posts, and says only that it changed', async () => {
      const webhookId = (await makeWebhook({})).json<{ id: string }>().id;

      const given = await command('webhooks.update', { webhookId, botToken: BOT_TOKEN });
      const added = await command('webhooks.addRule', { webhookId, rule: CLOSING });

      expect(given.statusCode).toBe(200);
      expect(added.statusCode).toBe(200);
      expect((await readWebhook())?.botName).toBe(BOT_NAME);

      const updated = await testDatabase.database
        .selectFrom('domainEvent')
        .select('payload')
        .where('name', '=', 'webhooks.updated')
        .executeTakeFirstOrThrow();

      expect(updated.payload).toMatchObject({ changed: ['botToken'] });
      expect(JSON.stringify(updated.payload)).not.toContain(BOT_TOKEN);
    });

    it('THEN it cannot be taken away while a rule closes posts with it, and can once none does', async () => {
      const webhookId = await connectWithBot();
      const ruleId = (await readWebhook())?.rules[0]?.id;

      const refused = await command('webhooks.update', { webhookId, botToken: null });

      expect(refused.statusCode).toBe(422);
      expect(fieldOf(refused, 'botToken')).toMatch(/closes posts with this bot/);

      await command('webhooks.updateRule', {
        ruleId,
        rule: { event: 'card.finished', target: 'posts' },
      });
      const removed = await command('webhooks.update', { webhookId, botToken: null });

      expect(removed.statusCode).toBe(200);
      expect((await readWebhook())?.botName).toBeNull();
    });

    it('THEN a new token is checked as the first was, and replaces it', async () => {
      const webhookId = await connectWithBot();
      botAnswer = () => Promise.resolve(json(200, { id: '18', username: 'New Closer', bot: true }));

      await command('webhooks.update', { webhookId, botToken: NEW_BOT_TOKEN });

      expect((await readWebhook())?.botName).toBe('New Closer');
      expect(calls.at(-2)?.headers.authorization).toBe(`Bot ${NEW_BOT_TOKEN}`);
    });

    it('THEN a new URL in another channel has the bot it has asked about that channel', async () => {
      const webhookId = await connectWithBot();
      channelAnswer = (channelId) =>
        Promise.resolve(
          channelId === OTHER_FORUM
            ? json(403, { message: 'Missing Access', code: 50001 })
            : json(200, { id: channelId }),
        );

      const moved = await command('webhooks.update', { webhookId, url: OTHER_URL });

      expect(moved.statusCode).toBe(422);
      expect(fieldOf(moved, 'botToken')).toMatch(/cannot see the webhook's channel/);
      expect(calls.at(-1)).toMatchObject({
        url: `${DISCORD_API}/channels/${OTHER_FORUM}`,
        headers: { authorization: `Bot ${BOT_TOKEN}` },
      });
    });
  });

  describe('WHEN the last card a post asked for is finished', () => {
    it('THEN the post is told, and then closed by the bot, archived but not locked', async () => {
      await connectWithBot();
      const cardId = await onePartPost();
      calls = [];

      await finish(cardId);
      await workerPass();

      expect(calls.map((call) => call.method)).toEqual(['POST', 'PATCH']);
      expect(messages()[0]?.body?.content).toMatch(/That's everything in this post done/);
      expect(closes()[0]).toMatchObject({
        url: `${DISCORD_API}/channels/${POST_A}`,
        body: { archived: true },
        headers: { authorization: `Bot ${BOT_TOKEN}` },
      });
      expect(decodeURIComponent(closes()[0]?.headers['x-audit-log-reason'] ?? '')).toMatch(
        /LazyProjectManager/,
      );
      expect(await deliveries()).toMatchObject([
        { state: 'sent', closePost: true, closedAt: expect.any(Date) as unknown, failure: null },
      ]);
    });

    it('THEN a post with a part still to do stays open, and closes with its last part', async () => {
      await connectWithBot();
      const first = await onePartPost();
      const second = await makeCard('Bread respawns');
      await command('board.linkPost', { cardId: second, url: postUrl(POST_A) });

      await finish(first);
      await workerPass();

      expect(messages()[0]?.body?.content).toMatch(/1 of 2 parts/);
      expect(closes()).toHaveLength(0);

      await finish(second);
      await workerPass(later(1));

      expect(messages()[1]?.body?.content).toMatch(/all 2 parts of this post are done/);
      expect(closes()).toHaveLength(1);
    });

    it('THEN a rule that does not close posts leaves them open', async () => {
      await connectWithBot([{ event: 'card.finished', target: 'posts' }]);
      const cardId = await onePartPost();

      await finish(cardId);
      await workerPass();

      expect(messages()).toHaveLength(1);
      expect(closes()).toHaveLength(0);
    });

    it('THEN a message Discord would not take closes nothing', async () => {
      await connectWithBot();
      const cardId = await onePartPost();
      messageAnswers = [
        () => Promise.resolve(json(404, { message: 'Unknown Channel', code: 10003 })),
      ];

      await finish(cardId);
      await workerPass();

      expect(closes()).toHaveLength(0);
      expect(await deliveries()).toMatchObject([{ state: 'failed', sentAt: null }]);
    });

    it('THEN a post somebody already closed counts as closed', async () => {
      await connectWithBot();
      const cardId = await onePartPost();
      closeAnswers = [
        () => Promise.resolve(json(400, { message: 'Thread is archived', code: 50083 })),
      ];

      await finish(cardId);
      await workerPass();

      expect(await deliveries()).toMatchObject([
        { state: 'sent', closedAt: expect.any(Date) as unknown },
      ]);
      expect((await readWebhook())?.lastFailure).toBeNull();
    });
  });

  describe('WHEN closing the post does not go', () => {
    it('THEN being asked to wait is waited out, and the message is never sent again', async () => {
      await connectWithBot();
      const cardId = await onePartPost();
      closeAnswers = [
        () =>
          Promise.resolve(json(429, { message: 'You are being rate limited.', retry_after: 2 })),
      ];

      await finish(cardId);
      await workerPass();

      expect(await deliveries()).toMatchObject([
        { state: 'pending', sentAt: expect.any(Date) as unknown, attempts: 0 },
      ]);

      await workerPass(later(30));

      expect(messages()).toHaveLength(1);
      expect(closes()).toHaveLength(2);
      expect(await deliveries()).toMatchObject([
        { state: 'sent', closedAt: expect.any(Date) as unknown },
      ]);
    });

    it('THEN Discord having a bad moment is tried again later, by itself', async () => {
      await connectWithBot();
      const cardId = await onePartPost();
      closeAnswers = [() => Promise.resolve(json(502, { message: 'Bad Gateway' }))];

      await finish(cardId);
      await workerPass();

      expect(await deliveries()).toMatchObject([
        {
          state: 'pending',
          attempts: 1,
          failure: expect.stringMatching(/Trying again/) as unknown,
        },
      ]);

      await workerPass(later(5));

      expect(closes()).toHaveLength(1);

      await workerPass(later(60));

      expect(messages()).toHaveLength(1);
      expect(closes()).toHaveLength(2);
      expect(await deliveries()).toMatchObject([{ state: 'sent' }]);
    });

    it('THEN a bot without Manage Threads is told so on the webhook, and not asked again', async () => {
      await connectWithBot();
      const cardId = await onePartPost();
      closeAnswers = [
        () => Promise.resolve(json(403, { message: 'Missing Permissions', code: 50013 })),
      ];

      await finish(cardId);
      await workerPass();
      await workerPass(later(600));

      expect(messages()).toHaveLength(1);
      expect(closes()).toHaveLength(1);
      expect(await deliveries()).toMatchObject([
        { state: 'failed', sentAt: expect.any(Date) as unknown },
      ]);
      expect((await readWebhook())?.lastFailure).toMatchObject({
        reason: expect.stringMatching(/Manage Threads/) as unknown,
        target: postUrl(POST_A),
      });
    });

    it('THEN a post that has gone is said to be, and not asked about again', async () => {
      await connectWithBot();
      const cardId = await onePartPost();
      closeAnswers = [
        () => Promise.resolve(json(404, { message: 'Unknown Channel', code: 10003 })),
      ];

      await finish(cardId);
      await workerPass();
      await workerPass(later(600));

      expect(closes()).toHaveLength(1);
      expect((await readWebhook())?.lastFailure?.reason).toMatch(/could not find the post/);
    });

    it('THEN a bot taken away after the message was written leaves the post open, quietly', async () => {
      const webhookId = await connectWithBot();
      const ruleId = (await readWebhook())?.rules[0]?.id;
      const cardId = await onePartPost();

      await finish(cardId);
      await workerPass(new Date(0));
      await command('webhooks.updateRule', {
        ruleId,
        rule: { event: 'card.finished', target: 'posts' },
      });
      await command('webhooks.update', { webhookId, botToken: null });
      await workerPass();

      expect(messages()).toHaveLength(1);
      expect(closes()).toHaveLength(0);
      expect(await deliveries()).toMatchObject([
        { state: 'sent', closedAt: null, failure: expect.stringMatching(/left open/) as unknown },
      ]);
      expect((await readWebhook())?.lastFailure).toBeNull();
    });
  });
});
