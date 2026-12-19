import { createTestDatabase, seedInstall, type TestDatabase } from '@lpm/database/testing';
import {
  MAXIMUM_CARDS_PER_LIST,
  MAXIMUM_TASK_SEARCH_LENGTH,
  MAXIMUM_TASKS_LISTED,
  type BoardView,
  type CardDetailView,
  type TaskListView,
} from '@lpm/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createStubObjectStore } from '../../storage/index.js';
import { createStubRedis } from '../../testing/index.js';
import { createServer } from '../../server/create-server.js';
import { readEnvironment } from '../../server/environment.js';
import { hashPassword } from '../identity/password-hasher.js';

const PASSWORD = 'correct-horse-battery';
const OWNER_EMAIL = 'jake@northwind.test';
const REPO = 'northwind/drowned-reach';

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

/**
 * The cards every search below is asked of.
 *
 * Chosen so each way a card can be found has one card that only it finds: a
 * word in a title, a word in a description, a key, and a number that is the end
 * of one key and the middle or the start of two others.
 */
const CARDS = [
  {
    cardKey: 'DRCH-ART-31',
    title: 'Watchtower retopo',
    description: 'The silhouette reads badly from the harbour.',
  },
  { cardKey: 'DRCH-ART-131', title: 'Lighthouse lamp glow', description: null },
  { cardKey: 'DRCH-ART-310', title: 'Harbour fog cards', description: null },
  { cardKey: 'DRCH-TASK-5', title: 'Crane winch clips through the deck', description: null },
  {
    cardKey: 'DRCH-BUG-8',
    title: 'Dock planks',
    description: 'The crane casts no shadow at dusk.',
  },
] as const;

let commandCounter = 0;

function nextCommandId(): string {
  commandCounter += 1;
  return `018f3333-0000-7000-8000-${String(commandCounter).padStart(12, '0')}`;
}

