import { sql } from '@lpm/database';
import { createTestDatabase, seedInstall, type TestDatabase } from '@lpm/database/testing';
import {
  readingDayOf,
  shiftDay,
  type DeletedThingsView,
  type MetricHistoryView,
  type MetricsView,
} from '@lpm/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createServer } from '../../server/create-server.js';
import { readEnvironment } from '../../server/environment.js';
import { createStubObjectStore } from '../../storage/index.js';
import { createStubRedis } from '../../testing/index.js';
import { hashPassword } from '../identity/password-hasher.js';
import { readDueMetrics } from './index.js';

const PASSWORD = 'correct-horse-battery';
const OWNER_EMAIL = 'jake@northwind.test';
const APP_SECRET = 'a key this test server was started with';

const MAIN_BAR = '3826865706';
const CORE = '3832843406';
const UNKNOWN = '1000000001';
const MAIN_BAR_LINK = `https://steamcommunity.com/sharedfiles/filedetails/?id=${MAIN_BAR}`;

const GOOD_KEY = '0123456789ABCDEF0123456789ABCDEF';
const BAD_KEY = 'FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF';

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

/** As Steam's keyless endpoint answers for two of Jake's mods, trimmed to what is read. */
function openDetail(id: string, title: string, subscriptions: number): Record<string, unknown> {
  return {
    publishedfileid: id,
    result: 1,
    title,
    preview_url: `https://images.steamusercontent.com/ugc/${id}/preview/`,
    banned: 0,
    subscriptions,
    favorited: 277,
    lifetime_subscriptions: subscriptions + 8000,
    lifetime_favorited: 313,
    views: 14_299,
  };
}

