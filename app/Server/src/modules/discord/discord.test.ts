import { createTestDatabase, seedInstall, type TestDatabase } from '@lpm/database/testing';
import type { CardDetailView, DiscordConnection } from '@lpm/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createDiscordPlanner, drainDomainEvents } from '../../outbox/index.js';
import { createServer } from '../../server/create-server.js';
import { readEnvironment } from '../../server/environment.js';
import { createStubObjectStore } from '../../storage/index.js';
import { createStubRedis } from '../../testing/index.js';
import { hashPassword } from '../identity/password-hasher.js';
import { planDiscordDeliveries, sendDueDiscordPosts } from './index.js';

const PASSWORD = 'correct-horse-battery';
const OWNER_EMAIL = 'jake@northwind.test';
const APP_SECRET = 'a key this test server was started with';

const GUILD = '1100000000000000001';
const FORUM = '1300000000000000003';
const WEBHOOK_ID = '1400000000000000004';
const TOKEN = 'tok3n_SECRET-'.repeat(6);
const WEBHOOK_URL = `https://discord.com/api/webhooks/${WEBHOOK_ID}/${TOKEN}`;
const POST_A = '1200000000000000021';
const POST_B = '1200000000000000022';

const testEnvironment = readEnvironment({
  NODE_ENV: 'test',
  BASE_URL: 'http://localhost:24571',
  APP_SECRET,
  DATABASE_URL: 'postgres://unused',
  REDIS_URL: 'redis://unused',
  S3_ENDPOINT: 'http://unused:9000',
  S3_BUCKET: 'lpm-test',
  S3_ACCESS_KEY: 'unused',
  S3_SECRET_KEY: 'unused',
});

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

interface DiscordCall {
  readonly url: string;
  readonly method: string;
  readonly body: Record<string, unknown> | null;
}

