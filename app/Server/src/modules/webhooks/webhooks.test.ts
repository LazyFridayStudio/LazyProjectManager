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
import {
  planWebhookDeliveries,
  sendDueWebhookDeliveries,
  signBody,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
} from './index.js';

const PASSWORD = 'correct-horse-battery';
const OWNER_EMAIL = 'jake@northwind.test';
const APP_SECRET = 'a key this test server was started with';
const BASE_URL = 'http://localhost:24571';

const GUILD = '1100000000000000001';
const FORUM = '1300000000000000003';
const WEBHOOK_ID = '1400000000000000004';
const TOKEN = 'tok3n_SECRET-'.repeat(6);
const DISCORD_URL = `https://discord.com/api/webhooks/${WEBHOOK_ID}/${TOKEN}`;
const DISCORD_SENDS_TO = `https://discord.com/api/v10/webhooks/${WEBHOOK_ID}/${TOKEN}`;
const POST_A = '1200000000000000021';
const POST_B = '1200000000000000022';

const SLACK_TOKEN = 'xoxSlackT0kenSecret123';
const SLACK_URL = `https://hooks.slack.com/services/T0001ABCD/B0002EFGH/${SLACK_TOKEN}`;
const SLACK_CHANNEL = 'C0123ABCD';
const SLACK_THREAD = 'https://northwind.slack.com/archives/C0123ABCD/p1712345678123456';

const JSON_URL = 'https://hooks.northwind.test/lpm?key=receiver-secret';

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

const FINISHED_TO_POSTS: WebhookRuleInput = { event: 'card.finished', target: 'posts' };