describe('GIVEN a board of cards somebody is looking for one of', () => {
  let testDatabase: TestDatabase;
  let server: FastifyInstance;
  let passwordHash: string;
  let accountId: string;
  let ownerCookie: string;
  let projectId: string;

  const redis = createStubRedis();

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

    const signedIn = await server.inject({
      method: 'POST',
      url: '/api/c/identity.signIn',
      payload: { commandId: nextCommandId(), email: OWNER_EMAIL, password: PASSWORD },
    });

    ownerCookie = signedIn.cookies.find((cookie) => cookie.name === 'lpm_session')?.value ?? '';
    projectId = (await command('projects.create', { name: 'Drowned Reach', code: 'DRCH' })).json<{
      id: string;
    }>().id;

    await seedCards(
      CARDS.map((card, index) => ({ ...card, position: (index + 1) * 1000 })),
      await firstListId(),
    );
  });

  async function command(name: string, body: Record<string, unknown>) {
    return server.inject({
      method: 'POST',
      url: `/api/c/${name}`,
      payload: { commandId: nextCommandId(), ...body },
      cookies: { lpm_session: ownerCookie },
    });
  }

  async function firstListId(boardId?: string): Promise<string> {
    const list = await testDatabase.database
      .selectFrom('list')
      .innerJoin('board', 'board.id', 'list.boardId')
      .select('list.id')
      .where('board.projectId', '=', projectId)
      .$if(boardId !== undefined, (query) => query.where('board.id', '=', boardId ?? ''))
      .orderBy('board.position')
      .orderBy('list.position')
      .executeTakeFirstOrThrow();

    return list.id;
  }

  interface CardToSeed {
    readonly cardKey: string;
    readonly title: string;
    readonly description?: string | null;
    readonly position: number;
    readonly milestoneId?: string;
  }

  /** Straight into the table, in one statement, for the reason `board.test.ts` gives. */
  async function seedCards(cards: readonly CardToSeed[], listId: string): Promise<void> {
    const task = await testDatabase.database
      .selectFrom('cardType')
      .select('id')
      .where('projectId', '=', projectId)
      .where('prefix', '=', 'TASK')
      .executeTakeFirstOrThrow();

    await testDatabase.database
      .insertInto('card')
      .values(
        cards.map((card) => ({
          accountId,
          projectId,
          listId,
          cardKey: card.cardKey,
          title: card.title,
          description: card.description ?? null,
          cardTypeId: task.id,
          position: card.position,
          milestoneId: card.milestoneId ?? null,
        })),
      )
      .execute();
  }

  async function idOfCard(cardKey: string): Promise<string> {
    const card = await testDatabase.database
      .selectFrom('card')
      .select('id')
      .where('cardKey', '=', cardKey)
      .executeTakeFirstOrThrow();

    return card.id;
  }

  function ask(queryName: string, search: string, boardId?: string) {
    const params = new URLSearchParams({ slug: 'drowned-reach', search });

    if (boardId !== undefined) {
      params.set('boardId', boardId);
    }

    return server.inject({
      method: 'GET',
      url: `/api/q/${queryName}?${params.toString()}`,
      cookies: { lpm_session: ownerCookie },
    });
  }

  async function searchBoard(search: string, boardId?: string): Promise<BoardView> {
    return (await ask('board.view', search, boardId)).json<{ data: BoardView }>().data;
  }

  /** The keys the board draws for a search, down the lists in board order. */
  async function keysFound(search: string): Promise<string[]> {
    const board = await searchBoard(search);

    return board.lists.flatMap((list) => list.cards.map((card) => card.cardKey));
  }

  async function searchList(search: string): Promise<TaskListView> {
    return (await ask('board.taskList', search)).json<{ data: TaskListView }>().data;
  }

  describe('WHEN nothing is searched for, or only spaces', () => {
    it('THEN every card is on the board, as it was before there was a search', async () => {
      expect(await keysFound('')).toEqual(CARDS.map((card) => card.cardKey));
      expect(await keysFound('   ')).toEqual(CARDS.map((card) => card.cardKey));
    });
  });

  describe('WHEN a word from a title is searched for, in another case', () => {
    it('THEN only the card with it in its title is found', async () => {
      expect(await keysFound('WINCH')).toEqual(['DRCH-TASK-5']);
    });
  });

  describe('WHEN words from a description are searched for', () => {
    it('THEN the card they are written in is found, though its title does not say them', async () => {
      expect(await keysFound('no shadow')).toEqual(['DRCH-BUG-8']);
    });

    it('THEN the chip still does not carry the description it was found by', async () => {
      const [chip] = (await searchBoard('no shadow')).lists.flatMap((list) => list.cards);

      expect(chip).not.toHaveProperty('description');
    });

    it('THEN a word in one title and another description finds both', async () => {
      expect(await keysFound('crane')).toEqual(['DRCH-TASK-5', 'DRCH-BUG-8']);
    });
  });

  describe('WHEN a key is searched for', () => {
    it('THEN the whole key, in any case, finds that card and no other', async () => {
      expect(await keysFound('drch-art-31')).toEqual(['DRCH-ART-31']);
    });

    it('THEN its number alone finds it, though its title holds no number', async () => {
      // 131 ends in 31 and 310 starts with it. Neither is card 31.
      expect(await keysFound('31')).toEqual(['DRCH-ART-31']);
    });

    it('THEN the end of it, from a dash, finds it', async () => {
      expect(await keysFound('ART-31')).toEqual(['DRCH-ART-31']);
    });
  });

  describe('WHEN what is typed would be a wildcard to the database', () => {
    it('THEN it is searched for as written, rather than matching everything', async () => {
      await seedCards(
        [
          { cardKey: 'DRCH-TASK-90', title: 'Rebind shadow_key', position: 9000 },
          { cardKey: 'DRCH-TASK-91', title: 'Rebind shadowXkey', position: 9100 },
        ],
        await firstListId(),
      );

      expect(await keysFound('shadow_key')).toEqual(['DRCH-TASK-90']);
      expect(await keysFound('%')).toEqual([]);
    });
  });

  describe('WHEN nothing on the board matches', () => {
    it('THEN every list is still drawn, empty, and still counts its open cards', async () => {
      const board = await searchBoard('kraken');

      expect(board.lists.map((list) => list.name)).toEqual([
        'Backlog',
        'In progress',
        'Ready for review',
        'Done',
      ]);
      expect(board.lists.every((list) => list.cards.length === 0)).toBe(true);
      // The count is what the work-in-progress limit is held against, and a
      // search is not allowed to clear that warning.
      expect(board.lists[0]?.count).toBe(CARDS.length);
    });
  });

  describe('WHEN a card under a legend is what is found', () => {
    it('THEN the legend stays on the board beside it, as the way to the clump', async () => {
      const legend = await idOfCard('DRCH-ART-310');

      await testDatabase.database
        .updateTable('card')
        .set({ isLegend: true })
        .where('id', '=', legend)
        .execute();
      await testDatabase.database
        .updateTable('card')
        .set({ legendId: legend })
        .where('cardKey', '=', 'DRCH-TASK-5')
        .execute();

      expect(await keysFound('winch')).toEqual(['DRCH-ART-310', 'DRCH-TASK-5']);
    });
  });

  describe('WHEN the card is further down its list than the board returns', () => {
    it('THEN the search finds it anyway, because it runs before the cap', async () => {
      const listId = await firstListId();

      await seedCards(
        Array.from({ length: MAXIMUM_CARDS_PER_LIST }, (_, index) => ({
          cardKey: `DRCH-TASK-${String(1000 + index)}`,
          title: `Filler ${String(index)}`,
          position: 10_000 + index,
        })),
        listId,
      );
      await seedCards(
        [{ cardKey: 'DRCH-TASK-4000', title: 'Needle in the backlog', position: 99_999 }],
        listId,
      );

      expect(await keysFound('')).not.toContain('DRCH-TASK-4000');
      expect(await keysFound('needle')).toEqual(['DRCH-TASK-4000']);
    });
  });

  describe('WHEN another of the project’s boards is searched', () => {
    it('THEN the search narrows that board, not the main one', async () => {
      const made = await command('board.createBoard', { projectId, name: 'QOL sprint' });
      const sprintId = made.json<{ id: string }>().id;

      await seedCards(
        [{ cardKey: 'DRCH-TASK-60', title: 'Crane cable sag', position: 1000 }],
        await firstListId(sprintId),
      );

      const sprint = await searchBoard('crane', sprintId);

      expect(sprint.boardId).toBe(sprintId);
      expect(sprint.lists.flatMap((list) => list.cards.map((card) => card.cardKey))).toEqual([
        'DRCH-TASK-60',
      ]);
      expect(await keysFound('crane')).toEqual(['DRCH-TASK-5', 'DRCH-BUG-8']);
    });
  });

  describe('WHEN the board is searched by somebody who counts the statements', () => {
    it('THEN it is still one statement, with the search compiled into it', async () => {
      let statements = 0;
      const counting = testDatabase.database.withPlugin({
        transformQuery: (args) => {
          statements += 1;
          return args.node;
        },
        transformResult: (args) => Promise.resolve(args.result),
      });
      const countingServer = await createServer({
        environment: testEnvironment,
        database: counting,
        redis: createStubRedis(),
        storage: createStubObjectStore(),
      });

      try {
        const response = await countingServer.inject({
          method: 'GET',
          url: '/api/q/board.view?slug=drowned-reach&search=crane',
          cookies: { lpm_session: ownerCookie },
        });

        expect(response.statusCode).toBe(200);
        // The session, the caller's role, and the board.
        expect(statements).toBe(3);
      } finally {
        await countingServer.close();
      }
    });
  });

  describe('WHEN a search is longer than anybody types to find a card', () => {
    it('THEN it is refused rather than compared against every card', async () => {
      const response = await ask('board.view', 'x'.repeat(MAXIMUM_TASK_SEARCH_LENGTH + 1));

      expect(response.statusCode).toBe(422);
    });
  });

  describe('WHEN the task list is searched', () => {
    it('THEN it finds what the board finds, by the same rules', async () => {
      expect((await searchList('31')).rows.map((row) => row.cardKey)).toEqual(['DRCH-ART-31']);
      expect((await searchList('no shadow')).rows.map((row) => row.cardKey)).toEqual([
        'DRCH-BUG-8',
      ]);
    });

    it('THEN it says how many cards the board holds, so a narrowed list can say what it is out of', async () => {
      const listed = await searchList('crane');

      expect(listed.rows).toHaveLength(2);
      expect(listed.total).toBe(CARDS.length);
      expect(listed.omitted).toBe(0);
    });

    it('THEN every milestone is still offered, including those on cards it did not find', async () => {
      const milestone = await testDatabase.database
        .insertInto('milestone')
        .values({
          accountId,
          projectId,
          name: 'Vertical slice',
          startsOn: '2026-11-01',
          shipsOn: '2026-12-01',
        })
        .returning('id')
        .executeTakeFirstOrThrow();

      await testDatabase.database
        .updateTable('card')
        .set({ milestoneId: milestone.id })
        .where('cardKey', '=', 'DRCH-ART-131')
        .execute();

      const listed = await searchList('winch');

      expect(listed.rows.map((row) => row.cardKey)).toEqual(['DRCH-TASK-5']);
      expect(listed.milestones).toEqual([{ id: milestone.id, name: 'Vertical slice' }]);
    });

    it('THEN a card past the cap is still found, because the cap comes after the search', async () => {
      const listId = await firstListId();

      await seedCards(
        Array.from({ length: MAXIMUM_TASKS_LISTED }, (_, index) => ({
          cardKey: `DRCH-TASK-${String(1000 + index)}`,
          title: `Filler ${String(index)}`,
          position: 10_000 + index,
        })),
        listId,
      );
      await seedCards(
        [{ cardKey: 'DRCH-TASK-4000', title: 'Needle in the backlog', position: 99_999 }],
        listId,
      );

      const everything = await searchList('');
      const found = await searchList('needle');

      expect(everything.rows.map((row) => row.cardKey)).not.toContain('DRCH-TASK-4000');
      expect(everything.omitted).toBeGreaterThan(0);
      expect(found.rows.map((row) => row.cardKey)).toEqual(['DRCH-TASK-4000']);
      expect(found.omitted).toBe(0);
    });
  });

  describe('WHEN a card is opened', () => {
    async function openCard(cardKey: string): Promise<CardDetailView> {
      const response = await server.inject({
        method: 'GET',
        url: `/api/q/board.cardDetail?cardId=${await idOfCard(cardKey)}`,
        cookies: { lpm_session: ownerCookie },
      });

      return response.json<{ data: CardDetailView }>().data;
    }

    async function connect(provider: 'github' | 'gitea'): Promise<void> {
      await testDatabase.database
        .insertInto('scmConnection')
        .values({
          accountId,
          projectId,
          provider,
          repoFullName: REPO,
          webhookSecretEnc: 'not read by anything in this suite',
        })
        .execute();
    }

    async function linkToIssue(cardKey: string): Promise<void> {
      await testDatabase.database
        .updateTable('card')
        .set({
          source: 'github',
          externalId: '9001',
          externalRef: '41',
          externalUrl: `https://github.com/${REPO}/issues/41`,
        })
        .where('cardKey', '=', cardKey)
        .execute();
    }

    it('THEN a card synced with a GitHub issue carries the issue, to link to', async () => {
      await connect('github');
      await linkToIssue('DRCH-TASK-5');

      expect((await openCard('DRCH-TASK-5')).externalIssue).toEqual({
        ref: '41',
        url: `https://github.com/${REPO}/issues/41`,
      });
    });

    it('THEN a card on the same project that is not synced carries none', async () => {
      await connect('github');
      await linkToIssue('DRCH-TASK-5');

      expect((await openCard('DRCH-BUG-8')).externalIssue).toBeNull();
    });

    it('THEN a card keeps no link once the project has no GitHub connection', async () => {
      await linkToIssue('DRCH-TASK-5');

      expect((await openCard('DRCH-TASK-5')).externalIssue).toBeNull();
    });

    it('THEN a card on a project connected to another forge carries none', async () => {
      await connect('gitea');
      await linkToIssue('DRCH-TASK-5');

      expect((await openCard('DRCH-TASK-5')).externalIssue).toBeNull();
    });
  });
});