describe('GIVEN a project that tells Discord when its cards are finished', () => {
  let testDatabase: TestDatabase;
  let server: FastifyInstance;
  let passwordHash: string;
  let ownerCookie: string;
  let projectId: string;
  let commandCount = 0;

  const redis = createStubRedis();

  /** Everything Discord was asked, in order. */
  let calls: DiscordCall[];
  /** What Discord says when a webhook is asked about. */
  let webhookAnswer: () => Promise<Response>;
  /** What Discord says to the next messages, in order; a plain 200 once these run out. */
  let messageAnswers: (() => Promise<Response>)[];

  function discord(url: string, init?: RequestInit): Promise<Response> {
    const method = init?.method ?? 'GET';
    const body =
      typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null;

    calls.push({ url, method, body });

    if (method === 'GET') {
      return webhookAnswer();
    }

    return messageAnswers.shift()?.() ?? Promise.resolve(json(200, { id: '1500000000000000005' }));
  }

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    passwordHash = await hashPassword(PASSWORD);
    server = await createServer({
      database: testDatabase.database,
      redis,
      storage: createStubObjectStore(),
      environment: testEnvironment,
      // Answered by the test rather than by Discord: nothing here ever posts.
      fetch: (url, init) => discord(url, init),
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

  async function readConnection(): Promise<DiscordConnection | null> {
    return (
      await query<{ connection: DiscordConnection | null }>(
        `discord.connection?projectId=${projectId}`,
      )
    ).connection;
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

  async function connectDiscord(webhookUrl = WEBHOOK_URL) {
    return command('discord.connect', { projectId, webhookUrl });
  }

  async function link(cardId: string, threadId: string) {
    return command('board.linkDiscordPost', { cardId, url: postUrl(threadId) });
  }

  /** The worker's drain, with only the consumer this feature adds. */
  async function drain(): Promise<void> {
    await drainDomainEvents({
      database: testDatabase.database,
      consumers: [createDiscordPlanner(testDatabase.database)],
      onConsumerError: (_name, _event, error) => {
        throw error;
      },
    });
  }

  async function send(now = later()) {
    return sendDueDiscordPosts({
      database: testDatabase.database,
      appSecret: APP_SECRET,
      fetch: discord,
      now,
    });
  }

  /** Drained and sent, the way one pass of the worker does it. */
  async function workerPass(now = later()): Promise<void> {
    await drain();
    await send(now);
  }

  function messages(): DiscordCall[] {
    return calls.filter((call) => call.method === 'POST');
  }

  function contentOf(call: DiscordCall | undefined): string {
    const content = call?.body?.content;

    return typeof content === 'string' ? content : '';
  }

  async function deliveries() {
    return testDatabase.database
      .selectFrom('discordDelivery')
      .select(['threadId', 'state', 'attempts', 'nextAttemptAt', 'failure', 'content'])
      .orderBy('createdAt')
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

  describe('WHEN a card is linked to a Discord post', () => {
    it('THEN its panel shows the post, written the one way', async () => {
      const cardId = await makeCard('Gulls steal the bread');

      const response = await command('board.linkDiscordPost', {
        cardId,
        url: `https://ptb.discord.com/channels/${GUILD}/${POST_A}/1300000000000000099`,
      });

      expect(response.statusCode).toBe(200);
      expect((await readCard(cardId)).discordPosts).toEqual([
        expect.objectContaining({ url: postUrl(POST_A), guildId: GUILD, threadId: POST_A }),
      ]);
    });

    it('THEN linking the same post again changes nothing and records nothing', async () => {
      const cardId = await makeCard('Gulls steal the bread');

      await link(cardId, POST_A);
      const again = await command('board.linkDiscordPost', {
        cardId,
        url: `https://discordapp.com/channels/${GUILD}/${POST_A}`,
      });

      expect(again.statusCode).toBe(200);
      expect((await readCard(cardId)).discordPosts).toHaveLength(1);
      expect(await eventsNamed('board.discordPostLinked')).toHaveLength(1);
    });

    it('THEN a link that is not a post is refused on the field, with what to paste instead', async () => {
      const cardId = await makeCard('Gulls steal the bread');

      const response = await command('board.linkDiscordPost', {
        cardId,
        url: 'https://example.com/forum/123',
      });

      expect(response.statusCode).toBe(422);
      expect(response.json<{ fields?: Record<string, string> }>().fields?.url).toMatch(/Copy Link/);
    });

    it('THEN it can be unlinked, and unlinking it again is not an error', async () => {
      const cardId = await makeCard('Gulls steal the bread');
      await link(cardId, POST_A);

      const first = await command('board.unlinkDiscordPost', { cardId, url: postUrl(POST_A) });
      const second = await command('board.unlinkDiscordPost', { cardId, url: postUrl(POST_A) });

      expect(first.statusCode).toBe(200);
      expect(second.statusCode).toBe(200);
      expect((await readCard(cardId)).discordPosts).toEqual([]);
      expect(await eventsNamed('board.discordPostUnlinked')).toHaveLength(1);
    });

    it('THEN somebody who may only read the card may not link it', async () => {
      const cardId = await makeCard('Gulls steal the bread');
      const viewer = await addPerson('val@northwind.test', 'viewer');

      const response = await command(
        'board.linkDiscordPost',
        { cardId, url: postUrl(POST_A) },
        viewer,
      );

      expect(response.statusCode).toBe(403);
      expect(response.json<{ message: string }>().message).toContain('card.update');
    });

    it('THEN the panel says whether finishing it will post, which needs a webhook', async () => {
      const cardId = await makeCard('Gulls steal the bread');

      expect((await readCard(cardId)).postsToDiscord).toBe(false);

      await connectDiscord();

      expect((await readCard(cardId)).postsToDiscord).toBe(true);
    });
  });

  describe('WHEN the project is connected to a Discord webhook', () => {
    it('THEN Discord is asked about it on its own host, and its name and channel are kept', async () => {
      const response = await connectDiscord(
        `https://discordapp.com/api/webhooks/${WEBHOOK_ID}/${TOKEN}`,
      );

      expect(response.statusCode).toBe(200);
      expect(calls).toEqual([
        {
          url: `https://discord.com/api/v10/webhooks/${WEBHOOK_ID}/${TOKEN}`,
          method: 'GET',
          body: null,
        },
      ]);
      expect(await readConnection()).toMatchObject({
        name: 'LPM',
        channelId: FORUM,
        guildId: GUILD,
        lastPostedAt: null,
        waiting: 0,
        lastFailure: null,
      });
      expect(await eventsNamed('discord.connected')).toHaveLength(1);
    });

    it('THEN the URL is kept encrypted, and nothing anybody can read gives it back', async () => {
      await connectDiscord();

      const stored = await testDatabase.database
        .selectFrom('discordWebhook')
        .select('webhookUrlEnc')
        .executeTakeFirstOrThrow();
      const events = await testDatabase.database
        .selectFrom('domainEvent')
        .select('payload')
        .execute();
      const connection = await server.inject({
        method: 'GET',
        url: `/api/q/discord.connection?projectId=${projectId}`,
        cookies: { lpm_session: ownerCookie },
      });

      expect(stored.webhookUrlEnc).not.toContain(TOKEN);
      expect(JSON.stringify(events)).not.toContain(TOKEN);
      expect(connection.body).not.toContain(TOKEN);
      expect(connection.body).not.toContain(WEBHOOK_ID);
    });

    it('THEN a webhook Discord does not know is refused on the field, and nothing is kept', async () => {
      webhookAnswer = () => Promise.resolve(json(404, { message: 'Unknown Webhook', code: 10015 }));

      const response = await connectDiscord();

      expect(response.statusCode).toBe(422);
      expect(response.json<{ fields?: Record<string, string> }>().fields?.webhookUrl).toMatch(
        /Integrations/,
      );
      expect(await readConnection()).toBeNull();
    });

    it('THEN a Discord that cannot be reached is said to be, and nothing is kept', async () => {
      webhookAnswer = () => Promise.reject(new Error('getaddrinfo ENOTFOUND discord.com'));

      const response = await connectDiscord();

      expect(response.statusCode).toBe(422);
      expect(response.json<{ message: string }>().message).toMatch(/could not be reached/);
      expect(await readConnection()).toBeNull();
    });

    it('THEN an address that is not a webhook never reaches Discord at all', async () => {
      const response = await connectDiscord('https://discord.example/api/webhooks/1/abc');

      expect(response.statusCode).toBe(422);
      expect(calls).toEqual([]);
    });

    it('THEN somebody without the repository permission may not connect one', async () => {
      const member = await addPerson('mira@northwind.test', 'member');

      const response = await command(
        'discord.connect',
        { projectId, webhookUrl: WEBHOOK_URL },
        member,
      );

      expect(response.statusCode).toBe(403);
      expect(calls).toEqual([]);
    });

    it('THEN disconnecting forgets it, and the messages still waiting with it', async () => {
      await connectDiscord();
      const cardId = await makeCard('Gulls steal the bread');
      await link(cardId, POST_A);
      await moveTo(cardId, 'Done');
      await drain();

      const response = await command('discord.disconnect', { projectId });

      expect(response.statusCode).toBe(200);
      expect(await readConnection()).toBeNull();
      expect(await deliveries()).toEqual([]);
      expect((await readCard(cardId)).discordPosts).toHaveLength(1);
    });
  });

  describe('WHEN a linked card is finished', () => {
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
      expect(messages()[0]?.url).toBe(
        `https://discord.com/api/v10/webhooks/${WEBHOOK_ID}/${TOKEN}?wait=true&thread_id=${POST_A}`,
      );
      expect(messages()[0]?.body).toEqual({
        content: "✅ **Done:** Gulls steal the bread\nThat's everything in this post done.",
        allowed_mentions: { parse: [] },
      });
      expect((await readConnection())?.lastPostedAt).not.toBeNull();
      expect(await deliveries()).toEqual([expect.objectContaining({ state: 'sent' })]);
    });

    it('THEN the same finish drained again, or the worker coming round again, posts nothing more', async () => {
      const cardId = await makeCard('Gulls steal the bread');
      await link(cardId, POST_A);
      await moveTo(cardId, 'Done');
      await workerPass();

      const [finished] = await testDatabase.database
        .selectFrom('domainEvent')
        .select(['id', 'accountId', 'aggregateId', 'payload'])
        .where('name', '=', 'board.cardFinished')
        .execute();

      if (finished === undefined) {
        throw new Error('The card was not finished.');
      }

      expect(await planDiscordDeliveries(testDatabase.database, finished)).toBe(0);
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

      const [main] = await boardIds();
      const sprint = (
        await command('board.createBoard', { projectId, name: 'QOL sprint', copyListsFrom: main })
      ).json<{ id: string }>().id;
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
      const [main] = await boardIds();
      const sprint = (
        await command('board.createBoard', { projectId, name: 'QOL sprint', copyListsFrom: main })
      ).json<{ id: string }>().id;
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
      expect((await readCard(cardId)).discordPosts).toEqual([
        expect.objectContaining({ url: postUrl(POST_A) }),
      ]);
    });
  });

  describe('WHEN Discord does not take a message', () => {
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

    it('THEN a Discord having a bad moment is tried again later, and the message still goes', async () => {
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

    it('THEN a post that has gone is given up on, and the setting says which', async () => {
      await finishLinked('Gulls steal the bread', POST_A);
      messageAnswers = [
        () => Promise.resolve(json(404, { message: 'Unknown Channel', code: 10003 })),
      ];

      await send();
      await send(later(3600));

      expect(messages()).toHaveLength(1);
      expect(await deliveries()).toEqual([expect.objectContaining({ state: 'failed' })]);
      expect((await readConnection())?.lastFailure).toEqual({
        at: expect.any(String) as unknown,
        reason: 'Discord could not find that post. It may have been deleted.',
        postUrl: postUrl(POST_A),
      });
    });

    it('THEN a webhook that was deleted says to connect a new one, until a message goes again', async () => {
      await finishLinked('Gulls steal the bread', POST_A);
      messageAnswers = [
        () => Promise.resolve(json(401, { message: '401: Unauthorized', code: 0 })),
      ];

      await send();
      expect((await readConnection())?.lastFailure).toMatchObject({
        reason: expect.stringMatching(/connect it again/) as unknown,
        postUrl: null,
      });

      await finishLinked('Bread respawns', POST_B);
      await send(later(600));

      expect((await readConnection())?.lastFailure).toBeNull();
      expect((await readConnection())?.lastPostedAt).not.toBeNull();
    });

    it('THEN a worker without the key keeps the messages waiting, and the setting says why', async () => {
      await finishLinked('Gulls steal the bread', POST_A);

      await sendDueDiscordPosts({
        database: testDatabase.database,
        appSecret: undefined,
        fetch: discord,
        now: later(),
      });

      expect(messages()).toEqual([]);
      expect(await deliveries()).toEqual([
        expect.objectContaining({ state: 'pending', attempts: 0 }),
      ]);
      expect((await readConnection())?.lastFailure?.reason).toMatch(/APP_SECRET/);
      expect((await readConnection())?.waiting).toBe(1);
    });
  });
});
