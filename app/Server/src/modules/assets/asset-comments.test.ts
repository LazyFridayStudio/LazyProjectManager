import { createTestDatabase, seedInstall, type TestDatabase } from '@lpm/database/testing';
import type { AssetDetailView, WaitingMentionsView } from '@lpm/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { MembershipRole } from '../../domain/index.js';
import { createServer } from '../../server/create-server.js';
import { readEnvironment } from '../../server/environment.js';
import { createStubObjectStore } from '../../storage/index.js';
import { createStubRedis } from '../../testing/index.js';
import { hashPassword } from '../identity/password-hasher.js';

const PASSWORD = 'correct-horse-battery';
const OWNER_EMAIL = 'jake@northwind.test';

const testEnvironment = readEnvironment({
  NODE_ENV: 'test',
  BASE_URL: 'http://localhost:24571',
  DATABASE_URL: 'postgres://unused',
  REDIS_URL: 'redis://unused',
  S3_ENDPOINT: 'http://unused:9000',
  S3_BUCKET: 'lpm-test',
  S3_ACCESS_KEY: 'unused',
  S3_SECRET_KEY: 'unused',
});

let commandCounter = 0;

function nextCommandId(): string {
  commandCounter += 1;
  return `018fcccc-0000-7000-8000-${String(commandCounter).padStart(12, '0')}`;
}

function readSessionCookie(cookies: readonly { name: string; value: string }[]): string {
  const cookie = cookies.find((candidate) => candidate.name === 'lpm_session');

  if (cookie === undefined) {
    throw new Error('Expected a session cookie to have been set.');
  }

  return cookie.value;
}