function postUrl(threadId: string): string {
  return `https://discord.com/channels/${GUILD}/${threadId}`;
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

/** A moment the worker would come round at, comfortably after anything was written. */
function later(seconds = 0): Date {
  return new Date(Date.now() + 60_000 + seconds * 1000);
}

interface RemoteCall {
  readonly url: string;
  readonly method: string;
  readonly raw: string | null;
  readonly body: Record<string, unknown> | null;
  readonly headers: Record<string, string>;
}

describe('GIVEN a project that tells webhooks about its cards', () => {
  let testDatabase: TestDatabase;
  let server: FastifyInstance;
  let passwordHash: string;
  let ownerCookie: string;
  let projectId: string;
  let commandCount = 0;

  const redis = createStubRedis();

  /** Everything any platform was asked, in order. */
  let calls: RemoteCall[];
  /** What Discord says when a webhook is asked about. */
  let webhookAnswer: () => Promise<Response>;
  /** What the next messages are answered with, in order; each platform's success once these run out. */
  let messageAnswers: (() => Promise<Response>)[];

  /** Answered by the test rather than by anybody real: nothing here ever leaves the machine. */
  function remote(url: string, init?: RequestInit): Promise<Response> {
    const method = init?.method ?? 'GET';
    const raw = typeof init?.body === 'string' ? init.body : null;

    calls.push({
      url,
      method,
      raw,
      body: raw === null ? null : (JSON.parse(raw) as Record<string, unknown>),
      headers: (init?.headers ?? {}) as Record<string, string>,
    });

    if (method === 'GET') {
      return webhookAnswer();
    }

    return messageAnswers.shift()?.() ?? Promise.resolve(success(url));
  }

  function success(url: string): Response {
    if (url.startsWith('https://discord.com/')) {
      return json(200, { id: '1500000000000000005' });
    }

    return url.startsWith('https://hooks.slack.com/')
      ? new Response('ok', { status: 200 })
      : new Response(null, { status: 204 });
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
    webhookAnswer = () =>
      Promise.resolve(
        json(200, { id: WEBHOOK_ID, type: 1, name: 'LPM', channel_id: FORUM, guild_id: GUILD }),
      );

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

  async function command(name: string, body: Record<string, unknown>, cookie = ownerCookie) {
    return server.inject({
      method: 'POST',
      url: `/api/c/${name}`,
      payload: { commandId: nextCommandId(), ...body },
      cookies: { lpm_session: cookie },
    });
  }

  async function query<T>(path: string, cookie = ownerCookie): Promise<T> {
    const response = await server.inject({
      method: 'GET',
      url: `/api/q/${path}`,
      cookies: { lpm_session: cookie },
    });

    return response.json<{ data: T }>().data;
  }

  async function readCard(cardId: string): Promise<CardDetailView> {
    return query<CardDetailView>(`board.cardDetail?cardId=${cardId}`);
  }

  async function readWebhooks(): Promise<WebhookView[]> {
    return (await query<{ webhooks: WebhookView[] }>(`webhooks.list?projectId=${projectId}`))
      .webhooks;
  }

  async function readWebhook(): Promise<WebhookView | undefined> {
    return (await readWebhooks())[0];
  }

  async function boardIds(): Promise<string[]> {
    const boards = await testDatabase.database
      .selectFrom('board')
      .select('id')
      .where('projectId', '=', projectId)
      .where('archivedAt', 'is', null)
      .orderBy('position')
      .execute();

    return boards.map((board) => board.id);
  }

  async function makeBoard(name: string): Promise<string> {
    const [main] = await boardIds();

    return (await command('board.createBoard', { projectId, name, copyListsFrom: main })).json<{
      id: string;
    }>().id;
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

  async function makeCard(title: string, boardId?: string): Promise<string> {
    const board = boardId ?? (await boardIds())[0] ?? '';
    const response = await command('board.createCard', {
      projectId,
      listId: await listOn(board, 'Backlog'),
      title,
    });

    return response.json<{ id: string }>().id;
  }

  async function moveTo(cardId: string, listName: string): Promise<void> {
    const card = await readCard(cardId);
    const response = await command('board.moveCard', {
      cardId,
      toListId: await listOn(card.boardId, listName),
    });

    expect(response.statusCode).toBe(200);
  }

  async function createWebhook(body: Record<string, unknown>, cookie = ownerCookie) {
    return command('webhooks.create', { projectId, ...body }, cookie);
  }

  /** Jake's webhook: Discord, and one rule, a finished card's linked posts. */
  async function connectDiscord(rules: readonly WebhookRuleInput[] = [FINISHED_TO_POSTS]) {
    const response = await createWebhook({
      name: 'Discord',
      kind: 'discord',
      url: DISCORD_URL,
      rules,
    });

    expect(response.statusCode).toBe(200);

    return response.json<{ id: string }>().id;
  }

  async function link(cardId: string, threadId: string) {
    return command('board.linkPost', { cardId, url: postUrl(threadId) });
  }

  /** The worker's drain, with only the consumer this feature adds. */
  async function drain(): Promise<void> {
    await drainDomainEvents({
      database: testDatabase.database,
      consumers: [createWebhookPlanner(testDatabase.database, { baseUrl: BASE_URL })],
      onConsumerError: (_name, _event, error) => {
        throw error;
      },
    });
  }

  async function send(now = later()) {
    return sendDueWebhookDeliveries({
      database: testDatabase.database,
      appSecret: APP_SECRET,
      fetch: remote,
      now,
    });
  }

  /** Drained and sent, the way one pass of the worker does it. */
  async function workerPass(now = later()): Promise<void> {
    await drain();
    await send(now);
  }

  function messages(): RemoteCall[] {
    return calls.filter((call) => call.method === 'POST');
  }

  function contentOf(call: RemoteCall | undefined): string {
    const content = call?.body?.content ?? call?.body?.text;

    return typeof content === 'string' ? content : '';
  }

  async function deliveries() {
    return testDatabase.database
      .selectFrom('webhookDelivery')
      .select(['target', 'threadId', 'state', 'attempts', 'nextAttemptAt', 'failure', 'event'])
      .orderBy('createdAt')
      .orderBy('id')
      .execute();
  }

  async function eventsNamed(name: string) {
    return testDatabase.database
      .selectFrom('domainEvent')
      .select(['aggregateId', 'payload'])
      .where('name', '=', name)
      .execute();
  }

  async function addPerson(email: string, role: 'viewer' | 'member'): Promise<string> {
    const userId = (
      await command('identity.createUser', {
        email,
        displayName: role === 'viewer' ? 'Val Viewer' : 'Mira Member',
        role,
        password: PASSWORD,
      })
    ).json<{ id: string }>().id;

    await command('projects.addMember', { projectId, userId });

    return signIn(email);
  }

  /** How a message links to a card, in Discord's markup. */
  async function discordLink(cardId: string): Promise<string> {
    const card = await readCard(cardId);

    return `[${card.cardKey}](${BASE_URL}/p/${card.projectSlug}/tasks?board=${card.boardId}&card=${cardId})`;
  }

  describe('WHEN a card is linked to a post', () => {
    it('THEN a Discord post shows on its panel, written the one way', async () => {
      const cardId = await makeCard('Gulls steal the bread');

      const response = await command('board.linkPost', {
        cardId,
        url: `https://ptb.discord.com/channels/${GUILD}/${POST_A}/1300000000000000099`,
      });

      expect(response.statusCode).toBe(200);
      expect((await readCard(cardId)).posts).toEqual([
        { url: postUrl(POST_A), platform: 'discord', linkedAt: expect.any(String) as unknown },
      ]);
    });

    it('THEN a Slack thread can be linked too, by the link to any message in it', async () => {
      const cardId = await makeCard('Gulls steal the bread');

      const response = await command('board.linkPost', {
        cardId,
        url: 'https://northwind.slack.com/archives/C0123ABCD/p1712345699000001?thread_ts=1712345678.123456&cid=C0123ABCD',
      });

      expect(response.statusCode).toBe(200);
      expect((await readCard(cardId)).posts).toEqual([
        expect.objectContaining({ url: SLACK_THREAD, platform: 'slack' }),
      ]);
    });

    it('THEN linking the same post again changes nothing and records nothing', async () => {
      const cardId = await makeCard('Gulls steal the bread');

      await link(cardId, POST_A);
      const again = await command('board.linkPost', {
        cardId,
        url: `https://discordapp.com/channels/${GUILD}/${POST_A}`,
      });

      expect(again.statusCode).toBe(200);
      expect((await readCard(cardId)).posts).toHaveLength(1);
      expect(await eventsNamed('board.postLinked')).toHaveLength(1);
    });

    it('THEN a link that is not a post is refused on the field, with what to paste instead', async () => {
      const cardId = await makeCard('Gulls steal the bread');

      const response = await command('board.linkPost', {
        cardId,
        url: 'https://example.com/forum/123',
      });

      expect(response.statusCode).toBe(422);
      expect(response.json<{ fields?: Record<string, string> }>().fields?.url).toMatch(/Copy Link/);
    });

    it('THEN it can be unlinked, and unlinking it again is not an error', async () => {
      const cardId = await makeCard('Gulls steal the bread');
      await link(cardId, POST_A);

      const first = await command('board.unlinkPost', { cardId, url: postUrl(POST_A) });
      const second = await command('board.unlinkPost', { cardId, url: postUrl(POST_A) });

      expect(first.statusCode).toBe(200);
      expect(second.statusCode).toBe(200);
      expect((await readCard(cardId)).posts).toEqual([]);
      expect(await eventsNamed('board.postUnlinked')).toHaveLength(1);
    });

    it('THEN somebody who may only read the card may not link it', async () => {
      const cardId = await makeCard('Gulls steal the bread');
      const viewer = await addPerson('val@northwind.test', 'viewer');

      const response = await command('board.linkPost', { cardId, url: postUrl(POST_A) }, viewer);

      expect(response.statusCode).toBe(403);
      expect(response.json<{ message: string }>().message).toContain('card.update');
    });

    it('THEN the panel says whether the project has a webhook switched on', async () => {
      const cardId = await makeCard('Gulls steal the bread');

      expect((await readCard(cardId)).hasWebhooks).toBe(false);

      const webhookId = await connectDiscord();

      expect((await readCard(cardId)).hasWebhooks).toBe(true);

      await command('webhooks.update', { webhookId, enabled: false });

      expect((await readCard(cardId)).hasWebhooks).toBe(false);
    });
  });

  describe('WHEN a Discord webhook is made', () => {
    it('THEN Discord is asked about it on its own host, and what it said is kept with the rules', async () => {
      const response = await createWebhook({
        name: 'Discord',
        kind: 'discord',
        url: `https://discordapp.com/api/webhooks/${WEBHOOK_ID}/${TOKEN}`,
        rules: [FINISHED_TO_POSTS],
      });

      expect(response.statusCode).toBe(200);
      expect(response.json<{ secret?: string }>().secret).toBeUndefined();
      expect(calls).toEqual([
        expect.objectContaining({ url: DISCORD_SENDS_TO, method: 'GET', body: null }),
      ]);
      expect(await readWebhooks()).toEqual([
        {
          id: response.json<{ id: string }>().id,
          name: 'Discord',
          kind: 'discord',
          enabled: true,
          host: 'discord.com',
          remoteName: 'LPM',
          channelId: FORUM,
          signed: false,
          createdAt: expect.any(String) as unknown,
          lastSentAt: null,
          waiting: 0,
          lastFailure: null,
          rules: [
            {
              id: expect.any(String) as unknown,
              event: 'card.finished',
              filters: {
                boardIds: null,
                cardTypeIds: null,
                fromLists: null,
                toLists: null,
                fields: null,
              },
              target: 'posts',
              template: null,
              enabled: true,
            },
          ],
        },
      ]);
      expect(await eventsNamed('webhooks.created')).toHaveLength(1);
    });

    it('THEN the URL is kept encrypted, and nothing anybody can read gives it back', async () => {
      await connectDiscord();

      const stored = await testDatabase.database
        .selectFrom('webhook')
        .select('urlEnc')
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

      expect(stored.urlEnc).not.toContain(TOKEN);
      expect(JSON.stringify(events)).not.toContain(TOKEN);
      expect(listed.body).not.toContain(TOKEN);
      expect(listed.body).not.toContain(WEBHOOK_ID);
    });

    it('THEN a webhook Discord does not know is refused on the field, and nothing is kept', async () => {
      webhookAnswer = () => Promise.resolve(json(404, { message: 'Unknown Webhook', code: 10015 }));

      const response = await createWebhook({ name: 'Discord', kind: 'discord', url: DISCORD_URL });

      expect(response.statusCode).toBe(422);
      expect(response.json<{ fields?: Record<string, string> }>().fields?.url).toMatch(
        /Integrations/,
      );
      expect(await readWebhooks()).toEqual([]);
    });

    it('THEN a Discord that cannot be reached is said to be, and nothing is kept', async () => {
      webhookAnswer = () => Promise.reject(new Error('getaddrinfo ENOTFOUND discord.com'));

      const response = await createWebhook({ name: 'Discord', kind: 'discord', url: DISCORD_URL });

      expect(response.statusCode).toBe(422);
      expect(response.json<{ message: string }>().message).toMatch(/could not be reached/);
      expect(await readWebhooks()).toEqual([]);
    });

    it('THEN an address that is not a Discord webhook never reaches anybody at all', async () => {
      const response = await createWebhook({
        name: 'Discord',
        kind: 'discord',
        url: 'https://discord.example/api/webhooks/1/abc',
      });

      expect(response.statusCode).toBe(422);
      expect(response.json<{ fields?: Record<string, string> }>().fields?.url).toMatch(
        /Copy Webhook URL/,
      );
      expect(calls).toEqual([]);
    });

    it('THEN somebody who is not a lead may not make one', async () => {
      const member = await addPerson('mira@northwind.test', 'member');

      const response = await createWebhook(
        { name: 'Discord', kind: 'discord', url: DISCORD_URL },
        member,
      );

      expect(response.statusCode).toBe(403);
      expect(response.json<{ message: string }>().message).toContain('webhook.manage');
      expect(calls).toEqual([]);
    });

    it('THEN a second webhook may not take a name the first has, however it is written', async () => {
      await connectDiscord();

      const response = await createWebhook({ name: 'DISCORD', kind: 'discord', url: DISCORD_URL });

      expect(response.statusCode).toBe(409);
      expect(await readWebhooks()).toHaveLength(1);
    });

    it('THEN a rule naming a board that is not the project’s is refused on that rule', async () => {
      const response = await createWebhook({
        name: 'Discord',
        kind: 'discord',
        url: DISCORD_URL,
        rules: [
          FINISHED_TO_POSTS,
          {
            event: 'card.created',
            filters: { boardIds: ['018f8888-0000-7000-8000-999999999999'] },
          },
        ],
      });

      expect(response.statusCode).toBe(422);
      expect(
        Object.keys(response.json<{ fields?: Record<string, string> }>().fields ?? {}),
      ).toEqual(['rules.1.filters.boardIds']);
      expect(await readWebhooks()).toEqual([]);
    });

    it('THEN a template with a placeholder that is not one is refused before anything is asked', async () => {
      const response = await createWebhook({
        name: 'Discord',
        kind: 'discord',
        url: DISCORD_URL,
        rules: [{ event: 'card.finished', template: 'Done: {{card.name}}' }],
      });

      expect(response.statusCode).toBe(422);
      expect(JSON.stringify(response.json())).toContain('{{card.name}} is not a placeholder.');
      expect(calls).toEqual([]);
    });
  });

  describe('WHEN a Slack or a JSON webhook is made', () => {
    it('THEN a Slack one is kept without asking Slack anything, with the channel it was told', async () => {
      const response = await createWebhook({
        name: 'Slack',
        kind: 'slack',
        url: SLACK_URL,
        channelId: SLACK_CHANNEL,
        rules: [FINISHED_TO_POSTS],
      });

      expect(response.statusCode).toBe(200);
      expect(calls).toEqual([]);
      expect(await readWebhook()).toMatchObject({
        kind: 'slack',
        host: 'hooks.slack.com',
        channelId: SLACK_CHANNEL,
        remoteName: null,
      });
      expect(JSON.stringify(await readWebhooks())).not.toContain(SLACK_TOKEN);
    });

    it('THEN a Slack one told no channel may not reply in threads, since it cannot know which it reaches', async () => {
      const response = await createWebhook({
        name: 'Slack',
        kind: 'slack',
        url: SLACK_URL,
        rules: [FINISHED_TO_POSTS],
      });

      expect(response.statusCode).toBe(422);
      expect(
        response.json<{ fields?: Record<string, string> }>().fields?.['rules.0.target'],
      ).toMatch(/channel/);
    });

    it('THEN only a Slack one is told a channel', async () => {
      const response = await createWebhook({
        name: 'Discord',
        kind: 'discord',
        url: DISCORD_URL,
        channelId: SLACK_CHANNEL,
      });

      expect(response.statusCode).toBe(422);
      expect(response.json<{ fields?: Record<string, string> }>().fields?.channelId).toBeDefined();
    });

    it('THEN a JSON one is given a signing secret, once, and it is kept where nobody can read it', async () => {
      const commandId = nextCommandId();
      const payload = { commandId, projectId, name: 'Builds', kind: 'json', url: JSON_URL };
      const first = await server.inject({
        method: 'POST',
        url: '/api/c/webhooks.create',
        payload,
        cookies: { lpm_session: ownerCookie },
      });
      const replayed = await server.inject({
        method: 'POST',
        url: '/api/c/webhooks.create',
        payload,
        cookies: { lpm_session: ownerCookie },
      });

      const secret = first.json<{ secret?: string }>().secret ?? '';
      const stored = await testDatabase.database
        .selectFrom('webhook')
        .select(['urlEnc', 'signingSecretEnc'])
        .executeTakeFirstOrThrow();
      const events = await testDatabase.database
        .selectFrom('domainEvent')
        .select('payload')
        .execute();

      expect(first.statusCode).toBe(200);
      expect(secret).toMatch(/^whsec_[\w-]{40,}$/);
      expect(replayed.json<{ secret?: string }>().secret).toBeUndefined();
      expect(stored.signingSecretEnc).not.toContain(secret);
      expect(stored.urlEnc).not.toContain('receiver-secret');
      expect(JSON.stringify(events)).not.toContain(secret);
      expect(await readWebhook()).toMatchObject({
        kind: 'json',
        host: 'hooks.northwind.test',
        signed: true,
      });
      expect(JSON.stringify(await readWebhooks())).not.toContain('receiver-secret');
    });

    it('THEN a JSON one is made a new secret on asking, and a Discord one has none to make', async () => {
      const made = await createWebhook({ name: 'Builds', kind: 'json', url: JSON_URL });
      const discordId = await connectDiscord();

      const rotated = await command('webhooks.rotateSecret', {
        webhookId: made.json<{ id: string }>().id,
      });
      const refused = await command('webhooks.rotateSecret', { webhookId: discordId });

      expect(rotated.statusCode).toBe(200);
      expect(rotated.json<{ secret?: string }>().secret).toMatch(/^whsec_/);
      expect(rotated.json<{ secret?: string }>().secret).not.toBe(
        made.json<{ secret?: string }>().secret,
      );
      expect(refused.statusCode).toBe(422);
    });
  });

  describe('WHEN a webhook and its rules are changed', () => {
    it('THEN rules are added after the ones it has, replaced whole, and taken away', async () => {
      const webhookId = await connectDiscord();

      const added = await command('webhooks.addRule', {
        webhookId,
        rule: { event: 'card.moved', filters: { toLists: ['In progress'] }, target: 'channel' },
      });
      const ruleId = added.json<{ id: string }>().id;

      expect((await readWebhook())?.rules.map((rule) => rule.event)).toEqual([
        'card.finished',
        'card.moved',
      ]);

      const updated = await command('webhooks.updateRule', {
        ruleId,
        rule: {
          event: 'card.moved',
          filters: { toLists: ['Done'] },
          template: '{{card.key}} moved',
        },
      });

      expect(updated.statusCode).toBe(200);
      expect((await readWebhook())?.rules[1]).toMatchObject({
        filters: { toLists: ['Done'] },
        target: 'channel',
        template: '{{card.key}} moved',
      });

      await command('webhooks.removeRule', { ruleId });

      expect((await readWebhook())?.rules).toHaveLength(1);
      expect(await eventsNamed('webhooks.ruleAdded')).toHaveLength(1);
      expect(await eventsNamed('webhooks.ruleRemoved')).toHaveLength(1);
    });

    it('THEN a list filter on anything but a move is refused, since there is no list to match', async () => {
      const webhookId = await connectDiscord();

      const response = await command('webhooks.addRule', {
        webhookId,
        rule: { event: 'card.created', filters: { fromLists: ['Backlog'] } },
      });

      expect(response.statusCode).toBe(422);
    });

    it('THEN a new URL is checked as the first was, and the last failure goes with the old one', async () => {
      const webhookId = await connectDiscord();
      await testDatabase.database
        .updateTable('webhook')
        .set({ failedAt: new Date(), failure: 'Discord no longer knows this webhook.' })
        .execute();
      calls = [];

      const response = await command('webhooks.update', {
        webhookId,
        name: 'Studio Discord',
        url: DISCORD_URL,
      });

      expect(response.statusCode).toBe(200);
      expect(calls).toEqual([expect.objectContaining({ method: 'GET', url: DISCORD_SENDS_TO })]);
      expect(await readWebhook()).toMatchObject({ name: 'Studio Discord', lastFailure: null });
      expect(await eventsNamed('webhooks.updated')).toEqual([
        expect.objectContaining({
          payload: expect.objectContaining({ changed: ['name', 'url'] }) as unknown,
        }),
      ]);
    });

    it('THEN switching it off drops what it had waiting, and nothing more is planned', async () => {
      const webhookId = await connectDiscord();
      const cardId = await makeCard('Gulls steal the bread');
      await link(cardId, POST_A);
      await moveTo(cardId, 'Done');
      await drain();

      await command('webhooks.update', { webhookId, enabled: false });
      await moveTo(cardId, 'In progress');
      await moveTo(cardId, 'Done');
      await workerPass();

      expect(await deliveries()).toEqual([]);
      expect(messages()).toEqual([]);
    });

    it('THEN removing it forgets it and what it had waiting, and the posts on cards stay', async () => {
      const webhookId = await connectDiscord();
      const cardId = await makeCard('Gulls steal the bread');
      await link(cardId, POST_A);
      await moveTo(cardId, 'Done');
      await drain();

      const response = await command('webhooks.remove', { webhookId });

      expect(response.statusCode).toBe(200);
      expect(await readWebhooks()).toEqual([]);
      expect(await deliveries()).toEqual([]);
      expect((await readCard(cardId)).posts).toHaveLength(1);
    });

    it('THEN somebody who is not a lead may not change one, or even find it', async () => {
      const webhookId = await connectDiscord();
      const member = await addPerson('mira@northwind.test', 'member');

      const changed = await command('webhooks.update', { webhookId, enabled: false }, member);
      const missing = await command('webhooks.remove', {
        webhookId: '018f8888-0000-7000-8000-999999999999',
      });

      expect(changed.statusCode).toBe(403);
      expect(missing.statusCode).toBe(404);
      expect((await readWebhook())?.enabled).toBe(true);
    });
  });

  describe('WHEN a linked card is finished, and the webhook tells its posts', () => {
    beforeEach(async () => {
      await connectDiscord();
      calls = [];
    });

    it('THEN the post is told once, through the webhook, pinging nobody', async () => {
      const cardId = await makeCard('Gulls steal the bread');
      await link(cardId, POST_A);

      await moveTo(cardId, 'Done');
      await workerPass();

      expect(messages()).toHaveLength(1);
      expect(messages()[0]?.url).toBe(`${DISCORD_SENDS_TO}?wait=true&thread_id=${POST_A}`);
      expect(messages()[0]?.body).toEqual({
        content: "✅ **Done:** Gulls steal the bread\nThat's everything in this post done.",
        allowed_mentions: { parse: [] },
      });
      expect((await readWebhook())?.lastSentAt).not.toBeNull();
      expect(await deliveries()).toEqual([
        expect.objectContaining({ state: 'sent', target: postUrl(POST_A), event: 'card.finished' }),
      ]);
    });

    it('THEN the same finish drained again, or the worker coming round again, posts nothing more', async () => {
      const cardId = await makeCard('Gulls steal the bread');
      await link(cardId, POST_A);
      await moveTo(cardId, 'Done');
      await workerPass();

      const finished = await testDatabase.database
        .selectFrom('domainEvent')
        .select(['id', 'accountId', 'aggregateId', 'name', 'payload', 'actorId', 'occurredAt'])
        .where('name', '=', 'board.cardFinished')
        .executeTakeFirstOrThrow();

      expect(
        await planWebhookDeliveries(testDatabase.database, finished, { baseUrl: BASE_URL }),
      ).toBe(0);
      await workerPass(later(600));

      expect(messages()).toHaveLength(1);
    });

    it('THEN a card that answers no post tells nobody', async () => {
      const cardId = await makeCard('Gulls steal the bread');

      await moveTo(cardId, 'Done');
      await workerPass();

      expect(await eventsNamed('board.cardFinished')).toHaveLength(1);
      expect(messages()).toEqual([]);
    });

    it('THEN a card moved along Done, or to another board, is not finished again', async () => {
      const cardId = await makeCard('Gulls steal the bread');
      await link(cardId, POST_A);
      await moveTo(cardId, 'Done');
      await workerPass();

      const sprint = await makeBoard('QOL sprint');
      await moveTo(cardId, 'Done');
      const moved = await command('board.moveCardToBoard', { cardId, toBoardId: sprint });
      await workerPass(later(600));

      expect(moved.statusCode).toBe(200);
      expect((await readCard(cardId)).closedAt).not.toBeNull();
      expect(await eventsNamed('board.cardFinished')).toHaveLength(1);
      expect(messages()).toHaveLength(1);
    });

    it('THEN taking it back out and finishing it again posts again', async () => {
      const cardId = await makeCard('Gulls steal the bread');
      await link(cardId, POST_A);
      await moveTo(cardId, 'Done');
      await workerPass();

      await moveTo(cardId, 'In progress');
      await moveTo(cardId, 'Done');
      await workerPass(later(600));

      expect(messages()).toHaveLength(2);
    });

    it('THEN a card taken back out before the worker came round says nothing', async () => {
      const cardId = await makeCard('Gulls steal the bread');
      await link(cardId, POST_A);

      await moveTo(cardId, 'Done');
      await moveTo(cardId, 'In progress');
      await workerPass();

      expect(messages()).toEqual([]);
    });

    it('THEN a post split over two boards hears what is left, and then that it is all done', async () => {
      const sprint = await makeBoard('QOL sprint');
      const gulls = await makeCard('Gulls steal the bread');
      const bread = await makeCard('Bread respawns', sprint);
      await link(gulls, POST_A);
      await link(bread, POST_A);

      await moveTo(gulls, 'Done');
      await workerPass();
      await moveTo(bread, 'Done');
      await workerPass(later(600));

      expect(messages().map(contentOf)).toEqual([
        [
          `✅ **Done:** Gulls steal the bread (${(await readCard(gulls)).boards[0]?.name ?? ''})`,
          '1 of 2 parts of this post is done. Still to do:',
          '• Bread respawns (QOL sprint)',
        ].join('\n'),
        '✅ **Done:** Bread respawns (QOL sprint)\nThat was the last part: all 2 parts of this post are done.',
      ]);
    });

    it('THEN each post a card answers is told, and a part in the bin is not counted', async () => {
      const gulls = await makeCard('Gulls steal the bread');
      const binned = await makeCard('A duplicate of the gulls');
      await link(gulls, POST_A);
      await link(gulls, POST_B);
      await link(binned, POST_A);
      await command('board.deleteCard', { cardId: binned });

      await moveTo(gulls, 'Done');
      await workerPass();

      expect(messages().map((call) => call.url.split('thread_id=')[1])).toEqual([POST_A, POST_B]);
      expect(messages().map(contentOf)).toEqual([
        "✅ **Done:** Gulls steal the bread\nThat's everything in this post done.",
        "✅ **Done:** Gulls steal the bread\nThat's everything in this post done.",
      ]);
    });

    it('THEN a Slack thread is not one a Discord webhook replies in', async () => {
      const cardId = await makeCard('Gulls steal the bread');
      await command('board.linkPost', { cardId, url: SLACK_THREAD });

      await moveTo(cardId, 'Done');
      await workerPass();

      expect(messages()).toEqual([]);
    });

    it('THEN a card put back from the bin keeps the posts it answered', async () => {
      const cardId = await makeCard('Gulls steal the bread');
      await link(cardId, POST_A);
      await command('board.deleteCard', { cardId });

      const thing = await testDatabase.database
        .selectFrom('deletedThing')
        .select('id')
        .executeTakeFirstOrThrow();
      const restored = await command('recovery.restore', { deletedThingId: thing.id });

      expect(restored.statusCode).toBe(200);
      expect((await readCard(cardId)).posts).toEqual([
        expect.objectContaining({ url: postUrl(POST_A) }),
      ]);
    });
  });

  describe('WHEN rules watch for other things that happen to cards', () => {
    it('THEN a new card is told to the channel, linking to it in LPM', async () => {
      await connectDiscord([{ event: 'card.created' }]);
      calls = [];

      const cardId = await makeCard('Gulls steal the bread');
      await workerPass();

      expect(messages()).toHaveLength(1);
      expect(messages()[0]?.url).toBe(`${DISCORD_SENDS_TO}?wait=true`);
      expect(contentOf(messages()[0])).toBe(
        `🆕 **New card:** ${await discordLink(cardId)} Gulls steal the bread, in Backlog`,
      );
    });

    it('THEN a rule hears only what happened after it was made, however late the worker reads it', async () => {
      // No worker running: what happens waits in the outbox, made before the
      // rules and read after them, as on an install whose worker was down.
      const before = await makeCard('Gulls steal the bread');
      await moveTo(before, 'Done');
      await connectDiscord([{ event: 'card.created' }, { event: 'card.finished' }]);
      calls = [];
      const after = await makeCard('Bread respawns');

      await workerPass();

      expect(messages().map(contentOf)).toEqual([
        `🆕 **New card:** ${await discordLink(after)} Bread respawns, in Backlog`,
      ]);
    });

    it('THEN one rule names lists, ignoring case, and covers every board that has them', async () => {
      await connectDiscord([
        { event: 'card.moved', filters: { fromLists: ['backlog'], toLists: ['IN PROGRESS'] } },
      ]);
      calls = [];
      const sprint = await makeBoard('QOL sprint');
      const gulls = await makeCard('Gulls steal the bread');
      const bread = await makeCard('Bread respawns', sprint);

      await moveTo(gulls, 'In progress');
      await moveTo(bread, 'In progress');
      await moveTo(bread, 'Done');
      await workerPass();

      expect(messages().map(contentOf)).toEqual([
        `➡️ ${await discordLink(gulls)} Gulls steal the bread (${(await readCard(gulls)).boards[0]?.name ?? ''}): Backlog → **In progress**, by Jake Winters`,
        `➡️ ${await discordLink(bread)} Bread respawns (QOL sprint): Backlog → **In progress**, by Jake Winters`,
      ]);
    });

    it('THEN a rule about closing that names Done hears Done, and not a Won’t do column', async () => {
      // Jake's "Released" rules, on a board whose Won't do column closes cards too.
      await connectDiscord([
        {
          event: 'card.finished',
          filters: { toLists: ['done'] },
          template: 'Released: {{card.title}}',
        },
      ]);
      calls = [];
      const [main] = await boardIds();
      await command('board.createList', {
        boardId: main,
        name: 'Wont DO',
        color: '#ef6a6a',
        closesCards: true,
      });
      const shipped = await makeCard('Gulls steal the bread');
      const dropped = await makeCard('Bread respawns');

      await moveTo(shipped, 'Done');
      await moveTo(dropped, 'Wont DO');
      await workerPass();

      expect(await eventsNamed('board.cardFinished')).toHaveLength(2);
      expect(messages().map(contentOf)).toEqual(['Released: Gulls steal the bread']);
    });

    it('THEN a card closed with the usual words says the list it closed in', async () => {
      await connectDiscord([{ event: 'card.finished' }]);
      calls = [];
      const [main] = await boardIds();
      await command('board.createList', {
        boardId: main,
        name: 'Wont DO',
        color: '#ef6a6a',
        closesCards: true,
      });
      const dropped = await makeCard('Bread respawns');

      await moveTo(dropped, 'Wont DO');
      await workerPass();

      expect(messages().map(contentOf)).toEqual(['✅ **Wont DO:** Bread respawns']);
    });

    it('THEN a card reordered in its own list has not moved, and a rule for moves hears nothing', async () => {
      await connectDiscord([{ event: 'card.moved' }]);
      calls = [];
      const cardId = await makeCard('Gulls steal the bread');

      await moveTo(cardId, 'Backlog');
      await workerPass();

      expect(messages()).toEqual([]);
    });

    it('THEN a rule kept to one board hears nothing about the others', async () => {
      const sprint = await makeBoard('QOL sprint');
      await connectDiscord([{ event: 'card.created', filters: { boardIds: [sprint] } }]);
      calls = [];

      await makeCard('Gulls steal the bread');
      await makeCard('Bread respawns', sprint);
      await workerPass();

      expect(messages().map(contentOf)).toEqual([
        expect.stringContaining('Bread respawns (QOL sprint), in Backlog') as unknown,
      ]);
    });

    it('THEN an edit names what it changed, and only an edit to a watched field is told', async () => {
      await connectDiscord([{ event: 'card.updated', filters: { fields: ['priority', 'title'] } }]);
      calls = [];
      const cardId = await makeCard('Gulls steal the bread');

      await command('board.updateCard', { cardId, description: 'They take the whole loaf.' });
      await command('board.updateCard', {
        cardId,
        title: 'Gulls steal the bread',
        priority: 'high',
        description: 'They take the whole loaf.',
      });
      await workerPass();

      expect(messages().map(contentOf)).toEqual([
        `✏️ ${await discordLink(cardId)} Gulls steal the bread: Jake Winters changed the priority`,
      ]);
    });

    it('THEN saving a card without changing anything says nothing at all', async () => {
      const cardId = await makeCard('Gulls steal the bread');

      const response = await command('board.updateCard', {
        cardId,
        title: 'Gulls steal the bread',
        priority: null,
      });

      expect(response.statusCode).toBe(200);
      expect(await eventsNamed('board.cardUpdated')).toEqual([]);
    });

    it('THEN a rule for linked posts, else the channel, finds the channel for a card with none', async () => {
      await connectDiscord([{ event: 'card.finished', target: 'postsElseChannel' }]);
      calls = [];
      const linked = await makeCard('Gulls steal the bread');
      const alone = await makeCard('Bread respawns');
      await link(linked, POST_A);

      await moveTo(linked, 'Done');
      await moveTo(alone, 'Done');
      await workerPass();

      expect(messages().map((call) => call.url)).toEqual([
        `${DISCORD_SENDS_TO}?wait=true&thread_id=${POST_A}`,
        `${DISCORD_SENDS_TO}?wait=true`,
      ]);
      expect(contentOf(messages()[1])).toBe('✅ **Done:** Bread respawns');
    });

    it('THEN a rule written its own words says them, and a rule switched off says nothing', async () => {
      await connectDiscord([
        { event: 'card.moved', template: '{{card.key}} went to {{list.to}} ({{actor.name}})' },
        { event: 'card.moved', template: 'never sent', enabled: false },
      ]);
      calls = [];
      const cardId = await makeCard('Gulls steal the bread');

      await moveTo(cardId, 'In progress');
      await workerPass();

      expect(messages().map(contentOf)).toEqual([
        `${(await readCard(cardId)).cardKey} went to In progress (Jake Winters)`,
      ]);
    });

    it('THEN a card the forge made already closed is history, and one it made open is news from GitHub', async () => {
      await connectDiscord([{ event: 'card.created' }]);
      const cardId = await makeCard('Gulls steal the bread');
      const listId = (await readCard(cardId)).listId;
      // When the card really was made, by the database's clock, which is the
      // one a rule's own time is read on.
      const made = await testDatabase.database
        .selectFrom('domainEvent')
        .select(['accountId', 'occurredAt'])
        .where('aggregateId', '=', cardId)
        .where('name', '=', 'board.cardCreated')
        .executeTakeFirstOrThrow();
      const event = {
        id: '018f8888-0000-7000-8000-777777777777',
        accountId: made.accountId,
        aggregateId: cardId,
        name: 'board.cardCreated',
        actorId: null,
        occurredAt: made.occurredAt,
      };

      const closed = await planWebhookDeliveries(
        testDatabase.database,
        { ...event, payload: { projectId, listId, source: 'github', closed: true } },
        { baseUrl: null },
      );
      const open = await planWebhookDeliveries(
        testDatabase.database,
        { ...event, payload: { projectId, listId, source: 'github', closed: false } },
        { baseUrl: null },
      );
      await send();

      expect(closed).toBe(0);
      expect(open).toBe(1);
      expect(contentOf(messages()[0])).toBe(
        `🆕 **New card:** ${(await readCard(cardId)).cardKey} Gulls steal the bread, in Backlog`,
      );
    });
  });

  describe('WHEN a Slack webhook replies in a thread', () => {
    it('THEN Slack is sent the thread in the body, in its own markup, unfurling nothing', async () => {
      await createWebhook({
        name: 'Slack',
        kind: 'slack',
        url: SLACK_URL,
        channelId: SLACK_CHANNEL,
        rules: [FINISHED_TO_POSTS],
      });
      const cardId = await makeCard('Gulls <steal> the @here bread');
      await command('board.linkPost', { cardId, url: SLACK_THREAD });
      await link(cardId, POST_A);

      await moveTo(cardId, 'Done');
      await workerPass();

      expect(messages()).toEqual([
        expect.objectContaining({
          url: SLACK_URL,
          body: {
            text: "✅ *Done:* Gulls &lt;steal&gt; the @\u200Bhere bread\nThat's everything in this post done.",
            thread_ts: '1712345678.123456',
            unfurl_links: false,
            unfurl_media: false,
          },
        }),
      ]);
      expect(await deliveries()).toEqual([
        expect.objectContaining({ state: 'sent', target: SLACK_THREAD, threadId: null }),
      ]);
    });

    it('THEN a Slack webhook that will not take messages any more says so on the webhook', async () => {
      await createWebhook({
        name: 'Slack',
        kind: 'slack',
        url: SLACK_URL,
        channelId: SLACK_CHANNEL,
        rules: [{ event: 'card.created' }],
      });
      messageAnswers = [() => Promise.resolve(new Response('invalid_token', { status: 403 }))];

      await makeCard('Gulls steal the bread');
      await workerPass();

      expect((await readWebhook())?.lastFailure).toMatchObject({
        reason: expect.stringMatching(/invalid_token/) as unknown,
        target: null,
      });
      expect(await deliveries()).toEqual([expect.objectContaining({ state: 'failed' })]);
    });
  });

  describe('WHEN a JSON webhook is told', () => {
    it('THEN it is sent the whole happening, signed with its secret over the time and the body', async () => {
      const made = await createWebhook({
        name: 'Builds',
        kind: 'json',
        url: JSON_URL,
        rules: [{ event: 'card.finished', target: 'postsElseChannel' }],
      });
      const secret = made.json<{ secret: string }>().secret;
      const cardId = await makeCard('Gulls steal the bread');
      await link(cardId, POST_A);

      await moveTo(cardId, 'Done');
      await workerPass();

      const [sent] = messages();
      const timestamp = sent?.headers[TIMESTAMP_HEADER] ?? '';

      expect(sent?.url).toBe(JSON_URL);
      expect(sent?.headers[SIGNATURE_HEADER]).toBe(signBody(secret, timestamp, sent?.raw ?? ''));
      expect(sent?.headers['X-LPM-Event']).toBe('card.finished');
      expect(sent?.body).toMatchObject({
        event: 'card.finished',
        project: { id: projectId, name: 'Saltmarsh' },
        card: { id: cardId, title: 'Gulls steal the bread' },
        list: { to: { name: 'Done' } },
        post: { url: postUrl(POST_A), platform: 'discord' },
        parts: { done: 1, total: 1 },
        text: "✅ Done: Gulls steal the bread\nThat's everything in this post done.",
      });
    });
  });

  describe('WHEN a webhook is sent a test', () => {
    it('THEN it goes to the channel now, and the webhook says when it last sent', async () => {
      const webhookId = await connectDiscord();
      calls = [];

      const response = await command('webhooks.test', { webhookId });

      expect(response.statusCode).toBe(200);
      expect(messages()).toEqual([
        expect.objectContaining({
          url: `${DISCORD_SENDS_TO}?wait=true`,
          body: expect.objectContaining({ allowed_mentions: { parse: [] } }) as unknown,
        }),
      ]);
      expect((await readWebhook())?.lastSentAt).not.toBeNull();
      expect(await eventsNamed('webhooks.tested')).toHaveLength(1);
    });

    it('THEN a test that is refused says why, there and then, and on the webhook', async () => {
      await createWebhook({ name: 'Builds', kind: 'json', url: JSON_URL });
      const webhookId = (await readWebhook())?.id ?? '';
      messageAnswers = [() => Promise.resolve(new Response('Nope.', { status: 400 }))];

      const response = await command('webhooks.test', { webhookId });

      expect(response.statusCode).toBe(422);
      expect(response.json<{ message: string }>().message).toBe(
        'The webhook refused the message (400): Nope.',
      );
      expect((await readWebhook())?.lastFailure?.reason).toBe(
        'The webhook refused the message (400): Nope.',
      );
      expect(messages()[0]?.headers[SIGNATURE_HEADER]).toMatch(/^sha256=[0-9a-f]{64}$/);
    });
  });

  describe('WHEN a platform does not take a message', () => {
    beforeEach(async () => {
      await connectDiscord();
      calls = [];
    });

    async function finishLinked(title: string, threadId: string): Promise<string> {
      const cardId = await makeCard(title);
      await link(cardId, threadId);
      await moveTo(cardId, 'Done');
      await drain();

      return cardId;
    }

    it('THEN one having a bad moment is tried again later, and the message still goes', async () => {
      await finishLinked('Gulls steal the bread', POST_A);
      messageAnswers = [() => Promise.resolve(json(502, { message: 'Bad Gateway' }))];
      const first = later();

      await send(first);
      expect(await deliveries()).toEqual([
        expect.objectContaining({
          state: 'pending',
          attempts: 1,
          failure: expect.stringMatching(/502/) as unknown,
        }),
      ]);

      await send(new Date(first.getTime() + 10_000));
      expect(messages()).toHaveLength(1);

      await send(new Date(first.getTime() + 31_000));
      expect(messages()).toHaveLength(2);
      expect(await deliveries()).toEqual([expect.objectContaining({ state: 'sent' })]);
    });

    it('THEN being asked to wait is waited out, by everything the webhook has waiting', async () => {
      await finishLinked('Gulls steal the bread', POST_A);
      await finishLinked('Bread respawns', POST_B);
      messageAnswers = [
        () =>
          Promise.resolve(json(429, { message: 'You are being rate limited.', retry_after: 3 })),
      ];
      const first = later();

      await send(first);
      expect(messages()).toHaveLength(1);
      expect((await deliveries()).map((delivery) => delivery.attempts)).toEqual([0, 0]);

      await send(new Date(first.getTime() + 1_000));
      expect(messages()).toHaveLength(1);

      await send(new Date(first.getTime() + 4_000));
      expect(messages()).toHaveLength(3);
      expect((await deliveries()).map((delivery) => delivery.state)).toEqual(['sent', 'sent']);
    });

    it('THEN a post that has gone is given up on, and the webhook says which', async () => {
      await finishLinked('Gulls steal the bread', POST_A);
      messageAnswers = [
        () => Promise.resolve(json(404, { message: 'Unknown Channel', code: 10003 })),
      ];

      await send();
      await send(later(3600));

      expect(messages()).toHaveLength(1);
      expect(await deliveries()).toEqual([expect.objectContaining({ state: 'failed' })]);
      expect((await readWebhook())?.lastFailure).toEqual({
        at: expect.any(String) as unknown,
        reason: 'Discord could not find that post. It may have been deleted.',
        target: postUrl(POST_A),
      });
    });

    it('THEN a webhook that was deleted says to give it a new one, until a message goes again', async () => {
      await finishLinked('Gulls steal the bread', POST_A);
      messageAnswers = [
        () => Promise.resolve(json(401, { message: '401: Unauthorized', code: 0 })),
      ];

      await send();
      expect((await readWebhook())?.lastFailure).toMatchObject({
        reason: expect.stringMatching(/give this webhook its URL/) as unknown,
        target: null,
      });

      await finishLinked('Bread respawns', POST_B);
      await send(later(600));

      expect((await readWebhook())?.lastFailure).toBeNull();
      expect((await readWebhook())?.lastSentAt).not.toBeNull();
    });

    it('THEN a worker without the key keeps the messages waiting, and the webhook says why', async () => {
      await finishLinked('Gulls steal the bread', POST_A);

      await sendDueWebhookDeliveries({
        database: testDatabase.database,
        appSecret: undefined,
        fetch: remote,
        now: later(),
      });

      expect(messages()).toEqual([]);
      expect(await deliveries()).toEqual([
        expect.objectContaining({ state: 'pending', attempts: 0 }),
      ]);
      expect((await readWebhook())?.lastFailure?.reason).toMatch(/APP_SECRET/);
      expect((await readWebhook())?.waiting).toBe(1);
    });
  });
});
