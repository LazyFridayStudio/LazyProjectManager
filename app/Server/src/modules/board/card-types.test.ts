import { createTestDatabase, seedInstall, type TestDatabase } from '@lpm/database/testing';
import type { BoardView, CardDetailView, CardTypesView, ProjectCardType } from '@lpm/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createStubObjectStore } from '../../storage/index.js';
import { createStubRedis } from '../../testing/index.js';
import { createServer } from '../../server/create-server.js';
import { readEnvironment } from '../../server/environment.js';
import { hashPassword } from '../identity/password-hasher.js';

const PASSWORD = 'correct-horse-battery';
const OWNER_EMAIL = 'jake@northwind.test';
const MIRA_EMAIL = 'mira@northwind.test';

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
  return `018f6666-0000-7000-8000-${String(commandCounter).padStart(12, '0')}`;
}

function readSessionCookie(cookies: readonly { name: string; value: string }[]): string {
  const cookie = cookies.find((candidate) => candidate.name === 'lpm_session');

  if (cookie === undefined) {
    throw new Error('Expected a session cookie to have been set.');
  }

  return cookie.value;
}

type Response = Awaited<ReturnType<FastifyInstance['inject']>>;

describe('GIVEN a project that starts with the four card types', () => {
  let testDatabase: TestDatabase;
  let server: FastifyInstance;
  let passwordHash: string;
  let accountId: string;
  let ownerCookie: string;
  let projectId: string;
  let backlogId: string;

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
    backlogId = (await readBoard()).lists[0]?.id ?? '';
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

  async function readBoard(): Promise<BoardView> {
    const response = await server.inject({
      method: 'GET',
      url: '/api/q/board.view?slug=drowned-reach',
      cookies: { lpm_session: ownerCookie },
    });

    return response.json<{ data: BoardView }>().data;
  }

  async function readTypes(cookie = ownerCookie): Promise<CardTypesView> {
    const response = await server.inject({
      method: 'GET',
      url: '/api/q/board.cardTypes?slug=drowned-reach',
      cookies: { lpm_session: cookie },
    });

    return response.json<{ data: CardTypesView }>().data;
  }

  async function readCard(cardId: string): Promise<CardDetailView> {
    const response = await server.inject({
      method: 'GET',
      url: `/api/q/board.cardDetail?cardId=${cardId}`,
      cookies: { lpm_session: ownerCookie },
    });

    return response.json<{ data: CardDetailView }>().data;
  }

  async function typeNamed(name: string): Promise<ProjectCardType> {
    const found = (await readTypes()).cardTypes.find((type) => type.name === name);

    if (found === undefined) {
      throw new Error(`The project has no type called ${name}.`);
    }

    return found;
  }

  async function makeType(fields: Record<string, unknown>): Promise<string> {
    const response = await command('board.createCardType', {
      projectId,
      color: '#adadad',
      ...fields,
    });

    expect(response.statusCode).toBe(200);

    return response.json<{ id: string }>().id;
  }

  /** Makes a card, as the given type or the default, and says its id and key. */
  async function makeCard(
    title: string,
    cardTypeId?: string,
  ): Promise<{ id: string; cardKey: string }> {
    const response = await command('board.createCard', {
      projectId,
      listId: backlogId,
      title,
      cardTypeId,
    });

    expect(response.statusCode).toBe(200);

    const id = response.json<{ id: string }>().id;

    return { id, cardKey: (await readCard(id)).cardKey };
  }

  describe('WHEN its types are listed', () => {
    it('THEN they are the four every project had, Task the default and Bug the bug label', async () => {
      const { cardTypes } = await readTypes();

      expect(
        cardTypes.map(({ name, prefix, githubLabel, isDefault, retired, cardCount }) => ({
          name,
          prefix,
          githubLabel,
          isDefault,
          retired,
          cardCount,
        })),
      ).toEqual([
        {
          name: 'Art',
          prefix: 'ART',
          githubLabel: null,
          isDefault: false,
          retired: false,
          cardCount: 0,
        },
        {
          name: 'Task',
          prefix: 'TASK',
          githubLabel: null,
          isDefault: true,
          retired: false,
          cardCount: 0,
        },
        {
          name: 'Bug',
          prefix: 'BUG',
          githubLabel: 'bug',
          isDefault: false,
          retired: false,
          cardCount: 0,
        },
        {
          name: 'Build',
          prefix: 'BUILD',
          githubLabel: null,
          isDefault: false,
          retired: false,
          cardCount: 0,
        },
      ]);
    });

    it('THEN a card made without saying a type is a Task, keyed as one', async () => {
      const card = await makeCard('Write the brief');

      expect(card.cardKey).toBe('DRCH-TASK-1');
      expect((await readCard(card.id)).type.name).toBe('Task');
    });
  });

  describe('WHEN a type is made', () => {
    it('THEN it goes last, and a card made as it takes a key with its prefix from 1', async () => {
      const story = await makeType({ name: 'Story', prefix: 'story' });

      expect((await readTypes()).cardTypes.at(-1)).toMatchObject({
        id: story,
        name: 'Story',
        // Upper case whatever was typed, because a key is.
        prefix: 'STORY',
        isDefault: false,
        retired: false,
      });
      expect((await makeCard('Cook a meal', story)).cardKey).toBe('DRCH-STORY-1');
      expect((await makeCard('Wash up', story)).cardKey).toBe('DRCH-STORY-2');
    });

    it('THEN a name another type has, in any case, is refused on the name', async () => {
      const response = await command('board.createCardType', {
        projectId,
        name: 'bug',
        prefix: 'DEFECT',
        color: '#adadad',
      });

      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({
        code: 'CONFLICT',
        fields: { name: 'Already taken.' },
      });
    });

    it('THEN a prefix another type gives its keys is refused on the prefix', async () => {
      const response = await command('board.createCardType', {
        projectId,
        name: 'Defect',
        prefix: 'BUG',
        color: '#adadad',
      });

      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ fields: { prefix: 'Already taken.' } });
    });

    it('THEN a label another type answers to is refused on the label', async () => {
      const response = await command('board.createCardType', {
        projectId,
        name: 'Defect',
        prefix: 'DEF',
        color: '#adadad',
        githubLabel: 'BUG',
      });

      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ fields: { githubLabel: 'Already taken.' } });
    });
  });

  describe('WHEN a type is renamed, recoloured and given another prefix', () => {
    it('THEN cards already keyed keep their keys, and only new ones take the prefix', async () => {
      const art = await typeNamed('Art');
      const before = await makeCard('Glaze the kiln door', art.id);

      const response = await command('board.updateCardType', {
        cardTypeId: art.id,
        name: 'Graphics',
        prefix: 'GFX',
        color: '#c18bea',
      });
      const after = await makeCard('Paint the harbour', art.id);

      expect(response.statusCode).toBe(200);
      expect((await readCard(before.id)).cardKey).toBe('DRCH-ART-1');
      expect(after.cardKey).toBe('DRCH-GFX-1');
    });

    it('THEN the board draws the card with the new name and colour', async () => {
      const art = await typeNamed('Art');
      await makeCard('Glaze the kiln door', art.id);

      await command('board.updateCardType', {
        cardTypeId: art.id,
        name: 'Graphics',
        color: '#c18bea',
      });

      const chip = (await readBoard()).lists[0]?.cards[0];

      expect(chip?.type).toEqual({ id: art.id, name: 'Graphics', color: '#c18bea' });
    });

    it('THEN going back to an old prefix carries on from where its count was', async () => {
      const art = await typeNamed('Art');
      await makeCard('First', art.id);
      await command('board.updateCardType', { cardTypeId: art.id, prefix: 'GFX' });
      await command('board.updateCardType', { cardTypeId: art.id, prefix: 'ART' });

      expect((await makeCard('Second', art.id)).cardKey).toBe('DRCH-ART-2');
    });
  });

  describe('WHEN a type is moved', () => {
    it('THEN every picker offers it in its new place', async () => {
      const [art, , , build] = (await readTypes()).cardTypes;

      await command('board.moveCardType', {
        cardTypeId: build?.id,
        beforeCardTypeId: art?.id,
      });

      expect((await readTypes()).cardTypes.map((type) => type.name)).toEqual([
        'Build',
        'Art',
        'Task',
        'Bug',
      ]);
    });
  });

  describe('WHEN a type is retired', () => {
    let build: ProjectCardType;
    let nightly: { id: string; cardKey: string };

    beforeEach(async () => {
      build = await typeNamed('Build');
      nightly = await makeCard('Nightly with the new shaders', build.id);

      await command('board.retireCardType', { cardTypeId: build.id, retired: true });
    });

    it('THEN it is still listed, marked retired, and its cards are still it', async () => {
      expect(await typeNamed('Build')).toMatchObject({ retired: true, cardCount: 1 });
      expect((await readCard(nightly.id)).type.name).toBe('Build');
    });

    it('THEN no new card can be made as it', async () => {
      const response = await command('board.createCard', {
        projectId,
        listId: backlogId,
        title: 'Another nightly',
        cardTypeId: build.id,
      });

      expect(response.statusCode).toBe(422);
      expect(response.json()).toMatchObject({ fields: { cardTypeId: 'That type is retired.' } });
    });

    it('THEN no card can become it, though one that is it can still be saved as it', async () => {
      const task = await makeCard('Write the brief');

      const becoming = await command('board.updateCard', {
        cardId: task.id,
        cardTypeId: build.id,
      });
      const keeping = await command('board.updateCard', {
        cardId: nightly.id,
        cardTypeId: build.id,
        title: 'Nightly, renamed',
      });

      expect(becoming.statusCode).toBe(422);
      expect(keeping.statusCode).toBe(200);
    });

    it('THEN putting it back in use lets it be chosen again', async () => {
      await command('board.retireCardType', { cardTypeId: build.id, retired: false });

      expect((await makeCard('Another nightly', build.id)).cardKey).toBe('DRCH-BUILD-2');
    });

    it('THEN the default cannot be retired, because something has to be it', async () => {
      const task = await typeNamed('Task');

      const response = await command('board.retireCardType', {
        cardTypeId: task.id,
        retired: true,
      });

      expect(response.statusCode).toBe(422);
      expect((await typeNamed('Task')).retired).toBe(false);
    });
  });

  describe('WHEN another type is made the default', () => {
    it('THEN a card made without a type is that one, and the old default is not', async () => {
      const art = await typeNamed('Art');

      await command('board.makeCardTypeDefault', { cardTypeId: art.id });

      expect((await makeCard('Untyped')).cardKey).toBe('DRCH-ART-1');
      expect(
        (await readTypes()).cardTypes.filter((type) => type.isDefault).map((type) => type.name),
      ).toEqual(['Art']);
    });

    it('THEN a retired type cannot be it', async () => {
      const build = await typeNamed('Build');
      await command('board.retireCardType', { cardTypeId: build.id, retired: true });

      const response = await command('board.makeCardTypeDefault', { cardTypeId: build.id });

      expect(response.statusCode).toBe(422);
    });
  });

  describe('WHEN a type is deleted', () => {
    it('THEN one no card is goes outright', async () => {
      const spike = await makeType({ name: 'Spike', prefix: 'SPIKE' });

      const response = await command('board.deleteCardType', { cardTypeId: spike });

      expect(response.statusCode).toBe(200);
      expect((await readTypes()).cardTypes.map((type) => type.name)).not.toContain('Spike');
    });

    it('THEN one cards are is refused until it says what they become', async () => {
      const bug = await typeNamed('Bug');
      await makeCard('Vents clip the roof', bug.id);

      const response = await command('board.deleteCardType', { cardTypeId: bug.id });

      expect(response.statusCode).toBe(422);
      expect(response.json()).toMatchObject({
        fields: { moveCardsToCardTypeId: 'Choose a type for the cards.' },
      });
      expect(await typeNamed('Bug')).toMatchObject({ cardCount: 1 });
    });

    it('THEN its cards become the type named, keep their keys, and it goes', async () => {
      const bug = await typeNamed('Bug');
      const task = await typeNamed('Task');
      const vents = await makeCard('Vents clip the roof', bug.id);

      const response = await command('board.deleteCardType', {
        cardTypeId: bug.id,
        moveCardsToCardTypeId: task.id,
      });
      const card = await readCard(vents.id);

      expect(response.statusCode).toBe(200);
      expect(card).toMatchObject({ cardKey: 'DRCH-BUG-1', type: { name: 'Task' } });
      expect((await readTypes()).cardTypes.map((type) => type.name)).toEqual([
        'Art',
        'Task',
        'Build',
      ]);
    });

    it('THEN a card in the bin that was it comes back as the type the rest became', async () => {
      const bug = await typeNamed('Bug');
      const task = await typeNamed('Task');
      const binned = await makeCard('Smoke renders through walls', bug.id);
      await makeCard('Vents clip the roof', bug.id);
      await command('board.deleteCard', { cardId: binned.id });

      await command('board.deleteCardType', {
        cardTypeId: bug.id,
        moveCardsToCardTypeId: task.id,
      });

      const thing = await testDatabase.database
        .selectFrom('deletedThing')
        .select('id')
        .where('subjectId', '=', binned.id)
        .executeTakeFirstOrThrow();
      const restored = await command('recovery.restore', { deletedThingId: thing.id });

      expect(restored.statusCode).toBe(200);
      expect(await readCard(binned.id)).toMatchObject({
        cardKey: 'DRCH-BUG-1',
        type: { id: task.id, name: 'Task' },
      });
    });

    it('THEN the default cannot be deleted', async () => {
      const task = await typeNamed('Task');

      const response = await command('board.deleteCardType', { cardTypeId: task.id });

      expect(response.statusCode).toBe(422);
    });
  });

  describe('WHEN somebody who may edit cards but not shape the project tries', () => {
    let miraId: string;
    let miraCookie: string;

    beforeEach(async () => {
      const mira = await testDatabase.database
        .insertInto('appUser')
        .values({
          email: MIRA_EMAIL,
          passwordHash,
          displayName: 'Mira Kaur',
          initials: 'MK',
          status: 'active',
        })
        .returning('id')
        .executeTakeFirstOrThrow();

      miraId = mira.id;

      await testDatabase.database
        .insertInto('membership')
        .values({ accountId, userId: miraId, role: 'member' })
        .execute();
      await testDatabase.database
        .insertInto('projectMember')
        .values({ projectId, userId: miraId, role: 'member' })
        .execute();

      miraCookie = await signIn(MIRA_EMAIL);
    });

    it('THEN she is refused, though she can read them and set a card to one', async () => {
      const art = await typeNamed('Art');
      const card = await makeCard('Write the brief');

      const making = await command(
        'board.createCardType',
        { projectId, name: 'Story', prefix: 'STORY', color: '#adadad' },
        miraCookie,
      );
      const renaming = await command(
        'board.updateCardType',
        { cardTypeId: art.id, name: 'Graphics' },
        miraCookie,
      );
      const setting = await command(
        'board.updateCard',
        { cardId: card.id, cardTypeId: art.id },
        miraCookie,
      );

      expect(making.statusCode).toBe(403);
      expect(renaming.statusCode).toBe(403);
      expect(setting.statusCode).toBe(200);
      expect((await readTypes(miraCookie)).cardTypes).toHaveLength(4);
    });

    it('THEN a group her team holds that allows it lets her', async () => {
      const team = await command('teams.create', { name: 'Production' });
      const teamId = team.json<{ id: string }>().id;
      const group = await command('permissions.createGroup', { name: 'Shapes projects' });
      const groupId = group.json<{ id: string }>().id;

      await command('teams.addMember', { teamId, userId: miraId });
      await command('permissions.setRule', {
        groupId,
        subject: 'project.manageCardTypes',
        effect: 'allow',
      });
      await command('permissions.setTeamGroup', { teamId, groupId, held: true });

      const response = await command(
        'board.createCardType',
        { projectId, name: 'Story', prefix: 'STORY', color: '#adadad' },
        await signIn(MIRA_EMAIL),
      );

      expect(response.statusCode).toBe(200);
    });
  });

  describe('WHEN a type from another project is named', () => {
    it('THEN a card cannot be set to it, as though it did not exist', async () => {
      const other = await command('projects.create', { name: 'Kiln', code: 'KILN' });
      const otherType = await testDatabase.database
        .selectFrom('cardType')
        .select('id')
        .where('projectId', '=', other.json<{ id: string }>().id)
        .executeTakeFirstOrThrow();
      const card = await makeCard('Write the brief');

      const response = await command('board.updateCard', {
        cardId: card.id,
        cardTypeId: otherType.id,
      });

      expect(response.statusCode).toBe(404);
    });
  });

  describe('WHEN a caller names a type by word, the way cards were typed before', () => {
    async function makeCardTyped(title: string, fields: Record<string, unknown>) {
      return command('board.createCard', { projectId, listId: backlogId, title, ...fields });
    }

    it('THEN `bug` makes a bug, and its key takes the Bug prefix', async () => {
      const response = await makeCardTyped('Smoke renders through walls', { type: 'bug' });

      expect(response.statusCode).toBe(200);

      const card = await readCard(response.json<{ id: string }>().id);

      expect(card.type.name).toBe('Bug');
      expect(card.cardKey).toMatch(/-BUG-\d+$/);
    });

    it('THEN a word finds a type by its name when no prefix matches', async () => {
      await makeType({ name: 'Story', prefix: 'STRY' });

      const response = await makeCardTyped('The ferry crossing', { type: 'Story' });

      expect((await readCard(response.json<{ id: string }>().id)).type.name).toBe('Story');
    });

    it('THEN an id sent beside a word is the one that counts', async () => {
      const art = await typeNamed('Art');
      const response = await makeCardTyped('Glaze the kiln door', {
        cardTypeId: art.id,
        type: 'bug',
      });

      expect((await readCard(response.json<{ id: string }>().id)).type.name).toBe('Art');
    });

    it('THEN an edit by word changes the type and leaves the key alone', async () => {
      const card = await makeCard('Write the firing schedule');

      const response = await command('board.updateCard', { cardId: card.id, type: 'art' });

      expect(response.statusCode).toBe(200);

      const after = await readCard(card.id);

      expect(after.type.name).toBe('Art');
      expect(after.cardKey).toBe(card.cardKey);
    });

    it('THEN a word that names no type is refused, and no card is made', async () => {
      const before = (await readBoard()).lists.flatMap((list) => list.cards).length;

      const response = await makeCardTyped('An epic', { type: 'epic' });

      expect(response.statusCode).toBe(404);
      expect((await readBoard()).lists.flatMap((list) => list.cards)).toHaveLength(before);
    });
  });
});