/** What the keyed endpoint says on top: votes, comments, and two kinds of award. */
const KEYED_EXTRAS = {
  num_comments_public: 19,
  vote_data: { score: 0.81, votes_up: 34, votes_down: 7 },
  reactions: [
    { reactionid: 5, count: 1 },
    { reactionid: 18, count: 2 },
  ],
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

interface SteamCall {
  readonly endpoint: string;
  readonly key: string | null;
  readonly ids: readonly string[];
}

describe('GIVEN a project that tracks its Steam Workshop items', () => {
  let testDatabase: TestDatabase;
  let server: FastifyInstance;
  let passwordHash: string;
  let ownerCookie: string;
  let projectId: string;
  let slug: string;
  let commandCount = 0;

  const redis = createStubRedis();

  /** Everything Steam was asked, in order. */
  let calls: SteamCall[];
  /** The items Steam will show, by id, as its keyless endpoint describes them. */
  let known: Map<string, Record<string, unknown>>;
  /** Whether Steam answers anything at all. */
  let steamIsDown: boolean;

  /**
   * Steam, as the test plays it: nothing here ever leaves the machine.
   *
   * The three endpoints the app uses, answered the way the real ones were seen
   * to answer — an unknown id is `result: 9` rather than missing, and a key
   * Steam does not know is a 403 from one and a 401 from the other.
   */
  function steam(url: string, init?: RequestInit): Promise<Response> {
    const address = new URL(url);
    const form =
      typeof init?.body === 'string' ? new URLSearchParams(init.body) : address.searchParams;
    const ids = [...form.entries()]
      .filter(([name]) => name.startsWith('publishedfileids['))
      .map(([, id]) => id);
    const key = address.searchParams.get('key');
    const endpoint = address.pathname.split('/').filter(Boolean).slice(0, 2).join('/');

    calls.push({ endpoint, key, ids });

    if (steamIsDown) {
      return Promise.resolve(new Response('Service Unavailable', { status: 503 }));
    }

    if (endpoint === 'ISteamWebAPIUtil/GetSupportedAPIList') {
      return Promise.resolve(
        key === GOOD_KEY
          ? json(200, { apilist: { interfaces: [] } })
          : new Response('Forbidden', { status: 403 }),
      );
    }

    const keyed = endpoint === 'IPublishedFileService/GetDetails';

    if (keyed && key !== GOOD_KEY) {
      return Promise.resolve(new Response('Unauthorized', { status: 401 }));
    }

    return Promise.resolve(
      json(200, {
        response: {
          result: 1,
          resultcount: ids.length,
          publishedfiledetails: ids.map((id) => {
            const detail = known.get(id);

            if (detail === undefined) return { publishedfileid: id, result: 9 };

            return keyed ? { ...detail, ...KEYED_EXTRAS } : detail;
          }),
        },
      }),
    );
  }

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    passwordHash = await hashPassword(PASSWORD);
    server = await createServer({
      database: testDatabase.database,
      redis,
      storage: createStubObjectStore(),
      environment: testEnvironment,
      fetch: (url, init) => steam(url, init),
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
    steamIsDown = false;
    known = new Map([
      [MAIN_BAR, openDetail(MAIN_BAR, '[LFS] UI Rethemed - Main Bar', 28_953)],
      [CORE, openDetail(CORE, '[LFS] UI Rethemed - Core', 40_120)],
    ]);

    await seedInstall(testDatabase.database, {
      email: OWNER_EMAIL,
      passwordHash,
      displayName: 'Jake Winters',
    });

    ownerCookie = await signIn(OWNER_EMAIL);
    projectId = (await command('projects.create', { name: 'Saltmarsh', code: 'SLTM' })).json<{
      id: string;
    }>().id;
    slug = (
      await testDatabase.database
        .selectFrom('project')
        .select('slug')
        .where('id', '=', projectId)
        .executeTakeFirstOrThrow()
    ).slug;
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

  async function ask(path: string, cookie = ownerCookie) {
    return server.inject({
      method: 'GET',
      url: `/api/q/${path}`,
      cookies: { lpm_session: cookie },
    });
  }

  async function query<T>(path: string, cookie = ownerCookie): Promise<T> {
    return (await ask(path, cookie)).json<{ data: T }>().data;
  }

  async function readTab(cookie = ownerCookie): Promise<MetricsView> {
    return query<MetricsView>(`metrics.list?slug=${slug}`, cookie);
  }

  async function track(...items: string[]) {
    return command('metrics.track', { projectId, items });
  }

  /** Tracks one item and answers its metric id. */
  async function trackOne(item = MAIN_BAR): Promise<string> {
    await track(item);
    const metric = (await readTab()).metrics.find((each) => each.externalId === item);

    if (metric === undefined) {
      throw new Error(`${item} was not tracked.`);
    }

    return metric.id;
  }

  async function readingsOf(metricId: string) {
    return testDatabase.database
      .selectFrom('metricReading')
      .select(['day', 'figures'])
      .where('metricId', '=', metricId)
      .orderBy('day')
      .execute();
  }

  /** A day's reading, as if the worker had taken it then. */
  async function recordEarlier(metricId: string, day: string, subscribers: number): Promise<void> {
    await testDatabase.database
      .insertInto('metricReading')
      .values({
        metricId,
        day,
        figures: JSON.stringify({ subscribers }),
        readAt: new Date(`${day}T12:00:00Z`),
      })
      .execute();
  }

  /** One worker pass, at the moment given. */
  async function readAt(now: Date, onProjectError?: (projectId: string) => void) {
    return readDueMetrics({
      database: testDatabase.database,
      appSecret: APP_SECRET,
      fetch: steam,
      now,
      ...(onProjectError === undefined ? {} : { onProjectError }),
    });
  }

  async function addPerson(email: string, role: 'viewer' | 'member', onProject = true) {
    const userId = (
      await command('identity.createUser', {
        email,
        displayName: role === 'viewer' ? 'Val Viewer' : 'Mira Member',
        role,
        password: PASSWORD,
      })
    ).json<{ id: string }>().id;

    if (onProject) {
      await command('projects.addMember', { projectId, userId });
    }

    return signIn(email);
  }

  describe('WHEN a lead pastes a link and an id', () => {
    it('THEN each is read from Steam at once, and its tile has the title, picture and figures', async () => {
      const response = await track(MAIN_BAR_LINK, CORE);
      const view = await readTab();

      expect(response.statusCode).toBe(200);
      expect(view.canManage).toBe(true);
      expect(view.steamKey).toBeNull();
      // At the end of the tab, in the order pasted, each the size every block starts at.
      expect(view.metrics).toMatchObject([
        {
          source: 'steamWorkshop',
          externalId: MAIN_BAR,
          title: '[LFS] UI Rethemed - Main Bar',
          pictureUrl: `https://images.steamusercontent.com/ugc/${MAIN_BAR}/preview/`,
          url: MAIN_BAR_LINK,
          lastFailure: null,
          figures: { subscribers: 28_953, lifetimeSubscribers: 36_953, visitors: 14_299 },
          range: null,
          line: [{ at: readingDayOf(new Date()), value: 28_953 }],
          change: null,
          width: 1,
          height: 4,
        },
        { externalId: CORE, title: '[LFS] UI Rethemed - Core', width: 1, height: 4 },
      ]);
      expect(view.metrics[0]?.readAt).not.toBeNull();
      // Without a key, the figures only a key brings are not claimed at all.
      expect(view.metrics[0]?.figures).not.toHaveProperty('likes');
    });

    it('THEN Steam is asked once for both, on the endpoint anybody may use', async () => {
      await track(MAIN_BAR, CORE);

      expect(calls).toEqual([
        {
          endpoint: 'ISteamRemoteStorage/GetPublishedFileDetails',
          key: null,
          ids: [MAIN_BAR, CORE],
        },
      ]);
    });

    it('THEN the trail says what was tracked', async () => {
      await track(MAIN_BAR);

      const events = await testDatabase.database
        .selectFrom('domainEvent')
        .select('payload')
        .where('name', '=', 'metrics.tracked')
        .execute();

      expect(events).toMatchObject([{ payload: { titles: ['[LFS] UI Rethemed - Main Bar'] } }]);
    });
  });

  describe('WHEN an item is pasted twice, or is tracked already', () => {
    it('THEN it is tracked once', async () => {
      await track(MAIN_BAR, MAIN_BAR_LINK);
      const again = await track(MAIN_BAR);

      expect(again.statusCode).toBe(200);
      expect((await readTab()).metrics).toHaveLength(1);
    });
  });

  describe('WHEN one of the items is not one Steam shows', () => {
    it('THEN it is refused by its id, and none of them is tracked', async () => {
      const response = await track(MAIN_BAR, UNKNOWN);

      expect(response.statusCode).toBe(422);
      expect(response.json<{ fields?: Record<string, string> }>().fields?.items).toContain(UNKNOWN);
      expect((await readTab()).metrics).toEqual([]);
    });
  });

  describe('WHEN what is pasted is not a link or an id', () => {
    it('THEN it is refused against its line, before Steam is asked', async () => {
      const response = await track(MAIN_BAR, 'https://example.com/?id=12');

      expect(response.statusCode).toBe(422);
      expect(response.json<{ fields?: Record<string, string> }>().fields?.['items.1']).toMatch(
        /not a Workshop link or id/,
      );
      expect(calls).toEqual([]);
    });
  });

  describe('WHEN Steam does not answer as an item is tracked', () => {
    it('THEN it is refused in words worth trying again over, and nothing is kept', async () => {
      steamIsDown = true;

      const response = await track(MAIN_BAR);

      expect(response.statusCode).toBe(422);
      expect(response.json<{ fields?: Record<string, string> }>().fields?.items).toMatch(
        /Steam did not answer \(HTTP 503\)/,
      );
      expect((await readTab()).metrics).toEqual([]);
    });
  });

  describe('WHEN the worker comes round within the hour', () => {
    it('THEN an item read at tracking is not asked about again', async () => {
      await track(MAIN_BAR);
      calls = [];

      expect(await readAt(new Date())).toBe(0);
      expect(calls).toEqual([]);
    });
  });

  describe('WHEN the worker comes round on later days', () => {
    // Fixed days well after today, so a pass near midnight cannot move them.
    const FIRST = new Date('2099-03-01T01:00:00Z');
    const SAME_DAY = new Date('2099-03-01T05:00:00Z');
    const NEXT_DAY = new Date('2099-03-02T05:00:00Z');

    it("THEN every item is read again, and a day's later reading replaces its earlier one", async () => {
      const metricId = await trackOne();

      expect(await readAt(FIRST)).toBe(1);

      known.set(MAIN_BAR, openDetail(MAIN_BAR, '[LFS] UI Rethemed - Main Bar', 29_100));
      expect(await readAt(SAME_DAY)).toBe(1);

      known.set(MAIN_BAR, openDetail(MAIN_BAR, '[LFS] UI Rethemed - Main Bar', 29_400));
      expect(await readAt(NEXT_DAY)).toBe(1);

      const readings = await readingsOf(metricId);

      expect(readings.map((reading) => reading.day)).toEqual([
        readingDayOf(new Date()),
        '2099-03-01',
        '2099-03-02',
      ]);
      expect(readings[1]?.figures).toMatchObject({ subscribers: 29_100 });
      expect(readings[2]?.figures).toMatchObject({ subscribers: 29_400 });
    });

    it("THEN one request answers for all of a project's items", async () => {
      await track(MAIN_BAR, CORE);
      calls = [];

      expect(await readAt(FIRST)).toBe(2);
      expect(calls).toHaveLength(1);
      expect(calls[0]?.ids).toEqual(expect.arrayContaining([MAIN_BAR, CORE]));
    });

    it('THEN an item Steam stops showing says why, and keeps its history and figures', async () => {
      await track(MAIN_BAR, CORE);
      known.delete(CORE);

      await readAt(FIRST);

      const core = (await readTab()).metrics.find((metric) => metric.externalId === CORE);
      const mainBar = (await readTab()).metrics.find((metric) => metric.externalId === MAIN_BAR);

      expect(core?.lastFailure?.reason).toMatch(/Steam no longer shows this item/);
      expect(core?.figures.subscribers).toBe(40_120);
      expect(await readingsOf(core?.id ?? '')).toHaveLength(1);
      expect(mainBar?.lastFailure).toBeNull();
    });

    it('THEN Steam not answering is written on every item, which is tried again an hour on', async () => {
      const metricId = await trackOne();
      const refused: string[] = [];

      steamIsDown = true;
      await readAt(FIRST, (project) => refused.push(project));

      const metric = await testDatabase.database
        .selectFrom('metric')
        .select(['nextReadAt', 'failure'])
        .where('id', '=', metricId)
        .executeTakeFirstOrThrow();

      expect(refused).toEqual([projectId]);
      expect(metric.failure).toMatch(/Steam did not answer \(HTTP 503\)/);
      expect(metric.nextReadAt.toISOString()).toBe('2099-03-01T02:00:00.000Z');

      steamIsDown = false;
      await readAt(SAME_DAY);

      expect((await readTab()).metrics[0]?.lastFailure).toBeNull();
    });

    it("THEN an archived project's items are left alone", async () => {
      await track(MAIN_BAR);
      await command('projects.archive', { projectId });
      calls = [];

      expect(await readAt(FIRST)).toBe(0);
      expect(calls).toEqual([]);
    });
  });

  describe('WHEN a lead asks for one to be read again now', () => {
    const readNow = (metricId: string, cookie?: string) =>
      command('metrics.readNow', { metricId }, cookie);

    it('THEN Steam is asked there and then, and its figures are the new ones', async () => {
      const metricId = await trackOne();

      known.set(MAIN_BAR, openDetail(MAIN_BAR, '[LFS] UI Rethemed - Main Bar', 29_500));
      calls = [];

      const response = await readNow(metricId);
      const metric = (await readTab()).metrics.find((each) => each.id === metricId);

      expect(response.statusCode).toBe(200);
      expect(calls.map((call) => call.ids)).toEqual([[MAIN_BAR]]);
      expect(metric?.figures.subscribers).toBe(29_500);
    });

    it('THEN the overview has every item it adds up read, in one request', async () => {
      await track(MAIN_BAR, CORE);
      const overview = (await command('metrics.addOverview', { projectId })).json<{ id: string }>();

      calls = [];

      expect((await readNow(overview.id)).statusCode).toBe(200);
      expect(calls).toHaveLength(1);
      expect(calls[0]?.ids).toEqual(expect.arrayContaining([MAIN_BAR, CORE]));
    });

    it('THEN Steam not answering is refused in its own words, and written on the item', async () => {
      const metricId = await trackOne();

      steamIsDown = true;

      const response = await readNow(metricId);

      expect(response.statusCode).toBe(422);
      expect(response.json<{ message: string }>().message).toMatch(/Steam did not answer/);
      expect((await readTab()).metrics[0]?.lastFailure?.reason).toMatch(/Steam did not answer/);
    });

    it('THEN somebody who is not a lead may not, nor may anybody on an archived project', async () => {
      const metricId = await trackOne();
      const member = await addPerson('mira@northwind.test', 'member');

      expect((await readNow(metricId, member)).statusCode).toBe(403);

      await command('projects.archive', { projectId });
      calls = [];

      expect((await readNow(metricId)).statusCode).toBe(422);
      expect(calls).toEqual([]);
    });
  });

  describe('WHEN a tile has a reading from a week ago', () => {
    it('THEN its 30 days are the change since then, which says it is less than 30, and its line has both days', async () => {
      const metricId = await trackOne();
      const today = readingDayOf(new Date());

      await recordEarlier(metricId, shiftDay(today, -7), 28_000);

      const view = await readTab();
      const [metric] = view.metrics;

      expect(view.range).toBe('30d');
      expect(metric?.change).toEqual({
        change: 953,
        since: shiftDay(today, -7),
        isWholeWindow: false,
      });
      expect(metric?.line).toEqual([
        { at: shiftDay(today, -7), value: 28_000 },
        { at: today, value: 28_953 },
      ]);
    });

    it('THEN its whole history is there to open, oldest first', async () => {
      const metricId = await trackOne();
      const today = readingDayOf(new Date());

      await recordEarlier(metricId, shiftDay(today, -40), 20_000);
      await recordEarlier(metricId, shiftDay(today, -7), 28_000);

      const history = await query<MetricHistoryView>(`metrics.history?metricId=${metricId}`);

      expect(history.readings.map((reading) => reading.day)).toEqual([
        shiftDay(today, -40),
        shiftDay(today, -7),
        today,
      ]);
      expect(history.readings[0]?.figures).toEqual({ subscribers: 20_000 });
    });
  });

  describe('WHEN the worker reads an item more than once a day', () => {
    const FIRST = new Date('2099-05-01T00:00:00Z');
    const AN_HOUR_ON = new Date('2099-05-01T01:00:00Z');
    const DAYS_LATER = new Date('2099-05-05T00:00:00Z');

    async function samplesOf(metricId: string): Promise<string[]> {
      const history = await query<MetricHistoryView>(`metrics.history?metricId=${metricId}`);

      return history.samples.map((sample) => sample.at);
    }

    it('THEN every reading is kept as it was taken, beside the one a day', async () => {
      const metricId = await trackOne();

      await readAt(FIRST);
      await readAt(AN_HOUR_ON);

      expect(await samplesOf(metricId)).toEqual([FIRST.toISOString(), AN_HOUR_ON.toISOString()]);
      expect((await readingsOf(metricId)).map((reading) => reading.day)).toContain('2099-05-01');
    });

    it('THEN readings older than three days are dropped as the next is written', async () => {
      const metricId = await trackOne();

      await readAt(FIRST);
      await readAt(AN_HOUR_ON);
      await readAt(DAYS_LATER);

      expect(await samplesOf(metricId)).toEqual([DAYS_LATER.toISOString()]);
    });
  });

  describe('WHEN a lead gives the project a Steam key', () => {
    it('THEN a key Steam refuses is refused on its field, and nothing is kept', async () => {
      const response = await command('metrics.setSteamKey', { projectId, key: BAD_KEY });

      expect(response.statusCode).toBe(422);
      expect(response.json<{ fields?: Record<string, string> }>().fields?.key).toMatch(
        /did not accept that key/,
      );
      expect((await readTab()).steamKey).toBeNull();
    });

    it('THEN a key Steam accepts is kept encrypted, and nobody is ever sent it back', async () => {
      await trackOne();
      const response = await command('metrics.setSteamKey', { projectId, key: GOOD_KEY });
      const tab = await ask(`metrics.list?slug=${slug}`);
      const stored = await testDatabase.database
        .selectFrom('projectSteamKey')
        .select('keyEnc')
        .executeTakeFirstOrThrow();
      const events = await testDatabase.database
        .selectFrom('domainEvent')
        .select('payload')
        .where('name', '=', 'metrics.steamKeySet')
        .execute();

      expect(response.statusCode).toBe(200);
      expect(tab.json<{ data: MetricsView }>().data.steamKey).toMatchObject({
        setBy: 'Jake Winters',
      });
      expect(tab.body).not.toContain(GOOD_KEY);
      expect(stored.keyEnc).not.toContain(GOOD_KEY);
      expect(JSON.stringify(events)).not.toContain(GOOD_KEY);
      expect(events).toHaveLength(1);
    });

    it('THEN every item is read again at once, with likes, comments and awards', async () => {
      const metricId = await trackOne();

      await command('metrics.setSteamKey', { projectId, key: GOOD_KEY });
      calls = [];

      expect(await readAt(new Date())).toBe(1);
      expect(calls).toEqual([
        { endpoint: 'IPublishedFileService/GetDetails', key: GOOD_KEY, ids: [MAIN_BAR] },
      ]);

      const [reading] = await readingsOf(metricId);

      expect(reading?.figures).toMatchObject({
        likes: 34,
        dislikes: 7,
        comments: 19,
        awards: 3,
      });
    });

    it('THEN a key Steam stops accepting is said on the tiles, and the history stays', async () => {
      await trackOne();
      await command('metrics.setSteamKey', { projectId, key: GOOD_KEY });

      // As if the key were revoked on Steam after it was kept.
      await readDueMetrics({
        database: testDatabase.database,
        appSecret: APP_SECRET,
        fetch: () => Promise.resolve(new Response('Unauthorized', { status: 401 })),
        now: new Date(),
      });

      const [metric] = (await readTab()).metrics;

      expect(metric?.lastFailure?.reason).toMatch(/did not accept the project's Steam key/);
      expect(metric?.figures.subscribers).toBe(28_953);
    });

    it('THEN removing it goes back to the open figures', async () => {
      await trackOne();
      await command('metrics.setSteamKey', { projectId, key: GOOD_KEY });

      const response = await command('metrics.setSteamKey', { projectId, key: null });

      calls = [];
      await readAt(new Date());

      expect(response.statusCode).toBe(200);
      expect((await readTab()).steamKey).toBeNull();
      expect(calls[0]?.endpoint).toBe('ISteamRemoteStorage/GetPublishedFileDetails');
    });
  });

  describe('WHEN a lead stops tracking an item', () => {
    async function binned(): Promise<DeletedThingsView['things'][number] | undefined> {
      return (await query<DeletedThingsView>('recovery.deletedThings')).things.find(
        (thing) => thing.what === 'Metric',
      );
    }

    it('THEN it leaves the tab and waits in the bin with its readings', async () => {
      const metricId = await trackOne();
      const today = readingDayOf(new Date());

      await recordEarlier(metricId, shiftDay(today, -2), 28_500);
      await recordEarlier(metricId, shiftDay(today, -1), 28_700);

      const response = await command('metrics.remove', { metricId });

      expect(response.statusCode).toBe(200);
      expect((await readTab()).metrics).toEqual([]);
      expect(await readingsOf(metricId)).toEqual([]);
      expect(await binned()).toMatchObject({
        name: '[LFS] UI Rethemed - Main Bar',
        about: '3 days of readings, in Saltmarsh',
      });
    });

    it('THEN putting it back brings every reading with it', async () => {
      const metricId = await trackOne();
      const today = readingDayOf(new Date());

      await recordEarlier(metricId, shiftDay(today, -2), 28_500);
      await command('metrics.remove', { metricId });

      const restored = await command('recovery.restore', { deletedThingId: (await binned())?.id });

      expect(restored.statusCode).toBe(200);
      expect((await readTab()).metrics).toMatchObject([{ id: metricId }]);
      expect(await readingsOf(metricId)).toHaveLength(2);
    });
  });

  describe('WHEN somebody on the project who is not a lead opens the tab', () => {
    it('THEN they see the tiles, and may not track, remove, or set the key', async () => {
      const metricId = await trackOne();
      const member = await addPerson('mira@northwind.test', 'member');

      const view = await readTab(member);

      expect(view.canManage).toBe(false);
      expect(view.metrics).toHaveLength(1);
      expect(
        (await command('metrics.track', { projectId, items: [CORE] }, member)).statusCode,
      ).toBe(403);
      expect((await command('metrics.remove', { metricId }, member)).statusCode).toBe(403);
      expect(
        (await command('metrics.setSteamKey', { projectId, key: GOOD_KEY }, member)).statusCode,
      ).toBe(403);
    });
  });

  describe('WHEN a lead chooses how often the tab is read', () => {
    const MINUTE = 60_000;
    const LATER = new Date('2099-04-01T00:00:00Z');

    async function nextReadOf(metricId: string): Promise<Date> {
      const row = await testDatabase.database
        .selectFrom('metric')
        .select(['nextReadAt'])
        .where('id', '=', metricId)
        .executeTakeFirstOrThrow();

      return row.nextReadAt;
    }

    async function lastReadOf(metricId: string): Promise<Date> {
      const row = await testDatabase.database
        .selectFrom('metric')
        .select(['readAt'])
        .where('id', '=', metricId)
        .executeTakeFirstOrThrow();

      return row.readAt ?? new Date(0);
    }

    it('THEN a project that never chose is read every hour', async () => {
      const metricId = await trackOne();

      expect((await readTab()).readEveryMinutes).toBe(60);
      expect((await nextReadOf(metricId)).getTime() - (await lastReadOf(metricId)).getTime()).toBe(
        60 * MINUTE,
      );
    });

    it('THEN every item is due one new interval after its last reading', async () => {
      const metricId = await trackOne();

      const response = await command('metrics.setReadInterval', { projectId, minutes: 720 });

      expect(response.statusCode).toBe(200);
      expect((await readTab()).readEveryMinutes).toBe(720);
      expect((await nextReadOf(metricId)).getTime() - (await lastReadOf(metricId)).getTime()).toBe(
        720 * MINUTE,
      );
    });

    it('THEN the worker keeps to it from then on', async () => {
      const metricId = await trackOne();

      await command('metrics.setReadInterval', { projectId, minutes: 30 });
      expect(await readAt(LATER)).toBe(1);

      expect((await nextReadOf(metricId)).toISOString()).toBe('2099-04-01T00:30:00.000Z');
    });

    it('THEN anything but the four choices is refused on the field', async () => {
      const response = await command('metrics.setReadInterval', { projectId, minutes: 45 });

      expect(response.statusCode).toBe(422);
    });

    it('THEN somebody who is not a lead may not choose', async () => {
      const member = await addPerson('mira@northwind.test', 'member');

      expect(
        (await command('metrics.setReadInterval', { projectId, minutes: 30 }, member)).statusCode,
      ).toBe(403);
    });
  });

  describe('WHEN a lead chooses the range the tab’s cards show', () => {
    const MINUTE = 60_000;

    /** A reading taken this many minutes ago, as the worker keeps every one for a few days. */
    async function recordSample(metricId: string, minutesAgo: number, subscribers: number) {
      await testDatabase.database
        .insertInto('metricSample')
        .values({
          metricId,
          readAt: new Date(Date.now() - minutesAgo * MINUTE),
          figures: JSON.stringify({ subscribers }),
        })
        .execute();
    }

    it('THEN every card shows it, its line and change over that range', async () => {
      const metricId = await trackOne();
      const today = readingDayOf(new Date());

      await recordEarlier(metricId, shiftDay(today, -7), 28_000);
      await recordEarlier(metricId, shiftDay(today, -40), 20_000);

      expect((await command('metrics.setTabRange', { projectId, range: '7d' })).statusCode).toBe(
        200,
      );

      const view = await readTab();

      expect(view.range).toBe('7d');
      expect(view.metrics[0]).toMatchObject({
        range: null,
        line: [
          { at: shiftDay(today, -7), value: 28_000 },
          { at: today, value: 28_953 },
        ],
        change: { change: 953, isWholeWindow: true },
      });
    });

    it('THEN a range of minutes is drawn from every reading, not a reading a day', async () => {
      const metricId = await trackOne();

      await command('metrics.setReadInterval', { projectId, minutes: 30 });
      await command('metrics.setTabRange', { projectId, range: '30m' });
      await recordSample(metricId, 20, 28_900);

      const [metric] = (await readTab()).metrics;

      expect(metric?.line.map((point) => point.value)).toEqual([28_900, 28_953]);
      expect(metric?.line[0]?.at).toMatch(/T/);
      expect(metric?.change).toMatchObject({ change: 53, isWholeWindow: false });
    });

    it('THEN on a project read too seldom for it, the cards show the shortest range that is offered', async () => {
      const metricId = await trackOne();

      await command('metrics.setTabRange', { projectId, range: '30m' });
      await recordSample(metricId, 70, 28_700);
      await recordSample(metricId, 50, 28_800);

      const view = await readTab();

      // Read every hour, so no half hour: the last hour, which opens on the reading 70 minutes ago.
      expect(view.range).toBe('30m');
      expect(view.metrics[0]?.line.map((point) => point.value)).toEqual([28_700, 28_800, 28_953]);
    });

    it('THEN one card can be given its own, which beats the tab’s until it follows the tab again', async () => {
      const mainBar = await trackOne(MAIN_BAR);
      const core = await trackOne(CORE);
      const today = readingDayOf(new Date());

      await recordEarlier(mainBar, shiftDay(today, -40), 20_000);
      await command('metrics.setTabRange', { projectId, range: '7d' });

      expect(
        (await command('metrics.setCardRange', { metricId: mainBar, range: 'all' })).statusCode,
      ).toBe(200);

      const tiles = (await readTab()).metrics;
      const tileOf = (id: string) => tiles.find((tile) => tile.id === id);

      expect(tileOf(mainBar)).toMatchObject({ range: 'all', change: { change: 8953 } });
      expect(tileOf(mainBar)?.line).toHaveLength(2);
      expect(tileOf(core)?.range).toBeNull();

      await command('metrics.setCardRange', { metricId: mainBar, range: null });

      expect((await readTab()).metrics.find((tile) => tile.id === mainBar)).toMatchObject({
        range: null,
        line: [{ at: today, value: 28_953 }],
      });
    });

    it('THEN anything but the eight ranges is refused, and only a lead may choose, never on an archived project', async () => {
      const metricId = await trackOne();
      const member = await addPerson('mira@northwind.test', 'member');

      expect((await command('metrics.setTabRange', { projectId, range: '2w' })).statusCode).toBe(
        422,
      );
      expect(
        (await command('metrics.setTabRange', { projectId, range: '30m' }, member)).statusCode,
      ).toBe(403);
      expect(
        (await command('metrics.setCardRange', { metricId, range: '30m' }, member)).statusCode,
      ).toBe(403);

      await command('projects.archive', { projectId });

      expect((await command('metrics.setTabRange', { projectId, range: '1d' })).statusCode).toBe(
        422,
      );
      expect((await command('metrics.setCardRange', { metricId, range: '1d' })).statusCode).toBe(
        422,
      );
    });
  });

  describe('WHEN somebody who is not on the project asks', () => {
    it('THEN the project and its items are not there', async () => {
      const metricId = await trackOne();
      const stranger = await addPerson('val@northwind.test', 'viewer', false);

      expect((await ask(`metrics.list?slug=${slug}`, stranger)).statusCode).toBe(404);
      expect((await ask(`metrics.history?metricId=${metricId}`, stranger)).statusCode).toBe(404);
    });
  });

  describe('WHEN the project is archived', () => {
    it('THEN its tiles are read-only', async () => {
      const metricId = await trackOne();

      await command('projects.archive', { projectId });

      expect((await readTab()).canManage).toBe(false);
      expect((await command('metrics.remove', { metricId })).statusCode).toBe(422);
    });
  });

  describe('WHEN a lead adds measures of the project board', () => {
    const DAY = 86_400_000;

    /** The main board's lists, first to last: Backlog, In progress, Ready for review, Done. */
    async function lists() {
      return testDatabase.database
        .selectFrom('list')
        .innerJoin('board', 'board.id', 'list.boardId')
        .select(['list.id', 'list.name', 'board.id as boardId', 'board.name as boardName'])
        .where('board.projectId', '=', projectId)
        .orderBy('list.position')
        .execute();
    }

    async function makeCard(listId: string, title: string): Promise<string> {
      return (await command('board.createCard', { projectId, listId, title })).json<{
        id: string;
      }>().id;
    }

    async function keyOf(cardId: string): Promise<string> {
      return (
        await testDatabase.database
          .selectFrom('card')
          .select('cardKey')
          .where('id', '=', cardId)
          .executeTakeFirstOrThrow()
      ).cardKey;
    }

    async function measure(measureName: string, boardId: string | null = null) {
      return command('metrics.addBoardMeasure', { projectId, measure: measureName, boardId });
    }

    async function tileOf(source: string) {
      const tile = (await readTab()).metrics.find((metric) => metric.source === source);

      if (tile === undefined) {
        throw new Error(`${source} is not on the tab.`);
      }

      return tile;
    }

    /**
     * Four cards: one waiting in the backlog, one taken out of it nine days ago
     * and now blocked, one made straight into In progress three days ago and
     * due yesterday, and one finished today.
     */
    async function aBoardWithWorkOnIt() {
      const [backlog, inProgress, , done] = await lists();

      if (backlog === undefined || inProgress === undefined || done === undefined) {
        throw new Error('The project has no board.');
      }

      const waiting = await makeCard(backlog.id, 'Paint the gulls');
      const stuck = await makeCard(backlog.id, 'Fix the tide tables');
      const late = await makeCard(inProgress.id, 'Rig the ferry');
      const finished = await makeCard(backlog.id, 'Name the inn');
      const now = Date.now();

      await command('board.moveCard', { cardId: stuck, toListId: inProgress.id });
      await command('board.moveCard', { cardId: finished, toListId: done.id });
      // By hand, because nothing in the product back-dates a move or a card.
      await sql`
        update domain_event set occurred_at = ${new Date(now - 9 * DAY).toISOString()}::timestamptz
        where aggregate_id = ${stuck} and name = 'board.cardMoved'
      `.execute(testDatabase.database);
      await testDatabase.database
        .updateTable('card')
        .set({ blocked: true })
        .where('id', '=', stuck)
        .execute();
      await sql`
        update card
        set created_at = ${new Date(now - 3 * DAY).toISOString()}::timestamptz,
            due_on = ${shiftDay(readingDayOf(new Date(now)), -1)}::date
        where id = ${late}
      `.execute(testDatabase.database);

      return { waiting, stuck, late, finished, board: backlog, done };
    }

    it('THEN open against closed counts every card that is not a legend', async () => {
      await aBoardWithWorkOnIt();

      const added = await measure('boardOpenClosed');
      const tile = await tileOf('boardOpenClosed');

      expect(added.statusCode).toBe(200);
      expect(tile.figures).toEqual({ openCards: 3, closedCards: 1 });
      expect(tile.title).toBe('Open vs closed');
      expect(tile.scope).toBe('All boards');
      expect(tile.url).toBeNull();
      expect(tile.cards).toEqual([]);
    });

    it('THEN the longest in progress is the card that left the first list longest ago', async () => {
      const { stuck, late } = await aBoardWithWorkOnIt();

      await measure('boardLongestInProgress');
      await measure('boardInProgress');
      const longest = await tileOf('boardLongestInProgress');

      expect(longest.figures).toEqual({ daysInProgress: 9 });
      // The waiting card is not started, and the finished one is not open.
      expect(longest.cards).toEqual([
        { id: stuck, key: await keyOf(stuck), title: 'Fix the tide tables', days: 9 },
        // Never in the backlog, so its clock started when it was made.
        { id: late, key: await keyOf(late), title: 'Rig the ferry', days: 3 },
      ]);
      expect((await tileOf('boardInProgress')).figures).toEqual({ cardsInProgress: 2 });
    });

    it('THEN closed this week, blocked and overdue each count and name their cards', async () => {
      const { stuck, late, finished } = await aBoardWithWorkOnIt();

      await measure('boardClosedThisWeek');
      await measure('boardBlocked');
      await measure('boardOverdue');

      const closed = await tileOf('boardClosedThisWeek');
      const blocked = await tileOf('boardBlocked');
      const overdue = await tileOf('boardOverdue');

      expect(closed.figures).toEqual({ closedThisWeek: 1 });
      expect(closed.cards.map((card) => [card.id, card.days])).toEqual([[finished, 0]]);
      expect(blocked.figures).toEqual({ blockedCards: 1 });
      expect(blocked.cards.map((card) => [card.id, card.days])).toEqual([[stuck, null]]);
      expect(overdue.figures).toEqual({ overdueCards: 1 });
      expect(overdue.cards.map((card) => [card.id, card.days])).toEqual([[late, 1]]);
    });

    it('THEN the tab measures the board as it is now, not as of the hour', async () => {
      const { waiting, done } = await aBoardWithWorkOnIt();

      await measure('boardOpenClosed');
      await command('board.moveCard', { cardId: waiting, toListId: done.id });

      const tile = await tileOf('boardOpenClosed');

      expect(tile.figures).toEqual({ openCards: 2, closedCards: 2 });
      // And today's point on its line says the same.
      expect(tile.line.at(-1)?.value).toBe(2);
    });

    it('THEN its opened lines end on the board as it is now, by the day and by the hour', async () => {
      const { waiting, done } = await aBoardWithWorkOnIt();

      await measure('boardOpenClosed');
      await command('board.moveCard', { cardId: waiting, toListId: done.id });

      const history = await query<MetricHistoryView>(
        `metrics.history?metricId=${(await tileOf('boardOpenClosed')).id}`,
      );

      expect(history.readings.at(-1)?.figures).toEqual({ openCards: 2, closedCards: 2 });
      expect(history.samples.map((sample) => sample.figures)).toEqual([
        { openCards: 3, closedCards: 1 },
        { openCards: 2, closedCards: 2 },
      ]);
    });

    it('THEN it keeps a reading a day, as a Workshop item does', async () => {
      await aBoardWithWorkOnIt();
      await measure('boardOpenClosed');

      const metricId = (await tileOf('boardOpenClosed')).id;
      const tomorrow = new Date(Date.now() + DAY + 60_000);

      expect(await readAt(tomorrow)).toBe(1);
      expect((await readingsOf(metricId)).map((reading) => reading.figures)).toEqual([
        { openCards: 3, closedCards: 1 },
        { openCards: 3, closedCards: 1 },
      ]);
      // Steam is never asked about the board.
      expect(calls).toEqual([]);
    });

    it('THEN one board can be measured on its own, and each measure of it is kept once', async () => {
      const { board } = await aBoardWithWorkOnIt();

      const first = await measure('boardBlocked', board.boardId);
      const again = await measure('boardBlocked', board.boardId);
      const tab = await readTab();

      expect(again.json<{ id: string }>().id).toBe(first.json<{ id: string }>().id);
      expect(tab.metrics).toHaveLength(1);
      expect(tab.metrics[0]?.scope).toBe(board.boardName);
      expect(tab.metrics[0]?.boardId).toBe(board.boardId);
      expect(tab.boards).toEqual([{ id: board.boardId, name: board.boardName }]);
    });

    it('THEN a board that is not this project’s is not found', async () => {
      const refused = await measure('boardBlocked', '018f8888-0000-7000-8000-00000000dead');

      expect(refused.statusCode).toBe(404);
      expect((await readTab()).metrics).toEqual([]);
    });

    it('THEN somebody on the project who is not a lead may read one but not add one', async () => {
      const { stuck } = await aBoardWithWorkOnIt();

      await measure('boardBlocked');
      const member = await addPerson('mira@northwind.test', 'member');
      const tile = (await readTab(member)).metrics[0];

      expect(
        (
          await command(
            'metrics.addBoardMeasure',
            { projectId, measure: 'boardOverdue', boardId: null },
            member,
          )
        ).statusCode,
      ).toBe(403);
      expect(tile?.figures).toEqual({ blockedCards: 1 });
      // A member opens cards, so the card behind the number is named for them.
      expect(tile?.cards.map((card) => card.id)).toEqual([stuck]);
    });
  });

  describe('WHEN a lead adds the Workshop overview', () => {
    async function overview() {
      const tile = (await readTab()).metrics.find((metric) => metric.source === 'steamOverview');

      if (tile === undefined) {
        throw new Error('The overview is not on the tab.');
      }

      return tile;
    }

    it('THEN its tile is every item added up, and says how many items that is', async () => {
      await track(MAIN_BAR, CORE);

      const response = await command('metrics.addOverview', { projectId });
      const tile = await overview();

      expect(response.statusCode).toBe(200);
      expect(tile).toMatchObject({
        title: 'Workshop overview',
        scope: '2 items',
        url: null,
        lastFailure: null,
        figures: {
          subscribers: 28_953 + 40_120,
          lifetimeSubscribers: 28_953 + 8000 + 40_120 + 8000,
          favourites: 277 * 2,
          visitors: 14_299 * 2,
        },
      });
      expect(tile.readAt).not.toBeNull();
    });

    it('THEN its line is the items added up a day at a time, one tracked later counting from its first reading', async () => {
      const today = readingDayOf(new Date());
      const mainBar = await trackOne(MAIN_BAR);

      await recordEarlier(mainBar, shiftDay(today, -2), 28_500);
      await recordEarlier(mainBar, shiftDay(today, -1), 28_700);
      await track(CORE);
      await command('metrics.addOverview', { projectId });

      const tile = await overview();

      // Core was tracked today, and counts as today's reading on the days before it.
      expect(tile.line).toEqual([
        { at: shiftDay(today, -2), value: 28_500 + 40_120 },
        { at: shiftDay(today, -1), value: 28_700 + 40_120 },
        { at: today, value: 28_953 + 40_120 },
      ]);
      expect(tile.change?.change).toBe(28_953 - 28_500);
    });

    it('THEN its opened history is the items’ readings and samples, added up', async () => {
      const today = readingDayOf(new Date());
      const mainBar = await trackOne(MAIN_BAR);

      await recordEarlier(mainBar, shiftDay(today, -1), 28_700);
      await track(CORE);
      await command('metrics.addOverview', { projectId });

      const history = await query<MetricHistoryView>(
        `metrics.history?metricId=${(await overview()).id}`,
      );

      expect(history.readings.map((reading) => [reading.day, reading.figures.subscribers])).toEqual(
        [
          [shiftDay(today, -1), 68_820],
          [today, 69_073],
        ],
      );
      expect(history.samples.at(-1)?.figures.subscribers).toBe(69_073);
    });

    it('THEN it is added once, and the worker never asks Steam about it', async () => {
      await track(MAIN_BAR, CORE);

      const first = (await command('metrics.addOverview', { projectId })).json<{ id: string }>();
      const again = (await command('metrics.addOverview', { projectId })).json<{ id: string }>();
      const tabs = (await readTab()).metrics.filter((metric) => metric.source === 'steamOverview');

      expect(again.id).toBe(first.id);
      expect(tabs).toHaveLength(1);
      // The two items, due again in a century; the overview is never claimed.
      expect(await readAt(new Date('2099-01-01T00:00:00Z'))).toBe(2);
    });

    it('THEN somebody on the project who is not a lead may not add it', async () => {
      const member = await addPerson('mira@northwind.test', 'member');

      expect((await command('metrics.addOverview', { projectId }, member)).statusCode).toBe(403);
    });
  });

  describe('WHEN a lead arranges the tab', () => {
    async function layout() {
      return (await readTab()).metrics.map((metric) => ({
        id: metric.id,
        column: metric.column,
        row: metric.row,
        width: metric.width,
        height: metric.height,
      }));
    }

    async function threeBlocks() {
      await track(MAIN_BAR, CORE);
      await command('metrics.addOverview', { projectId });

      const [mainBar, core, overview] = (await layout()).map((block) => block.id);

      if (mainBar === undefined || core === undefined || overview === undefined) {
        throw new Error('The tab does not have three blocks.');
      }

      return { mainBar, core, overview };
    }

    it('THEN every block sits where it was put, gaps and all, read across the rows', async () => {
      const { mainBar, core, overview } = await threeBlocks();

      // Core parked under Main Bar, a row clear of it, rather than packed up
      // into the first gap it fits.
      const response = await command('metrics.arrange', {
        projectId,
        blocks: [
          { blockId: core, column: 2, row: 5, width: 1, height: 3 },
          { blockId: overview, column: 0, row: 0, width: 2, height: 4 },
          { blockId: mainBar, column: 2, row: 0, width: 1, height: 4 },
        ],
      });

      expect(response.statusCode).toBe(200);
      expect(await layout()).toEqual([
        { id: overview, column: 0, row: 0, width: 2, height: 4 },
        { id: mainBar, column: 2, row: 0, width: 1, height: 4 },
        { id: core, column: 2, row: 5, width: 1, height: 3 },
      ]);
    });

    it('THEN a block left off the list is taken off the grid, to be laid after the rest', async () => {
      const { mainBar, core, overview } = await threeBlocks();

      await command('metrics.arrange', {
        projectId,
        blocks: [{ blockId: overview, column: 1, row: 2, width: 1, height: 4 }],
      });

      expect(await layout()).toEqual([
        { id: overview, column: 1, row: 2, width: 1, height: 4 },
        { id: mainBar, column: null, row: null, width: 1, height: 4 },
        { id: core, column: null, row: null, width: 1, height: 4 },
      ]);
    });

    it('THEN a block added afterwards is put nowhere yet, after the rest', async () => {
      const { mainBar, core, overview } = await threeBlocks();

      await command('metrics.arrange', {
        projectId,
        blocks: [
          { blockId: overview, column: 0, row: 0, width: 1, height: 4 },
          { blockId: core, column: 1, row: 0, width: 1, height: 4 },
          { blockId: mainBar, column: 2, row: 0, width: 1, height: 4 },
        ],
      });
      await command('metrics.addBoardMeasure', {
        projectId,
        measure: 'boardOpenClosed',
        boardId: null,
      });

      const metrics = (await readTab()).metrics;

      expect(metrics.map((metric) => metric.source)).toEqual([
        'steamOverview',
        'steamWorkshop',
        'steamWorkshop',
        'boardOpenClosed',
      ]);
      expect(metrics.at(-1)).toMatchObject({ column: null, row: null, width: 1, height: 4 });
    });

    it('THEN a block that is not this project’s refuses the whole arrangement', async () => {
      const { mainBar, core } = await threeBlocks();
      const before = await layout();

      const response = await command('metrics.arrange', {
        projectId,
        blocks: [
          { blockId: core, column: 0, row: 0, width: 2, height: 4 },
          {
            blockId: '018f8888-0000-7000-8000-00000000dead',
            column: 2,
            row: 0,
            width: 1,
            height: 4,
          },
          { blockId: mainBar, column: 3, row: 0, width: 1, height: 4 },
        ],
      });

      expect(response.statusCode).toBe(404);
      expect(await layout()).toEqual(before);
    });

    it('THEN a size off the grid, a block over another, or a block listed twice is refused', async () => {
      const { mainBar, core } = await threeBlocks();
      const arrange = (blocks: readonly object[]) =>
        command('metrics.arrange', { projectId, blocks });

      const tooWide = await arrange([{ blockId: mainBar, column: 0, row: 0, width: 5, height: 4 }]);
      const offTheEdge = await arrange([
        { blockId: mainBar, column: 10, row: 0, width: 4, height: 4 },
      ]);
      const onTopOfAnother = await arrange([
        { blockId: mainBar, column: 0, row: 0, width: 2, height: 4 },
        { blockId: core, column: 1, row: 3, width: 1, height: 4 },
      ]);
      const twice = await arrange([
        { blockId: mainBar, column: 0, row: 0, width: 1, height: 4 },
        { blockId: mainBar, column: 1, row: 0, width: 2, height: 4 },
      ]);

      expect(tooWide.statusCode).toBe(422);
      expect(offTheEdge.statusCode).toBe(422);
      expect(onTopOfAnother.statusCode).toBe(422);
      expect(twice.statusCode).toBe(422);
    });

    it('THEN somebody on the project who is not a lead may not arrange it', async () => {
      const { mainBar } = await threeBlocks();
      const member = await addPerson('mira@northwind.test', 'member');

      expect(
        (
          await command(
            'metrics.arrange',
            {
              projectId,
              blocks: [{ blockId: mainBar, column: 0, row: 0, width: 2, height: 4 }],
            },
            member,
          )
        ).statusCode,
      ).toBe(403);
    });
  });

  describe('WHEN a lead lays the tab out with dividers, headings, notes and goals', () => {
    type Laid = MetricsView['layoutBlocks'][number];

    /** Adds a block and answers it as the tab reads it: the last one laid. */
    async function addBlock(body: Record<string, unknown>): Promise<Laid> {
      const response = await command('metrics.addLayoutBlock', {
        projectId,
        ...body,
      });

      expect(response.statusCode).toBe(200);

      const laid = (await readTab()).layoutBlocks.at(-1);

      if (laid === undefined) {
        throw new Error('Nothing was laid on the tab.');
      }

      return laid;
    }

    async function aimAtMainBar(target = 30_000): Promise<{ metricId: string; goal: Laid }> {
      const metricId = await trackOne();
      const goal = await addBlock({
        kind: 'goal',
        text: 'Thirty thousand',
        goal: { metricId, figure: 'subscribers', target },
      });

      return { metricId, goal };
    }

    async function mainBarGoal() {
      return {
        metricId: await trackOne(),
        figure: 'subscribers',
        target: 100,
      };
    }

    it('THEN each goes at the foot of the tab at the size its kind starts at', async () => {
      const { metricId } = await aimAtMainBar();

      await addBlock({ kind: 'divider', text: 'Board', width: 6 });
      await addBlock({ kind: 'heading', text: 'This month' });
      await addBlock({
        kind: 'note',
        text: 'Read on Mondays.\nAsk before changing.',
      });

      const laid = (await readTab()).layoutBlocks.map((block) => ({
        kind: block.kind,
        text: block.text,
        goal: block.goal,
        size: [block.width, block.height],
        cell: [block.column, block.row],
      }));

      expect(laid).toEqual([
        {
          kind: 'goal',
          text: 'Thirty thousand',
          goal: { metricId, figure: 'subscribers', target: 30_000 },
          size: [1, 2],
          cell: [null, null],
        },
        { kind: 'divider', text: 'Board', goal: null, size: [6, 1], cell: [null, null] },
        { kind: 'heading', text: 'This month', goal: null, size: [2, 1], cell: [null, null] },
        {
          kind: 'note',
          text: 'Read on Mondays.\nAsk before changing.',
          goal: null,
          size: [1, 2],
          cell: [null, null],
        },
      ]);
    });

    it('THEN one asked wider than its kind may be is as wide as it may be', async () => {
      expect(await addBlock({ kind: 'note', text: 'Wide', width: 9 })).toMatchObject({ width: 6 });
      expect(
        await addBlock({
          kind: 'goal',
          text: '',
          width: 12,
          goal: await mainBarGoal(),
        }),
      ).toMatchObject({
        width: 4,
      });
    });

    it('THEN a goal with nothing to aim at, an aim on another kind, a blank heading or words on a vertical divider are refused', async () => {
      const add = (body: Record<string, unknown>) =>
        command('metrics.addLayoutBlock', { projectId, ...body });
      const goal = await mainBarGoal();

      expect((await add({ kind: 'goal', text: 'Aimless' })).statusCode).toBe(422);
      expect((await add({ kind: 'divider', goal })).statusCode).toBe(422);
      expect((await add({ kind: 'heading', text: '   ' })).statusCode).toBe(422);
      expect((await add({ kind: 'verticalDivider', text: 'Side' })).statusCode).toBe(422);
      expect(
        (
          await add({
            kind: 'goal',
            goal: { ...goal, metricId: '018f8888-0000-7000-8000-00000000dead' },
          })
        ).statusCode,
      ).toBe(404);
      expect((await readTab()).layoutBlocks).toEqual([]);
    });

    it('THEN a lead can change what one says, and what a goal aims at', async () => {
      const { metricId, goal } = await aimAtMainBar();
      const note = await addBlock({ kind: 'note', text: 'First draft' });

      const renamed = await command('metrics.editLayoutBlock', {
        blockId: note.id,
        text: 'Second draft',
      });
      const raised = await command('metrics.editLayoutBlock', {
        blockId: goal.id,
        text: 'Forty thousand',
        goal: { metricId, figure: 'subscribers', target: 40_000 },
      });

      expect(renamed.statusCode).toBe(200);
      expect(raised.statusCode).toBe(200);
      expect((await readTab()).layoutBlocks).toMatchObject([
        { id: goal.id, text: 'Forty thousand', goal: { target: 40_000 } },
        { id: note.id, text: 'Second draft', goal: null },
      ]);
    });

    it('THEN a goal left without an aim, a note given one, or a vertical divider given words is refused', async () => {
      const { metricId, goal } = await aimAtMainBar();
      const note = await addBlock({ kind: 'note', text: 'Plain' });
      const heading = await addBlock({ kind: 'heading', text: 'Top' });
      const line = await addBlock({ kind: 'verticalDivider' });

      const aimless = await command('metrics.editLayoutBlock', {
        blockId: goal.id,
        text: '',
      });
      const aimed = await command('metrics.editLayoutBlock', {
        blockId: note.id,
        text: 'Plain',
        goal: { metricId, figure: 'subscribers', target: 5 },
      });
      const blank = await command('metrics.editLayoutBlock', {
        blockId: heading.id,
        text: '',
      });
      const said = await command('metrics.editLayoutBlock', { blockId: line.id, text: 'Side' });

      expect(aimless.statusCode).toBe(422);
      expect(aimed.statusCode).toBe(422);
      expect(blank.statusCode).toBe(422);
      expect(said.statusCode).toBe(422);
    });

    it('THEN taking one off leaves the rest, and it is not there to take off twice', async () => {
      const divider = await addBlock({ kind: 'divider', text: '' });
      const note = await addBlock({ kind: 'note', text: 'Stays' });

      const removed = await command('metrics.removeLayoutBlock', {
        blockId: divider.id,
      });
      const again = await command('metrics.removeLayoutBlock', {
        blockId: divider.id,
      });

      expect(removed.statusCode).toBe(200);
      expect(again.statusCode).toBe(404);
      expect((await readTab()).layoutBlocks).toMatchObject([{ id: note.id }]);
    });

    it('THEN a goal goes to the bin with what it aims at, and comes back with it', async () => {
      const { metricId, goal } = await aimAtMainBar();

      await command('metrics.remove', { metricId });

      expect((await readTab()).layoutBlocks).toEqual([]);

      const binned = (await query<DeletedThingsView>('recovery.deletedThings')).things.find(
        (thing) => thing.what === 'Metric',
      );
      const restored = await command('recovery.restore', {
        deletedThingId: binned?.id,
      });

      expect(restored.statusCode).toBe(200);
      expect((await readTab()).layoutBlocks).toEqual([goal]);
    });

    it('THEN they are arranged among the measures, each held to the sizes its kind may be', async () => {
      const metricId = await trackOne();
      const divider = await addBlock({ kind: 'divider', text: 'Below' });
      const note = await addBlock({ kind: 'note', text: 'Beside' });
      const arrange = (blocks: readonly object[]) =>
        command('metrics.arrange', { projectId, blocks });

      const laidOut = await arrange([
        { blockId: metricId, column: 0, row: 0, width: 1, height: 4 },
        { blockId: note.id, column: 1, row: 0, width: 2, height: 1 },
        { blockId: divider.id, column: 0, row: 4, width: 12, height: 1 },
      ]);
      const tallDivider = await arrange([
        { blockId: divider.id, column: 0, row: 0, width: 12, height: 2 },
      ]);
      const shortMeasure = await arrange([
        { blockId: metricId, column: 0, row: 0, width: 1, height: 1 },
      ]);
      const wideNote = await arrange([
        { blockId: note.id, column: 0, row: 0, width: 7, height: 1 },
      ]);

      expect(laidOut.statusCode).toBe(200);
      expect(tallDivider.statusCode).toBe(422);
      expect(shortMeasure.statusCode).toBe(422);
      expect(wideNote.statusCode).toBe(422);

      const view = await readTab();

      expect(view.metrics).toMatchObject([{ id: metricId, column: 0, row: 0 }]);
      // Read across the rows, as the tab is: the note beside the measure, then the divider under both.
      expect(view.layoutBlocks).toMatchObject([
        { id: note.id, column: 1, row: 0, width: 2, height: 1 },
        { id: divider.id, column: 0, row: 4, width: 12, height: 1 },
      ]);
    });

    it('THEN a vertical divider runs down a column’s edge beside the blocks there, never the grid’s own', async () => {
      const metricId = await trackOne();
      const line = await addBlock({ kind: 'verticalDivider' });
      const arrange = (blocks: readonly object[]) =>
        command('metrics.arrange', { projectId, blocks });

      // Down the left edge of column 1, beside the measure that sits in it.
      const beside = await arrange([
        { blockId: metricId, column: 1, row: 0, width: 1, height: 4 },
        { blockId: line.id, column: 1, row: 0, width: 1, height: 12 },
      ]);
      const onTheGridsEdge = await arrange([
        { blockId: line.id, column: 0, row: 0, width: 1, height: 4 },
      ]);
      const wide = await arrange([{ blockId: line.id, column: 1, row: 0, width: 2, height: 4 }]);
      const tooLong = await arrange([
        { blockId: line.id, column: 1, row: 0, width: 1, height: 41 },
      ]);

      expect(line).toMatchObject({ kind: 'verticalDivider', width: 1, height: 4 });
      expect(beside.statusCode).toBe(200);
      expect(onTheGridsEdge.statusCode).toBe(422);
      expect(wide.statusCode).toBe(422);
      expect(tooLong.statusCode).toBe(422);
      expect((await readTab()).layoutBlocks).toMatchObject([
        { id: line.id, column: 1, row: 0, width: 1, height: 12 },
      ]);
    });

    it('THEN a block added afterwards follows every block already there, of either kind', async () => {
      await addBlock({ kind: 'divider', text: '' });
      await addBlock({ kind: 'divider', text: '' });

      const places = await testDatabase.database
        .selectFrom('metricLayoutBlock')
        .select('place')
        .orderBy('place')
        .execute();
      const metricId = await trackOne();
      const metric = await testDatabase.database
        .selectFrom('metric')
        .select('place')
        .where('id', '=', metricId)
        .executeTakeFirstOrThrow();

      expect(places.map((row) => row.place)).toEqual([0, 1]);
      expect(metric.place).toBe(2);
    });

    it('THEN somebody on the project who is not a lead sees them, and may not change them', async () => {
      const note = await addBlock({ kind: 'note', text: 'For everyone' });
      const member = await addPerson('mira@northwind.test', 'member');

      expect((await readTab(member)).layoutBlocks).toMatchObject([{ id: note.id }]);
      expect(
        (await command('metrics.addLayoutBlock', { projectId, kind: 'divider' }, member))
          .statusCode,
      ).toBe(403);
      expect(
        (await command('metrics.editLayoutBlock', { blockId: note.id, text: 'Mine' }, member))
          .statusCode,
      ).toBe(403);
      expect(
        (await command('metrics.removeLayoutBlock', { blockId: note.id }, member)).statusCode,
      ).toBe(403);
    });

    it('THEN an archived project’s blocks stay as they are', async () => {
      const note = await addBlock({ kind: 'note', text: 'Frozen' });

      await command('projects.archive', { projectId });

      expect(
        (
          await command('metrics.addLayoutBlock', {
            projectId,
            kind: 'divider',
          })
        ).statusCode,
      ).toBe(422);
      expect(
        (
          await command('metrics.editLayoutBlock', {
            blockId: note.id,
            text: 'Thawed',
          })
        ).statusCode,
      ).toBe(422);
      expect((await command('metrics.removeLayoutBlock', { blockId: note.id })).statusCode).toBe(
        422,
      );
    });
  });
});