describe('GIVEN an asset in the library', () => {
  const redis = createStubRedis();

  let testDatabase: TestDatabase;
  let server: FastifyInstance;
  let passwordHash: string;
  let ownerCookie: string;
  let accountId: string;
  let projectId: string;
  let assetId: string;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    passwordHash = await hashPassword(PASSWORD);
    server = await createServer({
      environment: testEnvironment,
      database: testDatabase.database,
      redis,
      storage: createStubObjectStore(),
    });
  });

  afterAll(async () => {
    await server.close();
    await testDatabase.close();
  });

  beforeEach(async () => {
    await testDatabase.truncateAllTables();
    redis.forgetEverything();

    const install = await seedInstall(testDatabase.database, {
      email: OWNER_EMAIL,
      passwordHash,
      displayName: 'Jake Winters',
    });

    accountId = install.accountId;
    ownerCookie = await signIn(OWNER_EMAIL);
    projectId = (await command('projects.create', { name: 'Saltmarsh', code: 'SLTM' })).json<{
      id: string;
    }>().id;

    const categoryId = (
      await command('assets.createCategory', { projectId, name: 'Props', color: '#adadad' })
    ).json<{ id: string }>().id;

    assetId = (
      await command('assets.createAsset', { projectId, categoryId, name: 'Ruined watchtower' })
    ).json<{ id: string }>().id;
  });

  async function command(
    name: string,
    body: Record<string, unknown>,
    cookie = ownerCookie,
  ): Promise<Awaited<ReturnType<typeof server.inject>>> {
    return server.inject({
      method: 'POST',
      url: `/api/c/${name}`,
      payload: { commandId: nextCommandId(), ...body },
      cookies: { lpm_session: cookie },
    });
  }

  async function signIn(email: string): Promise<string> {
    const response = await server.inject({
      method: 'POST',
      url: '/api/c/identity.signIn',
      payload: { commandId: nextCommandId(), email, password: PASSWORD },
    });

    return readSessionCookie(response.cookies);
  }

  /** Somebody on the project with a role, signed in. */
  async function seedOnProject(
    role: MembershipRole,
    email: string,
  ): Promise<{ userId: string; cookie: string }> {
    const user = await testDatabase.database
      .insertInto('appUser')
      .values({ email, passwordHash, displayName: 'Mira Kaur', initials: 'MK', status: 'active' })
      .returning('id')
      .executeTakeFirstOrThrow();

    await testDatabase.database
      .insertInto('membership')
      .values({ accountId, userId: user.id, role })
      .execute();
    await command('projects.addMember', { projectId, userId: user.id });

    return { userId: user.id, cookie: await signIn(email) };
  }

  async function detail(cookie = ownerCookie): Promise<AssetDetailView> {
    const response = await server.inject({
      method: 'GET',
      url: `/api/q/assets.detail?assetId=${assetId}`,
      cookies: { lpm_session: cookie },
    });

    return response.json<{ data: AssetDetailView }>().data;
  }

  describe('WHEN somebody comments on it', () => {
    it('THEN the comment is on its panel, with who said it', async () => {
      const response = await command('assets.comment', {
        assetId,
        body: 'The roof reads as a hat.',
      });

      expect(response.json()).toMatchObject({ ok: true });
      expect((await detail()).comments).toEqual([
        expect.objectContaining({
          body: 'The roof reads as a hat.',
          author: expect.objectContaining({ displayName: 'Jake Winters' }) as unknown,
          editedAt: null,
        }),
      ]);
    });

    it('THEN a conversation reads down the page, oldest first', async () => {
      await command('assets.comment', { assetId, body: 'The roof reads as a hat.' });
      await command('assets.comment', { assetId, body: 'Flattened it.' });

      expect((await detail()).comments.map((comment) => comment.body)).toEqual([
        'The roof reads as a hat.',
        'Flattened it.',
      ]);
    });

    it('THEN it is in the trail, without what was said', async () => {
      // The outbox is read far more widely than the asset.
      await command('assets.comment', { assetId, body: 'Secret sequel tower.' });

      const event = await testDatabase.database
        .selectFrom('domainEvent')
        .select(['aggregateType', 'aggregateId', 'payload'])
        .where('name', '=', 'assets.commented')
        .executeTakeFirstOrThrow();

      expect(event).toMatchObject({ aggregateType: 'asset', aggregateId: assetId });
      expect(event.payload).toMatchObject({ projectId, mentioned: 0 });
      expect(JSON.stringify(event.payload)).not.toContain('Secret');
    });

    it('THEN sending it twice says it once', async () => {
      const commandId = nextCommandId();
      const send = async (): Promise<unknown> =>
        server.inject({
          method: 'POST',
          url: '/api/c/assets.comment',
          payload: { commandId, assetId, body: 'Once.' },
          cookies: { lpm_session: ownerCookie },
        });

      await send();
      await send();

      expect((await detail()).comments).toHaveLength(1);
    });

    it('THEN an empty one is refused on the field', async () => {
      const response = await command('assets.comment', { assetId, body: '   ' });

      expect(response.statusCode).toBe(422);
      expect(response.json<{ fields?: Record<string, string> }>().fields?.body).toBe(
        'Write something first.',
      );
      expect((await detail()).comments).toEqual([]);
    });
  });

  describe('WHEN a comment on it names somebody on the project', () => {
    it('THEN it is waiting for them, and pressing it leads to the asset', async () => {
      const mira = await seedOnProject('member', 'mira@northwind.test');

      await command('assets.comment', {
        assetId,
        body: `@[Mira Kaur](user:${mira.userId}) is this the final roof?`,
      });

      const response = await server.inject({
        method: 'GET',
        url: '/api/q/notifications.waiting',
        cookies: { lpm_session: mira.cookie },
      });
      const waiting = response.json<{ data: WaitingMentionsView }>().data;

      expect(waiting.total).toBe(1);
      expect(waiting.mentions[0]).toMatchObject({
        on: { kind: 'asset', id: assetId, key: 'SLTM-AST-1', title: 'Ruined watchtower' },
        projectSlug: 'saltmarsh',
        excerpt: '@Mira Kaur is this the final roof?',
      });
    });
  });

  describe('WHEN somebody who may only look tries to comment', () => {
    it('THEN they are refused, and their panel offers them no box to write in', async () => {
      const viewer = await seedOnProject('viewer', 'viewer@northwind.test');

      const response = await command(
        'assets.comment',
        { assetId, body: 'Can I say something?' },
        viewer.cookie,
      );
      const theirs = await detail(viewer.cookie);

      expect(response.statusCode).toBe(403);
      expect(theirs.canComment).toBe(false);
      // Nor may they change the description by clicking it.
      expect(theirs.canUpdate).toBe(false);
    });
  });

  describe('WHEN somebody who works on the project opens it', () => {
    it('THEN they may comment on it and change its description', async () => {
      const member = await seedOnProject('member', 'member@northwind.test');
      const theirs = await detail(member.cookie);

      expect(theirs).toMatchObject({ canComment: true, canUpdate: true });
    });
  });

  describe('WHEN its project is archived', () => {
    it('THEN nobody can comment on it, the owner included', async () => {
      await command('projects.archive', { projectId });

      const response = await command('assets.comment', { assetId, body: 'Too late.' });

      expect(response.json()).toMatchObject({ code: 'INVARIANT_VIOLATED' });
      expect((await detail()).comments).toEqual([]);
    });
  });

  describe('WHEN the asset belongs to another studio', () => {
    it('THEN commenting on it finds nothing, rather than saying it exists', async () => {
      const other = await testDatabase.database
        .insertInto('account')
        .values({ name: 'Other Studio', slug: 'other-studio' })
        .returning('id')
        .executeTakeFirstOrThrow();

      await testDatabase.database
        .updateTable('asset')
        .set({ accountId: other.id })
        .where('id', '=', assetId)
        .execute();

      const response = await command('assets.comment', { assetId, body: 'Hello?' });

      expect(response.statusCode).toBe(404);
    });
  });
});
