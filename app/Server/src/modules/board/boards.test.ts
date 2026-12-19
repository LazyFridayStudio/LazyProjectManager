import { createTestDatabase, seedInstall, type TestDatabase } from '@lpm/database/testing';
import type { BoardView, CardDetailView, TaskListView } from '@lpm/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createStubObjectStore } from '../../storage/index.js';
import { createStubRedis } from '../../testing/index.js';
import { createServer } from '../../server/create-server.js';
import { readEnvironment } from '../../server/environment.js';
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
  return `018f5555-0000-7000-8000-${String(commandCounter).padStart(12, '0')}`;
}

function readSessionCookie(cookies: readonly { name: string; value: string }[]): string {
  const cookie = cookies.find((candidate) => candidate.name === 'lpm_session');

  if (cookie === undefined) {
    throw new Error('Expected a session cookie to have been set.');
  }

  return cookie.value;
}

type Response = Awaited<ReturnType<FastifyInstance['inject']>>;

describe('GIVEN a project that starts with one board', () => {
  let testDatabase: TestDatabase;
  let server: FastifyInstance;
  let passwordHash: string;
  let accountId: string;
  let ownerCookie: string;
  let projectId: string;
  let mainBoardId: string;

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
    ownerCookie = await signIn(OWNER_EMAIL);

    const created = await command('projects.create', { name: 'Drowned Reach', code: 'DRCH' });
    projectId = created.json<{ id: string }>().id;
    mainBoardId = (await readBoard()).boardId;
  });

  async function command(
    name: string,
    body: Record<string, unknown>,
    cookie = ownerCookie,
  ): Promise<Response> {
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

  async function readBoard(boardId?: string): Promise<BoardView> {
    const asked = boardId === undefined ? '' : `&boardId=${boardId}`;
    const response = await server.inject({
      method: 'GET',
      url: `/api/q/board.view?slug=drowned-reach${asked}`,
      cookies: { lpm_session: ownerCookie },
    });

    return response.json<{ data: BoardView }>().data;
  }

  async function readTasks(boardId?: string): Promise<TaskListView> {
    const asked = boardId === undefined ? '' : `&boardId=${boardId}`;
    const response = await server.inject({
      method: 'GET',
      url: `/api/q/board.taskList?slug=drowned-reach${asked}`,
      cookies: { lpm_session: ownerCookie },
    });

    return response.json<{ data: TaskListView }>().data;
  }

  async function readCard(cardId: string): Promise<CardDetailView> {
    const response = await server.inject({
      method: 'GET',
      url: `/api/q/board.cardDetail?cardId=${cardId}`,
      cookies: { lpm_session: ownerCookie },
    });

    return response.json<{ data: CardDetailView }>().data;
  }

  async function makeBoard(name: string, copyListsFrom: string | null = mainBoardId) {
    const response = await command('board.createBoard', { projectId, name, copyListsFrom });

    return response.json<{ id: string }>().id;
  }

  function listOn(board: BoardView, name: string): string {
    const found = board.lists.find((list) => list.name === name);

    if (found === undefined) {
      throw new Error(`No list called ${name}.`);
    }

    return found.id;
  }

  async function createCard(boardId: string, title: string, list = 'Backlog'): Promise<string> {
    const response = await command('board.createCard', {
      projectId,
      listId: listOn(await readBoard(boardId), list),
      title,
      type: 'task',
    });

    return response.json<{ id: string }>().id;
  }

  function titlesOn(board: BoardView): Record<string, string[]> {
    return Object.fromEntries(
      board.lists.map((list) => [list.name, list.cards.map((card) => card.title)]),
    );
  }

  describe('WHEN nothing has been done to it', () => {
    it('THEN the board names itself as the only one in the picker', async () => {
      const board = await readBoard();

      expect(board.boards).toEqual([{ id: mainBoardId, name: 'Board', openCards: 0 }]);
    });
  });

  describe('WHEN a board is made from the one on screen', () => {
    it('THEN it goes last, and the main board is still the one opened by default', async () => {
      const sprintId = await makeBoard('QOL sprint');

      const board = await readBoard();

      expect(board.boardId).toBe(mainBoardId);
      expect(board.boards.map((each) => each.id)).toEqual([mainBoardId, sprintId]);
    });

    it('THEN it has lists of its own with the same names, colours and limits', async () => {
      await command('board.updateList', {
        listId: listOn(await readBoard(), 'In progress'),
        color: '#cf9556',
        wipLimit: 3,
      });

      const sprintId = await makeBoard('QOL sprint');
      const main = await readBoard();
      const sprint = await readBoard(sprintId);

      expect(sprint.boardId).toBe(sprintId);
      expect(sprint.lists.map(({ name, color, wipLimit }) => ({ name, color, wipLimit }))).toEqual(
        main.lists.map(({ name, color, wipLimit }) => ({ name, color, wipLimit })),
      );
      expect(sprint.lists.map((list) => list.id)).not.toEqual(
        expect.arrayContaining(main.lists.map((list) => list.id)),
      );
    });

    it('THEN where each list sends a card next points at its own copy', async () => {
      const main = await readBoard();

      await command('board.updateList', {
        listId: listOn(main, 'Backlog'),
        nextListId: listOn(main, 'In progress'),
      });

      const sprintId = await makeBoard('QOL sprint');
      const sprint = await readBoard(sprintId);
      const copied = await testDatabase.database
        .selectFrom('list')
        .select('nextListId')
        .where('id', '=', listOn(sprint, 'Backlog'))
        .executeTakeFirstOrThrow();

      expect(copied.nextListId).toBe(listOn(sprint, 'In progress'));
    });
  });

  describe('WHEN a board is made with nothing to copy', () => {
    it('THEN it starts with the lists every new project gets', async () => {
      const sprintId = await makeBoard('Notification fixes', null);

      const sprint = await readBoard(sprintId);

      expect(sprint.lists.map((list) => list.name)).toEqual([
        'Backlog',
        'In progress',
        'Ready for review',
        'Done',
      ]);
    });
  });

  describe('WHEN a board is given a name another board already has', () => {
    it('THEN it is refused, ignoring case, and the name field is the one blamed', async () => {
      await makeBoard('QOL sprint');

      const response = await command('board.createBoard', { projectId, name: 'qol Sprint' });

      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({
        code: 'CONFLICT',
        fields: { name: 'Already taken.' },
      });
    });
  });

  describe('WHEN another project is the board whose lists are copied', () => {
    it('THEN that board is not found', async () => {
      const other = await command('projects.create', { name: 'Kiln', code: 'KILN' });
      const otherProjectId = other.json<{ id: string }>().id;
      const otherBoard = await testDatabase.database
        .selectFrom('board')
        .select('id')
        .where('projectId', '=', otherProjectId)
        .executeTakeFirstOrThrow();

      const response = await command('board.createBoard', {
        projectId,
        name: 'Borrowed',
        copyListsFrom: otherBoard.id,
      });

      expect(response.statusCode).toBe(404);
    });
  });

  describe('WHEN somebody who may not shape the board tries to make one', () => {
    it('THEN they are refused, naming the permission', async () => {
      const user = await testDatabase.database
        .insertInto('appUser')
        .values({
          email: 'mira@northwind.test',
          passwordHash,
          displayName: 'Mira Kaur',
          initials: 'MK',
          status: 'active',
        })
        .returning('id')
        .executeTakeFirstOrThrow();

      await testDatabase.database
        .insertInto('membership')
        .values({ accountId, userId: user.id, role: 'member' })
        .execute();

      const response = await command(
        'board.createBoard',
        { projectId, name: 'Mine' },
        await signIn('mira@northwind.test'),
      );

      expect(response.statusCode).toBe(403);
    });
  });

  describe('WHEN an agent works the boards with its key rather than a session', () => {
    let agentUserId: string;
    let agentKey: string;

    beforeEach(async () => {
      agentUserId = (await command('identity.createAgent', { displayName: 'Claude' })).json<{
        id: string;
      }>().id;

      agentKey = (
        await command('identity.issueAgentToken', { userId: agentUserId, name: 'the laptop' })
      ).json<{ secret: string }>().secret;

      // Where it may work. Being on the project is the where; a group is the what.
      await command('projects.addMember', { projectId, userId: agentUserId });
    });

    /** Lets the agent shape the board and move cards, the way an admin would. */
    async function letTheAgentShapeBoards(): Promise<void> {
      const groupId = (await command('permissions.createGroup', { name: 'Board keeper' })).json<{
        id: string;
      }>().id;

      await command('permissions.setRule', {
        groupId,
        subject: 'board.manageList',
        effect: 'allow',
      });
      await command('permissions.setRule', { groupId, subject: 'card.move', effect: 'allow' });
      await command('permissions.setUserGroup', { userId: agentUserId, groupId, held: true });
    }

    /** A command sent the way something without a browser sends one. */
    async function asAgent(name: string, body: Record<string, unknown>): Promise<Response> {
      return server.inject({
        method: 'POST',
        url: `/api/c/${name}`,
        headers: { authorization: `Bearer ${agentKey}` },
        payload: { commandId: nextCommandId(), ...body },
      });
    }

    async function agentReads(boardId: string): Promise<Response> {
      return server.inject({
        method: 'GET',
        url: `/api/q/board.view?slug=drowned-reach&boardId=${boardId}`,
        headers: { authorization: `Bearer ${agentKey}` },
      });
    }

    describe('AND nobody has let it shape the board', () => {
      it('THEN making a board is refused', async () => {
        const response = await asAgent('board.createBoard', { projectId, name: 'QOL sprint' });

        expect(response.statusCode).toBe(403);
      });
    });

    describe('AND it holds a group that lets it shape the board', () => {
      beforeEach(async () => {
        await letTheAgentShapeBoards();
      });

      it('THEN it makes a board with the same lists as the main one, and reads it back', async () => {
        const made = await asAgent('board.createBoard', {
          projectId,
          name: 'QOL sprint',
          copyListsFrom: mainBoardId,
        });

        expect(made.statusCode).toBe(200);

        const boardId = made.json<{ id: string }>().id;
        const read = await agentReads(boardId);

        expect(read.statusCode).toBe(200);
        const view = read.json<{ data: BoardView }>().data;

        expect(view.boardId).toBe(boardId);
        expect(view.lists.map((list) => list.name)).toEqual(
          (await readBoard()).lists.map((list) => list.name),
        );
        expect(view.boards.map((board) => board.name)).toEqual(['Board', 'QOL sprint']);
      });

      it('THEN it renames the board, makes it the main one, and moves a card onto it', async () => {
        const boardId = (
          await asAgent('board.createBoard', {
            projectId,
            name: 'Sprint',
            copyListsFrom: mainBoardId,
          })
        ).json<{ id: string }>().id;
        const cardId = await createCard(mainBoardId, 'Ward the reliquary');

        expect(
          (await asAgent('board.updateBoard', { boardId, name: 'QOL sprint' })).statusCode,
        ).toBe(200);
        expect(
          (await asAgent('board.moveBoard', { boardId, beforeBoardId: mainBoardId })).statusCode,
        ).toBe(200);
        expect(
          (await asAgent('board.moveCardToBoard', { cardId, toBoardId: boardId })).statusCode,
        ).toBe(200);

        const view = (await agentReads(boardId)).json<{ data: BoardView }>().data;

        expect(view.boards.map((board) => board.name)).toEqual(['QOL sprint', 'Board']);
        expect(titlesOn(view).Backlog).toEqual(['Ward the reliquary']);
      });

      it('THEN it removes the board and its cards go where it says', async () => {
        const boardId = (
          await asAgent('board.createBoard', {
            projectId,
            name: 'Sprint',
            copyListsFrom: mainBoardId,
          })
        ).json<{ id: string }>().id;
        const cardId = await createCard(boardId, 'Ward the reliquary');

        const removed = await asAgent('board.archiveBoard', {
          boardId,
          moveCardsToBoardId: mainBoardId,
        });

        expect(removed.statusCode).toBe(200);
        expect((await readCard(cardId)).boardId).toBe(mainBoardId);
        expect((await readBoard()).boards).toHaveLength(1);
      });
    });
  });

  describe('WHEN cards are written onto two boards', () => {
    it('THEN each board shows its own, and the picker counts the open ones', async () => {
      const sprintId = await makeBoard('QOL sprint');

      await createCard(mainBoardId, 'Fix the harbour');
      await createCard(sprintId, 'Tidy the menu');
      await createCard(sprintId, 'Shorter tooltips');

      const main = await readBoard();
      const sprint = await readBoard(sprintId);

      expect(titlesOn(main).Backlog).toEqual(['Fix the harbour']);
      expect(titlesOn(sprint).Backlog).toEqual(['Tidy the menu', 'Shorter tooltips']);
      expect(main.boards.map((each) => each.openCards)).toEqual([1, 2]);
    });

    it('THEN the task list shows the board asked for, and names every board', async () => {
      const sprintId = await makeBoard('QOL sprint');

      await createCard(mainBoardId, 'Fix the harbour');
      await createCard(sprintId, 'Tidy the menu');

      const tasks = await readTasks(sprintId);

      expect(tasks.boardId).toBe(sprintId);
      expect(tasks.rows.map((row) => row.title)).toEqual(['Tidy the menu']);
      expect(tasks.lists).toHaveLength(4);
      expect(tasks.boards.map((each) => each.name)).toEqual(['Board', 'QOL sprint']);
    });

    it('THEN a card dragged to its board last list is closed by that board', async () => {
      const sprintId = await makeBoard('QOL sprint');
      const cardId = await createCard(sprintId, 'Tidy the menu');

      await command('board.moveCard', {
        cardId,
        toListId: listOn(await readBoard(sprintId), 'Done'),
      });

      expect((await readCard(cardId)).closedAt).not.toBeNull();
    });

    it('THEN a card cannot be dragged straight onto another board list', async () => {
      const sprintId = await makeBoard('QOL sprint');
      const cardId = await createCard(mainBoardId, 'Fix the harbour');

      const response = await command('board.moveCard', {
        cardId,
        toListId: listOn(await readBoard(sprintId), 'In progress'),
      });

      expect(response.statusCode).toBe(404);
    });
  });

  describe('WHEN a board that does not exist is asked for', () => {
    it('THEN the main board answers, and says it is the main board', async () => {
      const board = await readBoard('00000000-0000-4000-8000-00000000dead');

      expect(board.boardId).toBe(mainBoardId);
    });
  });

  describe('WHEN a board is renamed', () => {
    it('THEN the picker says the new name', async () => {
      const sprintId = await makeBoard('QOL sprint');

      await command('board.updateBoard', { boardId: sprintId, name: 'Main Bar' });

      expect((await readBoard()).boards.map((each) => each.name)).toEqual(['Board', 'Main Bar']);
    });

    it('THEN a name another board has is refused', async () => {
      const sprintId = await makeBoard('QOL sprint');

      const response = await command('board.updateBoard', { boardId: sprintId, name: 'BOARD' });

      expect(response.statusCode).toBe(409);
    });
  });

  describe('WHEN a board is made the main board', () => {
    it('THEN it goes first, and the board opened by default is that one', async () => {
      const sprintId = await makeBoard('QOL sprint');

      await command('board.moveBoard', { boardId: sprintId, beforeBoardId: mainBoardId });

      const board = await readBoard();

      expect(board.boardId).toBe(sprintId);
      expect(board.boards.map((each) => each.id)).toEqual([sprintId, mainBoardId]);
    });
  });

  describe('WHEN a card is sent to another board', () => {
    it('THEN an open card lands on the list there with the same name', async () => {
      const sprintId = await makeBoard('QOL sprint');
      const cardId = await createCard(mainBoardId, 'Fix the harbour', 'In progress');

      const response = await command('board.moveCardToBoard', { cardId, toBoardId: sprintId });

      expect(response.statusCode).toBe(200);
      expect(titlesOn(await readBoard(sprintId))['In progress']).toEqual(['Fix the harbour']);
      expect(titlesOn(await readBoard())['In progress']).toEqual([]);
    });

    it('THEN an open card whose list the other board lacks lands on its first list', async () => {
      // Renamed rather than added, because a list added goes last — and the last
      // list is the finishing one, which would make this a closed card.
      await command('board.updateList', {
        listId: listOn(await readBoard(), 'Ready for review'),
        name: 'In outsourcing',
      });
      const sprintId = await makeBoard('QOL sprint', null);
      const cardId = await createCard(mainBoardId, 'Fix the harbour', 'In outsourcing');

      await command('board.moveCardToBoard', { cardId, toBoardId: sprintId });

      expect(titlesOn(await readBoard(sprintId)).Backlog).toEqual(['Fix the harbour']);
    });

    it('THEN a finished card stays finished, on the list the other board ends on', async () => {
      const main = await readBoard();
      const cardId = await createCard(mainBoardId, 'Fix the harbour');

      await command('board.moveCard', { cardId, toListId: listOn(main, 'Done') });
      const closedAt = (await readCard(cardId)).closedAt;

      const sprintId = await makeBoard('QOL sprint', null);
      await command('board.updateList', {
        listId: listOn(await readBoard(sprintId), 'Done'),
        name: 'Shipped',
      });
      await command('board.moveCardToBoard', { cardId, toBoardId: sprintId });

      const card = await readCard(cardId);

      expect(card.listName).toBe('Shipped');
      // The same stamp: it did not finish a second time by being refiled.
      expect(card.closedAt).toBe(closedAt);
    });

    it('THEN the card panel names its new board, and offers that board lists', async () => {
      const sprintId = await makeBoard('QOL sprint');
      const cardId = await createCard(mainBoardId, 'Fix the harbour');

      await command('board.moveCardToBoard', { cardId, toBoardId: sprintId });

      const card = await readCard(cardId);
      const sprint = await readBoard(sprintId);

      expect(card.boardId).toBe(sprintId);
      expect(card.boards.map((each) => each.name)).toEqual(['Board', 'QOL sprint']);
      expect(card.lists.map((list) => list.id)).toEqual(sprint.lists.map((list) => list.id));
    });

    it('THEN a full list on the other board refuses it', async () => {
      const sprintId = await makeBoard('QOL sprint');
      const sprint = await readBoard(sprintId);

      await command('board.updateList', { listId: listOn(sprint, 'In progress'), wipLimit: 1 });
      await createCard(sprintId, 'Already busy', 'In progress');
      const cardId = await createCard(mainBoardId, 'Fix the harbour', 'In progress');

      const response = await command('board.moveCardToBoard', { cardId, toBoardId: sprintId });

      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ code: 'WIP_LIMIT_REACHED' });
    });

    it('THEN sending it to the board it is already on changes nothing', async () => {
      const cardId = await createCard(mainBoardId, 'Fix the harbour');

      const response = await command('board.moveCardToBoard', { cardId, toBoardId: mainBoardId });

      expect(response.statusCode).toBe(200);
      expect(titlesOn(await readBoard()).Backlog).toEqual(['Fix the harbour']);
    });

    it('THEN a board that is not one of the project is not found', async () => {
      const cardId = await createCard(mainBoardId, 'Fix the harbour');

      const response = await command('board.moveCardToBoard', {
        cardId,
        toBoardId: '00000000-0000-4000-8000-00000000dead',
      });

      expect(response.statusCode).toBe(404);
    });
  });

  describe('WHEN a board with cards on it is removed', () => {
    it('THEN it is refused until somebody says where the cards go', async () => {
      const sprintId = await makeBoard('QOL sprint');
      await createCard(sprintId, 'Tidy the menu');

      const response = await command('board.archiveBoard', { boardId: sprintId });

      expect(response.statusCode).toBe(422);
      expect(response.json()).toMatchObject({
        fields: { moveCardsToBoardId: 'Choose a board for the cards.' },
      });
    });

    it('THEN its cards land on the board named, open ones by list and finished ones finished', async () => {
      const sprintId = await makeBoard('QOL sprint');
      const sprint = await readBoard(sprintId);
      await createCard(sprintId, 'Tidy the menu', 'In progress');
      const finished = await createCard(sprintId, 'Shorter tooltips');
      await command('board.moveCard', { cardId: finished, toListId: listOn(sprint, 'Done') });

      await command('board.archiveBoard', { boardId: sprintId, moveCardsToBoardId: mainBoardId });

      const main = await readBoard();

      expect(titlesOn(main)['In progress']).toEqual(['Tidy the menu']);
      expect(titlesOn(main).Done).toEqual(['Shorter tooltips']);
      expect((await readCard(finished)).closedAt).not.toBeNull();
      expect(main.boards.map((each) => each.id)).toEqual([mainBoardId]);
    });

    it('THEN its name is free for a board made afterwards', async () => {
      const sprintId = await makeBoard('QOL sprint');

      await command('board.archiveBoard', { boardId: sprintId });
      const response = await command('board.createBoard', { projectId, name: 'QOL sprint' });

      expect(response.statusCode).toBe(200);
    });

    it('THEN asking for it by id opens the main board instead', async () => {
      const sprintId = await makeBoard('QOL sprint');

      await command('board.archiveBoard', { boardId: sprintId });

      expect((await readBoard(sprintId)).boardId).toBe(mainBoardId);
    });

    it('THEN its cards cannot be sent to the board being removed', async () => {
      const sprintId = await makeBoard('QOL sprint');
      await createCard(sprintId, 'Tidy the menu');

      const response = await command('board.archiveBoard', {
        boardId: sprintId,
        moveCardsToBoardId: sprintId,
      });

      expect(response.statusCode).toBe(422);
    });
  });

  describe('WHEN a card deleted from a board is put back after that board was removed', () => {
    it('THEN it comes back on the main board, on the list with its old list name', async () => {
      const sprintId = await makeBoard('QOL sprint');
      const cardId = await createCard(sprintId, 'Tidy the menu', 'In progress');

      await command('board.deleteCard', { cardId });
      await command('board.archiveBoard', { boardId: sprintId });

      const binned = await testDatabase.database
        .selectFrom('deletedThing')
        .select('id')
        .executeTakeFirstOrThrow();
      const response = await command('recovery.restore', { deletedThingId: binned.id });

      expect(response.statusCode).toBe(200);
      expect(titlesOn(await readBoard())['In progress']).toEqual(['Tidy the menu']);
    });
  });

  describe('WHEN the only board is removed', () => {
    it('THEN it is refused, because a project keeps one', async () => {
      const response = await command('board.archiveBoard', { boardId: mainBoardId });

      expect(response.statusCode).toBe(422);
      expect(response.json()).toMatchObject({ code: 'INVARIANT_VIOLATED' });
    });
  });

  describe('WHEN a removed board is changed', () => {
    it('THEN it is not found, because nobody can see it to have meant to', async () => {
      const sprintId = await makeBoard('QOL sprint');

      await command('board.archiveBoard', { boardId: sprintId });
      const response = await command('board.updateBoard', { boardId: sprintId, name: 'Back' });

      expect(response.statusCode).toBe(404);
    });
  });
});
