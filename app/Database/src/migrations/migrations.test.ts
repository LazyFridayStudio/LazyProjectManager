import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getMigrationNames, migrationProvider } from './index.js';
import { rollbackLastMigration, runMigrations } from './run-migrations.js';

const TEST_DATABASE_NAME = 'lpm_migration_test';

const BASE_URL = process.env.DATABASE_URL ?? 'postgres://lpm:lpm@localhost:5432/lpm';

/**
 * A whole database rather than a schema.
 *
 * `runMigrations` opens its own connection and lets Kysely put its bookkeeping
 * table wherever the search path points. Testing against a schema meant the
 * migrator found the `kysely_migration` table in `public`, decided everything
 * was already applied, and did nothing — so the test proved nothing. A separate
 * database exercises the function exactly as production calls it.
 */
function urlForDatabase(databaseName: string): string {
  const url = new URL(BASE_URL);
  url.pathname = `/${databaseName}`;
  return url.toString();
}

async function withMaintenanceConnection(
  run: (database: Kysely<unknown>) => Promise<void>,
): Promise<void> {
  const maintenance = new Kysely<unknown>({
    dialect: new PostgresDialect({
      pool: new pg.Pool({ connectionString: urlForDatabase('postgres'), max: 1 }),
    }),
  });

  try {
    await run(maintenance);
  } finally {
    await maintenance.destroy();
  }
}

async function tableNames(): Promise<string[]> {
  const database = new Kysely<unknown>({
    dialect: new PostgresDialect({
      pool: new pg.Pool({ connectionString: urlForDatabase(TEST_DATABASE_NAME), max: 1 }),
    }),
  });

  try {
    const result = await sql<{ table_name: string }>`
      select table_name from information_schema.tables where table_schema = 'public'
    `.execute(database);
    return result.rows.map((row) => row.table_name);
  } finally {
    await database.destroy();
  }
}

async function columnNames(tableName: string): Promise<string[]> {
  const database = new Kysely<unknown>({
    dialect: new PostgresDialect({
      pool: new pg.Pool({ connectionString: urlForDatabase(TEST_DATABASE_NAME), max: 1 }),
    }),
  });

  try {
    const result = await sql<{ column_name: string }>`
      select column_name from information_schema.columns
      where table_schema = 'public' and table_name = ${tableName}
    `.execute(database);
    return result.rows.map((row) => row.column_name);
  } finally {
    await database.destroy();
  }
}

/** What a check constraint actually checks, as Postgres holds it. */
async function checkConstraint(constraintName: string): Promise<string> {
  const database = new Kysely<unknown>({
    dialect: new PostgresDialect({
      pool: new pg.Pool({ connectionString: urlForDatabase(TEST_DATABASE_NAME), max: 1 }),
    }),
  });

  try {
    const result = await sql<{ definition: string }>`
      select pg_get_constraintdef(oid) as definition
      from pg_constraint where conname = ${constraintName}
    `.execute(database);
    return result.rows[0]?.definition ?? '';
  } finally {
    await database.destroy();
  }
}

/** How an index is defined, as Postgres holds it. */
async function indexDefinition(indexName: string): Promise<string> {
  const database = new Kysely<unknown>({
    dialect: new PostgresDialect({
      pool: new pg.Pool({ connectionString: urlForDatabase(TEST_DATABASE_NAME), max: 1 }),
    }),
  });

  try {
    const result = await sql<{ definition: string }>`
      select indexdef as definition from pg_indexes where indexname = ${indexName}
    `.execute(database);
    return result.rows[0]?.definition ?? '';
  } finally {
    await database.destroy();
  }
}

const ACCOUNT = '00000000-0000-4000-8000-00000000ac01';
const PROJECT = '00000000-0000-4000-8000-00000000d001';
const CATEGORY = '00000000-0000-4000-8000-00000000ca01';

/** A connection to the migrated database, closed however the work goes. */
async function withTestDatabase(run: (database: Kysely<unknown>) => Promise<void>): Promise<void> {
  const database = new Kysely<unknown>({
    dialect: new PostgresDialect({
      pool: new pg.Pool({ connectionString: urlForDatabase(TEST_DATABASE_NAME), max: 1 }),
    }),
  });

  try {
    await run(database);
  } finally {
    await database.destroy();
  }
}

describe('GIVEN the migration set', () => {
  beforeAll(async () => {
    await withMaintenanceConnection(async (maintenance) => {
      await sql.raw(`drop database if exists ${TEST_DATABASE_NAME}`).execute(maintenance);
      await sql.raw(`create database ${TEST_DATABASE_NAME}`).execute(maintenance);
    });
  });

  afterAll(async () => {
    await withMaintenanceConnection(async (maintenance) => {
      await sql.raw(`drop database if exists ${TEST_DATABASE_NAME}`).execute(maintenance);
    });
  });

  describe('WHEN the registry is read', () => {
    it('THEN it lists the migrations in order', async () => {
      const names = getMigrationNames();
      const provided = Object.keys(await migrationProvider.getMigrations());

      expect(names).toEqual([
        '0001-initial-schema',
        '0002-projects',
        '0003-board',
        '0004-wip-advisory',
        '0005-card-activity',
        '0006-files',
        '0007-thumbnails',
        '0008-scm',
        '0009-scm-links',
        '0010-assets',
        '0011-card-asset-links',
        '0012-asset-key-art',
        '0013-asset-references',
        '0014-asset-files',
        '0015-asset-tags',
        '0016-asset-keys',
        '0017-scm-app-access',
        '0018-member-capacity',
        '0019-design-doc',
        '0020-milestones',
        '0021-one-design-document',
        '0022-many-design-documents',
        '0023-who-wrote-it-last',
        '0024-releases',
        '0025-synced-releases',
        '0026-build-runs',
        '0027-no-lfs-links',
        '0028-issue-cards',
        '0029-teams',
        '0030-team-access',
        '0031-no-build-runs',
        '0032-legend-cards',
        '0033-permission-groups',
        '0034-rules-name-one-action',
        '0035-no-team-grants',
        '0036-a-week-to-change-your-mind',
        '0037-the-install-owner',
        '0038-a-deleted-card-stays-deleted',
        '0039-no-portfolios',
        '0040-people-hold-groups',
        '0041-permissions-in-an-order',
        '0042-everybody-has-a-whole-day',
        '0043-a-project-has-a-logo',
        '0044-a-team-can-be-on-a-project',
        '0045-a-person-has-a-picture',
        '0046-somebody-was-named',
        '0047-work-that-was-done',
        '0048-a-theme-of-your-own',
        '0049-an-agent-is-somebody',
        '0050-an-asset-was-asked-for',
        '0051-an-asset-is-made-in-stages',
        '0052-a-download-says-where-it-is',
        '0053-the-last-list-means-closed',
        '0054-sections-a-project-does-not-use',
        '0055-a-delivery-makes-the-sync-due',
        '0056-sync-only-the-open-issues',
        '0057-a-theme-you-write-yourself',
        '0058-how-often-a-repository-syncs',
        '0059-one-sync-at-a-time',
        '0060-a-category-inside-a-category',
        '0061-a-name-can-wait-for-the-end-of-a-command',
        '0062-an-asset-can-be-linked-to-another',
        '0063-an-asset-is-worked-in-tabs',
        '0064-the-overview-is-built-from-blocks',
        '0065-one-block-of-each-kind',
        '0066-a-project-has-many-boards',
        '0067-an-asset-can-be-commented-on',
        '0068-a-project-names-its-own-card-types',
        '0069-a-project-tells-webhooks-about-its-cards',
        '0070-a-project-tracks-metrics',
        '0071-a-metric-can-measure-the-board',
        '0072-a-project-chooses-how-often-metrics-are-read',
        '0073-every-reading-is-kept-for-a-few-days',
        '0074-metrics-sit-on-a-grid',
        '0075-a-block-sits-where-it-is-put',
        '0076-a-tab-lays-its-metrics-out',
        '0077-a-divider-runs-between-columns',
        '0078-a-card-shows-the-range-it-is-given',
        '0079-a-list-can-close-cards',
      ]);
      expect(provided).toEqual(names);
    });

    it('THEN the provider hands out a fresh object, so a caller cannot mutate the registry', async () => {
      const first = await migrationProvider.getMigrations();
      delete first['0001-initial-schema'];

      const second = await migrationProvider.getMigrations();

      expect(Object.keys(second)).toEqual([
        '0001-initial-schema',
        '0002-projects',
        '0003-board',
        '0004-wip-advisory',
        '0005-card-activity',
        '0006-files',
        '0007-thumbnails',
        '0008-scm',
        '0009-scm-links',
        '0010-assets',
        '0011-card-asset-links',
        '0012-asset-key-art',
        '0013-asset-references',
        '0014-asset-files',
        '0015-asset-tags',
        '0016-asset-keys',
        '0017-scm-app-access',
        '0018-member-capacity',
        '0019-design-doc',
        '0020-milestones',
        '0021-one-design-document',
        '0022-many-design-documents',
        '0023-who-wrote-it-last',
        '0024-releases',
        '0025-synced-releases',
        '0026-build-runs',
        '0027-no-lfs-links',
        '0028-issue-cards',
        '0029-teams',
        '0030-team-access',
        '0031-no-build-runs',
        '0032-legend-cards',
        '0033-permission-groups',
        '0034-rules-name-one-action',
        '0035-no-team-grants',
        '0036-a-week-to-change-your-mind',
        '0037-the-install-owner',
        '0038-a-deleted-card-stays-deleted',
        '0039-no-portfolios',
        '0040-people-hold-groups',
        '0041-permissions-in-an-order',
        '0042-everybody-has-a-whole-day',
        '0043-a-project-has-a-logo',
        '0044-a-team-can-be-on-a-project',
        '0045-a-person-has-a-picture',
        '0046-somebody-was-named',
        '0047-work-that-was-done',
        '0048-a-theme-of-your-own',
        '0049-an-agent-is-somebody',
        '0050-an-asset-was-asked-for',
        '0051-an-asset-is-made-in-stages',
        '0052-a-download-says-where-it-is',
        '0053-the-last-list-means-closed',
        '0054-sections-a-project-does-not-use',
        '0055-a-delivery-makes-the-sync-due',
        '0056-sync-only-the-open-issues',
        '0057-a-theme-you-write-yourself',
        '0058-how-often-a-repository-syncs',
        '0059-one-sync-at-a-time',
        '0060-a-category-inside-a-category',
        '0061-a-name-can-wait-for-the-end-of-a-command',
        '0062-an-asset-can-be-linked-to-another',
        '0063-an-asset-is-worked-in-tabs',
        '0064-the-overview-is-built-from-blocks',
        '0065-one-block-of-each-kind',
        '0066-a-project-has-many-boards',
        '0067-an-asset-can-be-commented-on',
        '0068-a-project-names-its-own-card-types',
        '0069-a-project-tells-webhooks-about-its-cards',
        '0070-a-project-tracks-metrics',
        '0071-a-metric-can-measure-the-board',
        '0072-a-project-chooses-how-often-metrics-are-read',
        '0073-every-reading-is-kept-for-a-few-days',
        '0074-metrics-sit-on-a-grid',
        '0075-a-block-sits-where-it-is-put',
        '0076-a-tab-lays-its-metrics-out',
        '0077-a-divider-runs-between-columns',
        '0078-a-card-shows-the-range-it-is-given',
        '0079-a-list-can-close-cards',
      ]);
    });
  });

  describe('WHEN they are applied to an empty database', () => {
    it('THEN every table is created', async () => {
      const { error, results } = await runMigrations(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(results?.map((result) => result.status)).toEqual(
        Array.from({ length: getMigrationNames().length }, () => 'Success'),
      );
      expect(await tableNames()).toEqual(
        expect.arrayContaining([
          'account',
          'app_user',
          'membership',
          'team',
          'team_member',
          'session',
          'install_settings',
          'command_log',
          'domain_event',
          'project',
          'project_member',
          'project_team',
          'card_sequence',
          'board',
          'list',
          'card',
          'subtask',
          'comment',
          'card_link',
          'file',
          'card_attachment',
          'scm_connection',
          'scm_event_raw',
          'scm_link',
          'asset_category',
          'asset',
          'asset_reference',
          'asset_file',
          'asset_tag',
          'asset_tab',
          'asset_tab_block',
          'asset_tab_checklist_item',
          'asset_template',
          'asset_sequence',
          'card_asset_link',
          'asset_link',
          'project_doc',
          'milestone',
          'project_release',
          'release_asset',
          'permission_group',
          'permission_rule',
          'team_permission_group',
          'user_permission_group',
          'dismissed_issue',
          'card_post',
          'webhook',
          'webhook_rule',
          'webhook_delivery',
          'metric',
          'metric_reading',
          'metric_sample',
          'project_steam_key',
          'project_metric_schedule',
          'project_metric_range',
        ]),
      );
    });

    it('THEN a link can only be one of the three kinds a delivery carries', async () => {
      // The fourth was `lfs_object`, which needed a repository read per path a
      // push touched to fill in, and named a file nobody could open from here.
      expect(await checkConstraint('scm_link_kind_known')).not.toContain('lfs_object');
    });

    it('THEN two sibling categories may share a name until the command that asked ends', async () => {
      const definition = await checkConstraint('asset_category_name_unique_among_siblings');

      // Deferrable, so deleting a `Props` can bring a `Props` up out of it before
      // the parent has gone — and only when a command asks, so every other write
      // is still checked as it happens.
      expect(definition).toContain('DEFERRABLE');
      expect(definition).not.toContain('INITIALLY DEFERRED');
    });

    it('THEN a project can hold a second board, but not two with one name', async () => {
      await withTestDatabase(async (database) => {
        await sql`
          insert into account (id, name, slug) values (${ACCOUNT}, 'Boards', 'boards')
        `.execute(database);
        await sql`
          insert into project (id, account_id, name, code, slug)
          values (${PROJECT}, ${ACCOUNT}, 'Boards', 'BRDS', 'boards')
        `.execute(database);
        await sql`
          insert into board (project_id, name, position)
          values (${PROJECT}, 'Main', 1000), (${PROJECT}, 'QOL sprint', 2000)
        `.execute(database);

        // Ignoring case, because the picker is a list of names to a person.
        await expect(
          sql`
            insert into board (project_id, name, position) values (${PROJECT}, 'qol SPRINT', 3000)
          `.execute(database),
        ).rejects.toThrow(/board_name_unique_in_project/);

        // An archived board gives its name back.
        await sql`update board set archived_at = now() where name = 'QOL sprint'`.execute(database);
        await sql`
          insert into board (project_id, name, position) values (${PROJECT}, 'QOL sprint', 3000)
        `.execute(database);

        // Gone again, so the rollback below finds one board per project.
        await sql`delete from project where id = ${PROJECT}`.execute(database);
        await sql`delete from account where id = ${ACCOUNT}`.execute(database);
      });
    });

    it('THEN the card types of one project are told apart by name, prefix and label', async () => {
      await withTestDatabase(async (database) => {
        await sql`
          insert into account (id, name, slug) values (${ACCOUNT}, 'Types', 'types')
        `.execute(database);
        await sql`
          insert into project (id, account_id, name, code, slug)
          values (${PROJECT}, ${ACCOUNT}, 'Types', 'TYPS', 'types')
        `.execute(database);

        const addType = (type: {
          name: string;
          prefix: string;
          label?: string;
          isDefault?: boolean;
        }) =>
          sql`
            insert into card_type
              (account_id, project_id, name, prefix, color, github_label, position, is_default)
            values (
              ${ACCOUNT}, ${PROJECT}, ${type.name}, ${type.prefix}, '#63aeeb',
              ${type.label ?? null}, 1000, ${type.isDefault ?? false}
            )
          `.execute(database);

        await addType({ name: 'Story', prefix: 'STORY', label: 'story', isDefault: true });

        // Ignoring case, as the picker and GitHub read them.
        await expect(addType({ name: 'story', prefix: 'TALE' })).rejects.toThrow(
          /card_type_name_unique_in_project/,
        );
        await expect(addType({ name: 'Tale', prefix: 'STORY' })).rejects.toThrow(
          /card_type_prefix_unique_in_project/,
        );
        await expect(addType({ name: 'Tale', prefix: 'TALE', label: 'STORY' })).rejects.toThrow(
          /card_type_label_unique_in_project/,
        );
        await expect(addType({ name: 'Tale', prefix: 'TALE', isDefault: true })).rejects.toThrow(
          /card_type_one_default/,
        );
        await expect(addType({ name: 'Tale', prefix: 'TA-LE' })).rejects.toThrow(
          /card_type_prefix_shape/,
        );

        // Gone again, so the rollback below finds nothing it cannot name.
        await sql`delete from project where id = ${PROJECT}`.execute(database);
        await sql`delete from account where id = ${ACCOUNT}`.execute(database);
      });
    });

    it('THEN a card links a post once, and a webhook sends one change once', async () => {
      await withTestDatabase(async (database) => {
        await sql`
          insert into account (id, name, slug) values (${ACCOUNT}, 'Hooks', 'hooks')
        `.execute(database);
        await sql`
          insert into project (id, account_id, name, code, slug)
          values (${PROJECT}, ${ACCOUNT}, 'Hooks', 'HOOK', 'hooks')
        `.execute(database);
        const board = await sql<{ id: string }>`
          insert into board (project_id, name, position) values (${PROJECT}, 'Main', 1000)
          returning id
        `.execute(database);
        const list = await sql<{ id: string }>`
          insert into list (board_id, name, position)
          values (${board.rows[0]?.id}, 'Backlog', 1000) returning id
        `.execute(database);
        const cardType = await sql<{ id: string }>`
          insert into card_type (account_id, project_id, name, prefix, color, position, is_default)
          values (${ACCOUNT}, ${PROJECT}, 'Task', 'TASK', '#63aeeb', 1000, true)
          returning id
        `.execute(database);
        const card = await sql<{ id: string }>`
          insert into card (account_id, project_id, list_id, card_key, title, card_type_id, position)
          values (
            ${ACCOUNT}, ${PROJECT}, ${list.rows[0]?.id}, 'HOOK-TASK-1', 'Gulls',
            ${cardType.rows[0]?.id}, 1000
          )
          returning id
        `.execute(database);
        const cardId = card.rows[0]?.id;

        const linkPost = (platform = 'discord') =>
          sql`
            insert into card_post (account_id, card_id, platform, space, thread_id, url)
            values (
              ${ACCOUNT}, ${cardId}, ${platform}, '11', '22', 'https://discord.com/channels/11/22'
            )
          `.execute(database);
        await expect(linkPost('teams')).rejects.toThrow(/check/);
        await linkPost();
        await expect(linkPost()).rejects.toThrow(/card_post_unique/);

        const addWebhook = (name: string) =>
          sql<{ id: string }>`
            insert into webhook (account_id, project_id, name, kind, url_enc, host)
            values (${ACCOUNT}, ${PROJECT}, ${name}, 'discord', 'sealed', 'discord.com')
            returning id
          `.execute(database);
        const webhook = await addWebhook('Forum');
        await expect(addWebhook('FORUM')).rejects.toThrow(/webhook_name_unique/);
        const rule = await sql<{ id: string }>`
          insert into webhook_rule (account_id, webhook_id, position, event, target)
          values (${ACCOUNT}, ${webhook.rows[0]?.id}, 1000, 'card.finished', 'posts')
          returning id
        `.execute(database);

        const deliver = (state: string) =>
          sql`
            insert into webhook_delivery
              (account_id, project_id, webhook_id, rule_id, card_id, domain_event_id, event,
               target, thread_id, body, state)
            values (
              ${ACCOUNT}, ${PROJECT}, ${webhook.rows[0]?.id}, ${rule.rows[0]?.id}, ${cardId},
              '00000000-0000-4000-8000-0000000e0001', 'card.finished',
              'https://discord.com/channels/11/22', '22', '{"content":"Done"}'::jsonb, ${state}
            )
          `.execute(database);
        await expect(deliver('posted')).rejects.toThrow(/check/);
        await deliver('pending');
        await expect(deliver('pending')).rejects.toThrow(/webhook_delivery_once/);

        // Gone again, so the rollback below finds nothing it cannot name.
        await sql`delete from project where id = ${PROJECT}`.execute(database);
        await sql`delete from account where id = ${ACCOUNT}`.execute(database);
      });
    });

    it('THEN a project tracks an item once, and keeps one reading of it a day', async () => {
      await withTestDatabase(async (database) => {
        await sql`
          insert into account (id, name, slug) values (${ACCOUNT}, 'Mods', 'mods')
        `.execute(database);
        await sql`
          insert into project (id, account_id, name, code, slug)
          values (${PROJECT}, ${ACCOUNT}, 'Mods', 'MODS', 'mods')
        `.execute(database);

        const track = (source: string) =>
          sql<{ id: string }>`
            insert into metric (account_id, project_id, source, external_id, title)
            values (${ACCOUNT}, ${PROJECT}, ${source}, '3826865706', 'Main Bar')
            returning id
          `.execute(database);
        await expect(track('itchIo')).rejects.toThrow(/check/);
        const metric = await track('steamWorkshop');
        await expect(track('steamWorkshop')).rejects.toThrow(/metric_tracked_once/);
        // The board's measures are sources too, kept once each per board the same way.
        await track('boardOpenClosed');
        await expect(track('boardOpenClosed')).rejects.toThrow(/metric_tracked_once/);
        // And the overview, which adds the items up.
        await track('steamOverview');

        // Each block covers one to four columns of the grid, and two to eight rows.
        const size = (width: number, height: number) =>
          sql`
            update metric set width = ${width}, height = ${height}
            where id = ${metric.rows[0]?.id}
          `.execute(database);
        await size(4, 8);
        await expect(size(5, 4)).rejects.toThrow(/check/);
        await expect(size(1, 1)).rejects.toThrow(/check/);

        // And sits where it was put: a column and a row both, or neither, on a
        // grid no wider than twelve columns.
        const put = (column: number | null, row: number | null) =>
          sql`
            update metric set grid_column = ${column}, grid_row = ${row}
            where id = ${metric.rows[0]?.id}
          `.execute(database);
        await put(8, 30);
        await put(null, null);
        await expect(put(9, 0)).rejects.toThrow(/metric_on_the_grid/);
        await expect(put(2, null)).rejects.toThrow(/metric_on_the_grid/);
        await expect(put(0, 1000)).rejects.toThrow(/check/);

        // Dividers, headings, notes and goals sit among them. Only a goal aims
        // at a figure of a block, and it goes when its block does.
        const lay = (kind: string, goal: string | null) =>
          sql`
            insert into metric_layout_block (account_id, project_id, kind, metric_id, figure, target)
            values (${ACCOUNT}, ${PROJECT}, ${kind}, ${goal}, ${goal === null ? null : 'subscribers'},
                    ${goal === null ? null : 50_000})
          `.execute(database);
        await lay('divider', null);
        await lay('goal', metric.rows[0]?.id ?? null);
        await expect(lay('chart', null)).rejects.toThrow(/check/);
        await expect(lay('goal', null)).rejects.toThrow(/metric_layout_block_goal/);
        await expect(lay('note', metric.rows[0]?.id ?? null)).rejects.toThrow(
          /metric_layout_block_goal/,
        );
        await expect(
          sql`
            update metric_layout_block set width = 13 where kind = 'divider'
          `.execute(database),
        ).rejects.toThrow(/check/);

        // A vertical divider runs down a column's edge, one wide, and only it
        // may be longer than eight rows.
        await lay('verticalDivider', null);
        await sql`
          update metric_layout_block set height = 30 where kind = 'verticalDivider'
        `.execute(database);
        await expect(
          sql`
            update metric_layout_block set height = 30 where kind = 'divider'
          `.execute(database),
        ).rejects.toThrow(/metric_layout_block_height_check/);
        await expect(
          sql`
            update metric_layout_block set width = 2 where kind = 'verticalDivider'
          `.execute(database),
        ).rejects.toThrow(/metric_layout_block_vertical/);

        const read = (day: string) =>
          sql`
            insert into metric_reading (metric_id, day, figures, read_at)
            values (${metric.rows[0]?.id}, ${day}, '{"subscribers": 1}'::jsonb, now())
          `.execute(database);
        await read('2026-12-19');
        await read('2026-12-20');
        await expect(read('2026-12-20')).rejects.toThrow(/metric_reading_one_a_day/);

        // Every reading is kept as well, once a moment.
        const sample = (moment: string) =>
          sql`
            insert into metric_sample (metric_id, read_at, figures)
            values (${metric.rows[0]?.id}, ${moment}, '{"subscribers": 1}'::jsonb)
          `.execute(database);
        await sample('2026-12-20T10:00:00Z');
        await sample('2026-12-20T10:30:00Z');
        await expect(sample('2026-12-20T10:30:00Z')).rejects.toThrow(/metric_sample_one_a_moment/);

        await sql`
          insert into project_steam_key (project_id, account_id, key_enc)
          values (${PROJECT}, ${ACCOUNT}, 'sealed')
        `.execute(database);
        await expect(
          sql`
            insert into project_steam_key (project_id, account_id, key_enc)
            values (${PROJECT}, ${ACCOUNT}, 'sealed again')
          `.execute(database),
        ).rejects.toThrow(/project_steam_key_pkey/);

        // How often it is read: one of four choices, once per project.
        const schedule = (minutes: number) =>
          sql`
            insert into project_metric_schedule (project_id, account_id, read_every_minutes)
            values (${PROJECT}, ${ACCOUNT}, ${minutes})
          `.execute(database);
        await expect(schedule(45)).rejects.toThrow(/check/);
        await schedule(720);
        await expect(schedule(30)).rejects.toThrow(/project_metric_schedule_pkey/);

        // What its cards show: one of the eight ranges for every card, once per
        // project, and one of the same eight, or none, for a card of its own.
        const tabRange = (range: string) =>
          sql`
            insert into project_metric_range (project_id, account_id, tile_range)
            values (${PROJECT}, ${ACCOUNT}, ${range})
          `.execute(database);
        await expect(tabRange('2w')).rejects.toThrow(/check/);
        await tabRange('30m');
        await expect(tabRange('1h')).rejects.toThrow(/project_metric_range_pkey/);
        const cardRange = (range: string | null) =>
          sql`update metric set tile_range = ${range} where id = ${metric.rows[0]?.id}`.execute(
            database,
          );
        await cardRange('12h');
        await cardRange(null);
        await expect(cardRange('fortnight')).rejects.toThrow(/metric_tile_range_check/);

        // Gone again, readings and key with the project, so the rollback below
        // finds nothing it cannot name.
        await sql`delete from project where id = ${PROJECT}`.execute(database);
        await sql`delete from account where id = ${ACCOUNT}`.execute(database);
      });
    });

    it('THEN applying them again is a no-op, so a restart is safe', async () => {
      const { error, results } = await runMigrations(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(results).toEqual([]);
    });
  });

  describe('WHEN migrations are rolled back one at a time', () => {
    it('THEN no list has a switch for closing cards', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      let columns: string[] = [];

      await withTestDatabase(async (database) => {
        const found = await sql<{ name: string }>`
          select column_name as name from information_schema.columns
          where table_name = 'list'
        `.execute(database);

        columns = found.rows.map((row) => row.name);
      });

      expect(error).toBeUndefined();
      expect(columns).not.toContain('closes_cards');
      expect(columns).not.toContain('finishes_cards');
    });

    it('THEN every card shows the last 30 days again', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const tables = await tableNames();
      let columns: string[] = [];

      await withTestDatabase(async (database) => {
        const found = await sql<{ name: string }>`
          select column_name as name from information_schema.columns
          where table_name = 'metric'
        `.execute(database);

        columns = found.rows.map((row) => row.name);
      });

      expect(error).toBeUndefined();
      expect(tables).not.toContain('project_metric_range');
      expect(columns).not.toContain('tile_range');
    });

    it('THEN every divider runs across again, and none is longer than eight rows', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      let refusal: unknown;

      await withTestDatabase(async (database) => {
        await sql`
          insert into metric_layout_block (account_id, project_id, kind)
          values (${ACCOUNT}, ${PROJECT}, 'verticalDivider')
        `
          .execute(database)
          .catch((thrown: unknown) => {
            refusal = thrown;
          });
      });

      expect(error).toBeUndefined();
      expect(String(refusal)).toMatch(/metric_layout_block_kind_check/);
    });

    it('THEN the tab holds only its measures', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const tables = await tableNames();

      expect(error).toBeUndefined();
      expect(tables).not.toContain('metric_layout_block');
      expect(tables).toContain('metric');
    });

    it('THEN a block has a place in a list again, not a spot on the grid', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      let columns: string[] = [];

      await withTestDatabase(async (database) => {
        const found = await sql<{ name: string }>`
          select column_name as name from information_schema.columns
          where table_name = 'metric'
        `.execute(database);

        columns = found.rows.map((row) => row.name);
      });

      expect(error).toBeUndefined();
      expect(columns).not.toContain('grid_column');
      expect(columns).not.toContain('grid_row');
      expect(columns).toContain('place');
    });

    it('THEN the tab forgets how it was laid out, and adds nothing up', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      let columns: string[] = [];
      let definition = '';

      await withTestDatabase(async (database) => {
        const found = await sql<{ name: string }>`
          select column_name as name from information_schema.columns
          where table_name = 'metric'
        `.execute(database);
        const check = await sql<{ definition: string }>`
          select pg_get_constraintdef(oid) as definition
          from pg_constraint
          where conname = 'metric_source_check'
        `.execute(database);

        columns = found.rows.map((row) => row.name);
        definition = check.rows[0]?.definition ?? '';
      });

      expect(error).toBeUndefined();
      expect(columns).not.toContain('place');
      expect(columns).not.toContain('width');
      expect(definition).not.toContain('steamOverview');
      expect(definition).toContain('boardOpenClosed');
    });

    it("THEN only the day's last reading is kept again", async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const tables = await tableNames();

      expect(error).toBeUndefined();
      expect(tables).not.toContain('metric_sample');
      expect(tables).toContain('metric_reading');
    });

    it('THEN every project reads its metrics every hour again', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const tables = await tableNames();

      expect(error).toBeUndefined();
      expect(tables).not.toContain('project_metric_schedule');
    });

    it('THEN a metric measures nothing on the board', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      let definition = '';

      await withTestDatabase(async (database) => {
        const check = await sql<{ definition: string }>`
          select pg_get_constraintdef(oid) as definition
          from pg_constraint
          where conname = 'metric_source_check'
        `.execute(database);

        definition = check.rows[0]?.definition ?? '';
      });

      expect(error).toBeUndefined();
      expect(definition).toContain('steamWorkshop');
      expect(definition).not.toContain('boardOpenClosed');
    });

    it('THEN a project tracks nothing, and has no Steam key', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const tables = await tableNames();

      expect(error).toBeUndefined();
      expect(tables).not.toContain('metric');
      expect(tables).not.toContain('metric_reading');
      expect(tables).not.toContain('project_steam_key');
    });

    it('THEN a card answers no post, and a project has no webhooks', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const tables = await tableNames();

      expect(error).toBeUndefined();
      expect(tables).not.toContain('card_post');
      expect(tables).not.toContain('webhook');
      expect(tables).not.toContain('webhook_rule');
      expect(tables).not.toContain('webhook_delivery');
    });

    it('THEN a card is one of the four fixed types again, and a key one of four prefixes', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const columns = await columnNames('card');

      expect(error).toBeUndefined();
      expect(await tableNames()).not.toContain('card_type');
      expect(columns).toContain('type');
      expect(columns).not.toContain('card_type_id');
      expect(await checkConstraint('card_type_known')).toContain('build');
      expect(await checkConstraint('card_sequence_prefix_known')).toContain('BUILD');
    });

    it('THEN a comment is about a card again, and nobody may comment on an asset', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await columnNames('comment')).not.toContain('asset_id');
      expect(await checkConstraint('comment_is_about_one_thing')).toBe('');
      expect(await indexDefinition('comment_on_asset_idx')).toBe('');
    });

    it('THEN a project has one board again, with no order and no way off the screen', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const columns = await columnNames('board');

      expect(error).toBeUndefined();
      expect(columns).not.toContain('position');
      expect(columns).not.toContain('archived_at');
      expect(await checkConstraint('board_one_per_project')).toContain('UNIQUE');
    });

    it('THEN a place may hold more than one set of notes or checklist again', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await indexDefinition('asset_overview_one_of_each')).toBe('');
      expect(await indexDefinition('asset_overview_one_view')).toContain('notes');
    });

    it('THEN the Overview draws everything again, and keeps no blocks of its own', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await checkConstraint('asset_tab_block_kind_fits_a_tab')).toBe('');
      // The tabs are untouched: only the Overview's blocks went.
      expect(await tableNames()).toEqual(expect.arrayContaining(['asset_tab', 'asset_tab_block']));
    });

    it('THEN an asset has a status and stages again, and no tabs or templates', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(remaining).not.toEqual(
        expect.arrayContaining(['asset_tab', 'asset_tab_block', 'asset_template']),
      );
      expect(remaining).toContain('asset_subtask');
      expect(await columnNames('asset')).toContain('status');
      expect(await columnNames('asset')).not.toContain('phase');
      // The hours and files themselves are untouched: only the tab they named goes.
      expect(await columnNames('work_log')).not.toContain('asset_tab_id');
      expect(await columnNames('asset_file')).not.toContain('tab_id');
    });

    it('THEN the links between assets go, and the assets stay', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(remaining).not.toContain('asset_link');
      expect(remaining).toEqual(expect.arrayContaining(['asset', 'card_asset_link']));
    });

    it('THEN a category name is checked at every row again', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await checkConstraint('asset_category_name_unique_among_siblings')).toBe('');
      // Still unique among siblings: what goes is only the ability to wait.
      expect(await indexDefinition('asset_category_name_unique_among_siblings')).toContain(
        'NULLS NOT DISTINCT',
      );
    });

    it('THEN a category cannot hold a category, and the text box is back', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await columnNames('asset_category')).not.toContain('parent_id');
      // The free-text field the tree replaced, and what a flattened library
      // writes the name it came out of back into.
      expect(await columnNames('asset')).toContain('subcategory');
      // Unique across the project again, which is what a library with one level
      // can promise.
      expect(await checkConstraint('asset_category_name_unique_per_project')).not.toBe('');
    });

    it('THEN nothing records what a sync is doing or how the last one went', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await columnNames('scm_connection')).not.toContain('syncing_since');
      expect(await columnNames('scm_connection')).not.toContain('sync_failed_at');
      expect(await columnNames('scm_connection')).not.toContain('sync_failure');
      // When a sync last worked survives: it is what the header reads.
      expect(await columnNames('scm_connection')).toContain('issues_synced_at');
    });

    it('THEN the clock is half an hour for everybody again', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await columnNames('project')).not.toContain('sync_every_seconds');
      // The setting beside it stays: they are two different decisions about a
      // sync, and only one of them is going.
      expect(await columnNames('project')).toContain('sync_open_issues_only');
    });

    it('THEN there are two themes again, and nobody is left on a third', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await columnNames('app_user')).not.toContain('theme_colors');
      // The constraint is addable again only because anybody on `custom` was
      // moved to dark first, which is where everybody was before any of this.
      expect(await checkConstraint('app_user_theme_is_known')).not.toContain('custom');
    });

    it('THEN every sync reads the whole issue list again', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await columnNames('project')).not.toContain('sync_open_issues_only');
      // Cards it kept off a board were never made, so the next sync makes them.
      expect(await columnNames('project')).toContain('disabled_sections');
    });

    it('THEN the sweep is back to the clock alone, and still knows when it last ran', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await columnNames('scm_connection')).not.toContain('forge_spoke_at');
      // The other half of the pair stays: it is what the header reads to say
      // when the board last looked.
      expect(await columnNames('scm_connection')).toContain('issues_synced_at');
    });

    it('THEN every project has all eight sections again', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await columnNames('project')).not.toContain('disabled_sections');
      // Turning a section off never deleted anything, so there is nothing here
      // that going back could lose.
      expect(await tableNames()).toEqual(expect.arrayContaining(['card', 'asset', 'milestone']));
    });

    it('THEN no card claims to be finished, and every card keeps its list', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      // The stamp is derived from the column a card sits in, so dropping every
      // stamp loses nothing: the list is still there to read it back off.
      expect(await columnNames('card')).toContain('closed_at');
      expect(await columnNames('card')).toContain('list_id');
    });

    it('THEN a download forgets where it is, and still says what it is', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await columnNames('release_asset')).not.toContain('download_url');
      // What the row was before the link: still a named file with a size.
      expect(await columnNames('release_asset')).toContain('name');
      expect(await columnNames('release_asset')).toContain('size_bytes');
    });

    it('THEN an asset is one job again, and its status is all it can say', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await tableNames()).not.toEqual(expect.arrayContaining(['asset_subtask']));
      // The stages were the only thing that held them, so they really are gone.
      // What the asset always said about itself is untouched.
      expect(await columnNames('asset')).toContain('status');
    });

    it('THEN nobody asked for an asset, and everybody is still making one', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await columnNames('asset')).not.toContain('reporter_id');
      // Who is making a thing is a different column and is untouched: the two
      // were separate questions about an asset before this step and after it.
      expect(await columnNames('asset')).toContain('assignee_id');
    });

    it('THEN the keys go and every agent becomes a person again', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await tableNames()).not.toEqual(expect.arrayContaining(['api_token']));
      expect(await columnNames('app_user')).not.toContain('kind');
      // Nothing an agent did goes with it: its comments, its cards and its lines
      // in the trail are a user's like anybody else's.
      expect(await tableNames()).toEqual(expect.arrayContaining(['comment', 'domain_event']));
    });

    it('THEN nobody has a theme of their own, and everybody is back on dark', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await columnNames('app_user')).not.toContain('theme');
      // Nothing else about a person goes with it: their picture, their letters
      // and their name are separate columns and are untouched.
      expect(await columnNames('app_user')).toContain('avatar_file_id');
    });

    it('THEN the hours anybody logged go, and the estimates do not', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(remaining).not.toEqual(expect.arrayContaining(['work_log']));
      // What a card was expected to take is a column on the card and is
      // untouched. What it actually took is what this throws away, and it is
      // the one rollback in the set that loses something nobody can work out
      // again.
      expect(await columnNames('card')).toContain('estimate_minutes');
    });

    it('THEN nothing is waiting for anybody, and every comment still says it', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(remaining).not.toEqual(expect.arrayContaining(['comment_mention']));
      // What was said is untouched: a mention is a run of text inside the
      // comment, and only the knowledge of which were unread goes.
      expect(remaining).toEqual(expect.arrayContaining(['comment']));
    });

    it('THEN nobody has a picture, and the column that never held one comes back', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await columnNames('app_user')).not.toContain('avatar_file_id');
      // The text column returns empty, which is the state it was in on every
      // install: nothing ever wrote it.
      expect(await columnNames('app_user')).toContain('avatar_url');
    });

    it('THEN no team is on any project, and everybody reached that way has to be named', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(remaining).not.toEqual(expect.arrayContaining(['project_team']));
      // Which narrows access rather than widening it, and leaves both ends of
      // what it joined exactly where they were.
      expect(remaining).toEqual(expect.arrayContaining(['team', 'project_member']));
    });

    it('THEN a project has nowhere to keep a logo', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();

      // The picture itself stays in the store, as every file a project stops
      // pointing at does. It is the pointer that goes.
      expect(await columnNames('project')).not.toContain('logo_file_id');
      expect(await columnNames('project')).toContain('key_art_file_id');
    });

    it('THEN nobody gets their old hours back, because they were not kept', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();

      // The step wrote a number over a number and had nowhere to put the ones
      // it replaced, so rolling back leaves the column exactly where it stands.
      expect(await columnNames('project_member')).toContain('daily_capacity_hours');
    });

    it('THEN a team’s permissions lose the order somebody put them in', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();

      // Which costs nobody anything they may do: the order was how the panel
      // read, never what it decided.
      expect(await columnNames('team_permission_group')).not.toContain('position');
      expect(await columnNames('team_permission_group')).toContain('group_id');
    });

    it('THEN a group can no longer be given to a person', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();

      // Which costs nobody their access: a group held by a person only ever
      // widened what their role already allowed, so rolling back leaves the
      // role deciding again — the state it was in before this ran.
      expect(await tableNames()).not.toEqual(expect.arrayContaining(['user_permission_group']));
      expect(await tableNames()).toEqual(expect.arrayContaining(['team_permission_group']));
    });

    it('THEN portfolios come back, empty, and projects can be filed again', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();

      // The shape returns and what was filed under it does not. That went with
      // the table on the way forward, and inventing a filing nobody chose would
      // be worse than admitting it is gone.
      expect(await tableNames()).toEqual(expect.arrayContaining(['portfolio']));
      expect(await columnNames('project')).toContain('portfolio_id');
    });

    it('THEN the board forgets which issues it turned down', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();

      // Which is not a loss: a build without the table is a build whose sync
      // would put those cards back anyway.
      expect(await tableNames()).not.toEqual(expect.arrayContaining(['dismissed_issue']));
    });

    it('THEN the install stops naming who owns it', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await columnNames('install_settings')).not.toContain('owner_user_id');

      // Rolling forward finds them again: the backfill picks the earliest
      // owner, which is the person setup made.
      expect(await columnNames('install_settings')).toContain('server_name');
    });

    it('THEN the bin goes with the step that made it', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();

      // What was in it goes too, which is the honest thing for a rollback of a
      // table whose whole content is copies of rows that no longer exist.
      expect(await tableNames()).not.toEqual(expect.arrayContaining(['deleted_thing']));
    });

    it('THEN a team can be granted a project again, with nothing in the table', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await tableNames()).toEqual(expect.arrayContaining(['team_grant']));
      expect(await columnNames('team')).toContain('default_level');

      // The shape comes back and the sentences do not: nothing was left holding
      // "this team, this portfolio, read" to read them from.
      expect(await columnNames('portfolio')).toContain('name');
    });

    it('THEN rolling back the rule expansion leaves the rules alone', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      // Deliberately nothing to put back: seven rows that each say what they
      // mean cannot be folded into one word without deciding which of them the
      // word covered, and by then somebody may have changed three of them.
      expect(error).toBeUndefined();
      expect(await tableNames()).toEqual(expect.arrayContaining(['permission_rule']));
    });

    it('THEN the permission groups go with the step that made them', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(remaining).not.toEqual(
        expect.arrayContaining(['permission_group', 'permission_rule', 'team_permission_group']),
      );
      // What a team may do goes; the team, and where it reaches, stay.
      expect(remaining).toEqual(expect.arrayContaining(['team', 'team_grant']));
    });

    it('THEN a card stops gathering others, and keeps everything else', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await columnNames('card')).not.toContain('is_legend');
      expect(await columnNames('card')).not.toContain('legend_id');
      // The cards themselves were never the grouping.
      expect(await columnNames('card')).toContain('title');
    });

    it('THEN the build history comes back with the step that dropped it', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      // The step that dropped them puts them back by calling the step that made
      // them, so this is also the check that the two have not drifted.
      expect(await tableNames()).toEqual(
        expect.arrayContaining(['build_run', 'build_step', 'build_artifact']),
      );
    });

    it('THEN what a team can reach goes, and the teams themselves stay', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(remaining).not.toEqual(expect.arrayContaining(['team_grant', 'portfolio']));
      expect(await columnNames('team')).not.toContain('default_level');
      expect(await columnNames('project')).not.toContain('portfolio_id');
      // Rolling back is one step, not a reset: the teams are the step before.
      expect(remaining).toEqual(expect.arrayContaining(['team', 'team_member']));
    });

    it('THEN the teams go with the step that made them, and the people stay', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(remaining).not.toEqual(expect.arrayContaining(['team', 'team_member']));
      // A team is a grouping of people, not the people.
      expect(remaining).toEqual(expect.arrayContaining(['app_user', 'membership']));
    });

    it('THEN a card stops knowing which issue it came from, and keeps what it says', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await columnNames('card')).not.toContain('source');
      expect(await columnNames('card')).not.toContain('external_id');
      expect(await columnNames('scm_connection')).not.toContain('issues_synced_at');
      // Where it came from is worth less than what is written on it.
      expect(await columnNames('card')).toContain('title');
    });

    it('THEN the kind of link that stood for a large file is allowed again', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      // The constraint comes back; the rows it refused do not. They were read
      // from deliveries that are still in `scm_event_raw` either way.
      expect(await checkConstraint('scm_link_kind_known')).toContain('lfs_object');
    });

    it('THEN the build history goes with the step that made it', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(remaining).not.toEqual(
        expect.arrayContaining(['build_run', 'build_step', 'build_artifact']),
      );
      // What the project shipped is a different thing from how it was built.
      expect(remaining).toEqual(expect.arrayContaining(['project_release']));
    });

    it('THEN a release keeps its prose when it stops knowing where it came from', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await columnNames('project_release')).not.toContain('source');
      expect(await columnNames('project_release')).not.toContain('external_id');
      expect(await columnNames('scm_connection')).not.toContain('releases_synced_at');
      // Where it came from is worth less than what it says.
      expect(await columnNames('project_release')).toContain('notes');
    });

    it('THEN the releases go with the step that made them', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(remaining).not.toEqual(expect.arrayContaining(['project_release', 'release_asset']));
      // The project that shipped them is untouched.
      expect(remaining).toEqual(expect.arrayContaining(['project']));
    });

    it('THEN a document keeps its prose when the name of its author is taken off', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await columnNames('project_doc')).not.toContain('updated_by');
      // Who last wrote it is worth less than what they wrote.
      expect(await columnNames('project_doc')).toContain('body');
    });

    it('THEN a project keeping several documents goes back to keeping one', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      // The table stays; what goes is a document's name and its place in the
      // row of tabs, which is what having more than one needed.
      expect(await columnNames('project_doc')).not.toContain('title');
      expect(await columnNames('project_doc')).toContain('body');
    });

    it('THEN the one design document goes back to being chapters of sections', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(remaining).not.toEqual(expect.arrayContaining(['project_doc']));
      expect(remaining).toEqual(expect.arrayContaining(['doc_chapter', 'doc_section']));
    });

    it('THEN a card survives losing the milestone it was promised for', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(remaining).not.toEqual(expect.arrayContaining(['milestone']));
      expect(await columnNames('card')).not.toContain('milestone_id');
      // The work was never the milestone's to take with it.
      expect(remaining).toEqual(expect.arrayContaining(['card']));
    });

    it('THEN the design document goes with the step that made it', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(remaining).not.toEqual(expect.arrayContaining(['doc_chapter', 'doc_section']));
      // The project it was written about is untouched.
      expect(remaining).toEqual(expect.arrayContaining(['project']));
    });

    it('THEN a member keeps their role when their capacity is taken away', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await columnNames('project_member')).not.toContain('daily_capacity_hours');
      // Being on a project is what the table is for; how many hours a day is an
      // answer the timeline wanted, and the row survives without it.
      expect(await columnNames('project_member')).toContain('role');
    });

    it('THEN the credentials for reading a repository go with the step that added them', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await columnNames('scm_connection')).not.toContain('app_id');
      // The webhook is untouched: reading the repository was always the
      // optional half.
      expect(await columnNames('scm_connection')).toContain('webhook_secret_enc');
    });

    it('THEN the asset keys go with the step that made them', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(remaining).not.toEqual(expect.arrayContaining(['asset_sequence']));
      expect(await columnNames('asset')).not.toContain('asset_key');
      expect(remaining).toEqual(expect.arrayContaining(['asset_tag', 'asset']));
    });

    it('THEN the tags go with the step that made them', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(remaining).not.toEqual(expect.arrayContaining(['asset_tag']));
      expect(remaining).toEqual(expect.arrayContaining(['asset_file', 'asset']));
    });

    it('THEN the working files go with the step that made them', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(remaining).not.toEqual(expect.arrayContaining(['asset_file']));
      // Rolling back is one step, not a reset: the pictures are a different one.
      expect(remaining).toEqual(expect.arrayContaining(['asset_reference', 'asset']));
    });

    it('THEN the sheet of reference images goes, and the one picture comes back', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(remaining).not.toEqual(expect.arrayContaining(['asset_reference']));
      // The column it replaced is put back, so the step before this one still
      // has something to drop.
      expect(await columnNames('asset')).toContain('key_art_file_id');
      // Rolling back is one step, not a reset: everything before it survives.
      expect(remaining).toEqual(expect.arrayContaining(['card_asset_link', 'asset', 'card']));
    });

    it('THEN the one picture goes with the step that added it', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(await columnNames('asset')).not.toContain('key_art_file_id');
      expect(remaining).toEqual(expect.arrayContaining(['card_asset_link', 'asset', 'card']));
    });

    it('THEN the link between a card and an asset goes with its own step', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(remaining).not.toEqual(expect.arrayContaining(['card_asset_link']));
      expect(remaining).toEqual(expect.arrayContaining(['asset', 'account', 'card']));
    });

    it('THEN the library goes with the step that made it', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(remaining).not.toEqual(expect.arrayContaining(['asset', 'asset_category']));
      expect(remaining).toEqual(expect.arrayContaining(['scm_link', 'account', 'card']));
    });

    it('THEN the repository links go with the step that made them', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(remaining).not.toEqual(expect.arrayContaining(['scm_link']));
      // Rolling back is one step, not a reset: everything before it survives.
      expect(remaining).toEqual(expect.arrayContaining(['scm_connection', 'account', 'card']));
    });

    it('THEN the repository tables go with the step that made them', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(remaining).not.toEqual(expect.arrayContaining(['scm_connection', 'scm_event_raw']));
      // Rolling back is one step, not a reset: everything before it survives.
      expect(remaining).toEqual(expect.arrayContaining(['account', 'project', 'board', 'card']));
    });

    it('THEN the one before that takes its column back off', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await columnNames('file')).not.toContain('thumbnail_key');
    });

    it('THEN the one before that rolls back too', async () => {
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await tableNames()).not.toEqual(expect.arrayContaining(['file', 'card_attachment']));
    });

    it('THEN the step before it rolls back too, and leaves what came before alone', async () => {
      // Every `down` has to work, not only the newest one. A migration whose
      // rollback was never run is a rollback nobody finds out is broken until
      // they need it.
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const remaining = await tableNames();

      expect(error).toBeUndefined();
      expect(remaining).not.toEqual(expect.arrayContaining(['subtask', 'comment', 'card_link']));
      expect(remaining).toEqual(expect.arrayContaining(['account', 'project', 'board', 'card']));
    });

    it('THEN they can all be applied again, so the cycle is repeatable', async () => {
      const { error } = await runMigrations(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
      expect(await columnNames('project')).toContain('wip_is_advisory');
      expect(await tableNames()).toEqual(
        expect.arrayContaining([
          'subtask',
          'comment',
          'card_link',
          'scm_connection',
          'asset',
          'card_asset_link',
          'asset_link',
          'project_doc',
          'milestone',
          'project_release',
          'release_asset',
          'permission_group',
          'permission_rule',
          'team_permission_group',
          'team',
          'team_member',
        ]),
      );
    });
  });

  /*
   * The one migration in the set that moves data rather than shape.
   *
   * Run last, after the cycle above has put every migration back, so it starts
   * from a complete schema and leaves one. It undoes the tree, writes a library
   * filed the old way, and applies it again — which is exactly what will happen
   * to an install that upgrades, and the only part of this change that could
   * lose somebody's filing.
   */
  describe('WHEN a library filed with subcategories is migrated', () => {
    it('THEN every subcategory becomes a category, and the assets move into it', async () => {
      // Back past the steps that came after the tree as well: one block of
      // each kind, the Overview's blocks, tabs, linking assets, and letting a
      // name wait, which depends on the index the tree made — many boards,
      // comments on assets, a project's own card types, webhooks and metrics.
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      await withTestDatabase(async (database) => {
        await sql`
          insert into account (id, name, slug) values (${ACCOUNT}, 'Northwind', 'northwind')
        `.execute(database);
        await sql`
          insert into project (id, account_id, name, code, slug)
          values (${PROJECT}, ${ACCOUNT}, 'Saltmarsh', 'SLTM', 'saltmarsh')
        `.execute(database);
        await sql`
          insert into asset_category (id, account_id, project_id, name, color, position)
          values (${CATEGORY}, ${ACCOUNT}, ${PROJECT}, 'Props', '#adadad', 1)
        `.execute(database);

        // Two spellings of one word and a third thing, which is the whole
        // trouble with a text box: `cloth` and `  Cloth ` are one category.
        for (const [id, name, subcategory] of [
          ['00000000-0000-4000-8000-0000000000a1', 'Banner', 'Cloth'],
          ['00000000-0000-4000-8000-0000000000a2', 'Curtain', '  Cloth '],
          ['00000000-0000-4000-8000-0000000000a3', 'Anvil', 'Metal'],
          ['00000000-0000-4000-8000-0000000000a4', 'Crate', null],
        ] as const) {
          await sql`
            insert into asset
              (id, account_id, project_id, category_id, asset_key, name, subcategory, position)
            values
              (${id}, ${ACCOUNT}, ${PROJECT}, ${CATEGORY}, ${'SLTM-AST-' + id.slice(-1)},
               ${name}, ${subcategory}, 1)
          `.execute(database);
        }
      });

      const { error } = await runMigrations(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();

      await withTestDatabase(async (database) => {
        const made = await sql<{ name: string; parent_id: string | null }>`
          select name, parent_id from asset_category
          where parent_id is not null order by name
        `.execute(database);

        expect(made.rows.map((row) => row.name)).toEqual(['Cloth', 'Metal']);
        expect(made.rows.every((row) => row.parent_id === CATEGORY)).toBe(true);

        const filed = await sql<{ name: string; category: string }>`
          select asset.name, asset_category.name as category
          from asset join asset_category on asset_category.id = asset.category_id
          order by asset.name
        `.execute(database);

        expect(filed.rows).toEqual([
          { name: 'Anvil', category: 'Metal' },
          // Trimmed, so one spelling rather than two categories.
          { name: 'Banner', category: 'Cloth' },
          // Nothing typed in the box, so it stays where it was.
          { name: 'Crate', category: 'Props' },
          { name: 'Curtain', category: 'Cloth' },
        ]);
      });
    });
  });

  /*
   * Run after the library above, on the account it made, so it too starts from
   * a complete schema and leaves one.
   */
  describe('WHEN groups written before assets could be linked are migrated', () => {
    it('THEN each says about linking assets what it said about changing them', async () => {
      // Back past tabs, the Overview's blocks, one of each, many boards, comments
      // on assets, card types, webhooks and metrics, which came after.
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      const allows = '00000000-0000-4000-8000-00000000a901';
      const denies = '00000000-0000-4000-8000-00000000a902';
      const silent = '00000000-0000-4000-8000-00000000a903';

      await withTestDatabase(async (database) => {
        for (const [id, name] of [
          [allows, 'Files and assets'],
          [denies, 'Read the library only'],
          [silent, 'Board and cards'],
        ] as const) {
          await sql`
            insert into permission_group (id, account_id, name) values (${id}, ${ACCOUNT}, ${name})
          `.execute(database);
        }

        for (const [groupId, action, effect] of [
          [allows, 'asset.update', 'allow'],
          [denies, 'asset.update', 'deny'],
          [silent, 'card.update', 'allow'],
        ] as const) {
          await sql`
            insert into permission_rule (account_id, group_id, action, effect)
            values (${ACCOUNT}, ${groupId}, ${action}, ${effect})
          `.execute(database);
        }
      });

      const { error } = await runMigrations(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();

      await withTestDatabase(async (database) => {
        const linking = await sql<{ group_id: string; effect: string }>`
          select group_id, effect from permission_rule
          where action = 'asset.link' order by group_id
        `.execute(database);

        expect(linking.rows).toEqual([
          { group_id: allows, effect: 'allow' },
          // A group that keeps somebody out of the library keeps them from
          // rearranging what is in it, too.
          { group_id: denies, effect: 'deny' },
          // Nothing said about assets, so nothing said about linking them.
        ]);
      });
    });
  });

  /*
   * Run last, on the library made above, so it too starts from a complete schema
   * and leaves one. The second migration in the set that moves data: every
   * status becomes a phase and every stage becomes a tab.
   */
  describe('WHEN a library with statuses and stages is migrated to tabs', () => {
    const SKETCHED = '00000000-0000-4000-8000-0000000000b1';
    const MODELLED = '00000000-0000-4000-8000-0000000000b2';
    const SHIPPED = '00000000-0000-4000-8000-0000000000b3';
    const MESH = '00000000-0000-4000-8000-0000000000c1';
    const TEXTURE = '00000000-0000-4000-8000-0000000000c2';
    const SHELVES = '00000000-0000-4000-8000-00000000a904';
    const VIEWERS = '00000000-0000-4000-8000-00000000a905';

    beforeAll(async () => {
      // Past the Overview's blocks, one of each, many boards, comments on assets,
      // card types, webhooks and metrics too, which came after tabs.
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      await withTestDatabase(async (database) => {
        for (const [id, name, status] of [
          [SKETCHED, 'Lantern', 'concept'],
          [MODELLED, 'Barrel', 'review'],
          [SHIPPED, 'Ladder', 'final'],
        ] as const) {
          await sql`
            insert into asset
              (id, account_id, project_id, category_id, asset_key, name, status, position)
            values
              (${id}, ${ACCOUNT}, ${PROJECT}, ${CATEGORY}, ${'SLTM-AST-' + id.slice(-2)},
               ${name}, ${status}, 1)
          `.execute(database);
        }

        // Out of order on purpose: the order somebody put them in is the order
        // the tabs come back in.
        await sql`
          insert into asset_subtask (id, asset_id, title, done, position)
          values (${TEXTURE}, ${MODELLED}, 'Texture', false, 2),
                 (${MESH}, ${MODELLED}, 'Mesh', true, 1)
        `.execute(database);

        for (const [id, name, effect] of [
          [SHELVES, 'Library setup', 'allow'],
          [VIEWERS, 'Library viewers', 'deny'],
        ] as const) {
          await sql`
            insert into permission_group (id, account_id, name) values (${id}, ${ACCOUNT}, ${name})
          `.execute(database);
          await sql`
            insert into permission_rule (account_id, group_id, action, effect)
            values (${ACCOUNT}, ${id}, 'asset.manageCategory', ${effect})
          `.execute(database);
        }
      });

      const { error } = await runMigrations(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
    });

    it('THEN each status becomes the phase it was part of', async () => {
      await withTestDatabase(async (database) => {
        const phases = await sql<{ name: string; phase: string }>`
          select name, phase from asset
          where id in (${SKETCHED}, ${MODELLED}, ${SHIPPED}) order by name
        `.execute(database);

        expect(phases.rows).toEqual([
          { name: 'Barrel', phase: 'dev' },
          { name: 'Ladder', phase: 'production' },
          { name: 'Lantern', phase: 'pre_dev' },
        ]);
      });
    });

    it('THEN each stage becomes a tab of the same name, done as it was, in its order', async () => {
      await withTestDatabase(async (database) => {
        const tabs = await sql<{ id: string; title: string; done: boolean; account_id: string }>`
          select id, title, done, account_id from asset_tab
          where asset_id = ${MODELLED} order by position
        `.execute(database);

        expect(tabs.rows).toEqual([
          { id: MESH, title: 'Mesh', done: true, account_id: ACCOUNT },
          { id: TEXTURE, title: 'Texture', done: false, account_id: ACCOUNT },
        ]);
      });
    });

    it('THEN each group says about templates what it said about categories', async () => {
      await withTestDatabase(async (database) => {
        const templating = await sql<{ group_id: string; effect: string }>`
          select group_id, effect from permission_rule
          where action = 'asset.manageTemplate' and group_id in (${SHELVES}, ${VIEWERS})
          order by group_id
        `.execute(database);

        expect(templating.rows).toEqual([
          { group_id: SHELVES, effect: 'allow' },
          { group_id: VIEWERS, effect: 'deny' },
        ]);
      });
    });

    it('THEN hours can name a tab only when they are on an asset', async () => {
      await withTestDatabase(async (database) => {
        const refused = await sql`
          insert into work_log (card_id, asset_id, asset_tab_id, minutes, worked_on)
          values (null, null, ${MESH}, 60, '2026-10-01')
        `
          .execute(database)
          .then(
            () => null,
            (error: unknown) => error,
          );

        expect(refused).not.toBeNull();
      });
    });
  });

  /*
   * Run last, on the library the step above left: three assets, one with tabs.
   * Every asset that has something gets the block that shows it.
   */
  describe('WHEN a library is migrated to an Overview built from blocks', () => {
    const PRICED = '00000000-0000-4000-8000-0000000000d1';
    const TAGGED = '00000000-0000-4000-8000-0000000000d2';
    const EMPTY = '00000000-0000-4000-8000-0000000000d3';

    async function kindsOn(assetId: string): Promise<string[]> {
      let kinds: string[] = [];

      await withTestDatabase(async (database) => {
        const blocks = await sql<{ kind: string }>`
          select kind from asset_tab_block
          where asset_id = ${assetId} and tab_id is null order by position
        `.execute(database);

        kinds = blocks.rows.map((row) => row.kind);
      });

      return kinds;
    }

    beforeAll(async () => {
      // Past one of each, many boards, comments on assets, card types,
      // webhooks and metrics too, which came after.
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      await withTestDatabase(async (database) => {
        for (const [id, name, cost] of [
          [PRICED, 'Anchor', 120_000],
          [TAGGED, 'Buoy', null],
          [EMPTY, 'Chain', null],
        ] as const) {
          await sql`
            insert into asset
              (id, account_id, project_id, category_id, asset_key, name, estimated_cost_minor, position)
            values
              (${id}, ${ACCOUNT}, ${PROJECT}, ${CATEGORY}, ${'SLTM-AST-' + id.slice(-2)},
               ${name}, ${cost}, 1)
          `.execute(database);
        }

        await sql`insert into asset_tag (account_id, asset_id, tag) values (${ACCOUNT}, ${TAGGED}, 'harbour')`.execute(
          database,
        );
        await sql`
          insert into asset_tab (account_id, asset_id, title, position)
          values (${ACCOUNT}, ${TAGGED}, 'Mesh', 1)
        `.execute(database);
      });

      const { error } = await runMigrations(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
    });

    it('THEN each asset shows the sections it has something in, in the order they were drawn', async () => {
      expect(await kindsOn(PRICED)).toEqual(['estimate']);
      expect(await kindsOn(TAGGED)).toEqual(['tabs', 'tags']);
    });

    it('THEN an asset with nothing shows nothing beyond what every asset has', async () => {
      expect(await kindsOn(EMPTY)).toEqual([]);
    });

    it('THEN a tab cannot hold a section that is the whole asset’s', async () => {
      await withTestDatabase(async (database) => {
        const refused = await sql`
          insert into asset_tab_block (asset_id, tab_id, kind, position)
          select asset_id, id, 'estimate', 9 from asset_tab where asset_id = ${TAGGED}
        `
          .execute(database)
          .then(
            () => null,
            (error: unknown) => error,
          );

        expect(refused).not.toBeNull();
      });
    });
  });

  /*
   * Run last, on the library the step above left. Doubled-up notes and
   * checklists fold into the first of their kind rather than going.
   */
  describe('WHEN a tab with two checklists and two sets of notes is migrated', () => {
    const DOUBLED = '00000000-0000-4000-8000-0000000000e1';
    const TAB = '00000000-0000-4000-8000-0000000000e2';
    const FIRST_LIST = '00000000-0000-4000-8000-0000000000e3';
    const SECOND_LIST = '00000000-0000-4000-8000-0000000000e4';

    beforeAll(async () => {
      // Past many boards, comments on assets, card types, webhooks and
      // metrics, which came after.
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      await withTestDatabase(async (database) => {
        await sql`
          insert into asset (id, account_id, project_id, category_id, asset_key, name, position)
          values (${DOUBLED}, ${ACCOUNT}, ${PROJECT}, ${CATEGORY}, 'SLTM-AST-E1', 'Davit', 1)
        `.execute(database);
        await sql`
          insert into asset_tab (id, account_id, asset_id, title, position)
          values (${TAB}, ${ACCOUNT}, ${DOUBLED}, 'Rig', 1)
        `.execute(database);
        await sql`
          insert into asset_tab_block (id, asset_id, tab_id, kind, body, position)
          values (${FIRST_LIST}, ${DOUBLED}, ${TAB}, 'checklist', null, 1),
                 (${SECOND_LIST}, ${DOUBLED}, ${TAB}, 'checklist', null, 2),
                 (gen_random_uuid(), ${DOUBLED}, ${TAB}, 'notes', 'Quadruped.', 3),
                 (gen_random_uuid(), ${DOUBLED}, ${TAB}, 'notes', 'Tail too.', 4)
        `.execute(database);
        await sql`
          insert into asset_tab_checklist_item (asset_id, tab_id, block_id, title, position)
          values (${DOUBLED}, ${TAB}, ${FIRST_LIST}, 'Skeleton', 1),
                 (${DOUBLED}, ${TAB}, ${SECOND_LIST}, 'Weights', 1)
        `.execute(database);
      });

      const { error } = await runMigrations(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
    });

    it('THEN the second checklist’s lines go on the end of the first, and it goes', async () => {
      await withTestDatabase(async (database) => {
        const lines = await sql<{ title: string; block_id: string }>`
          select title, block_id from asset_tab_checklist_item
          where asset_id = ${DOUBLED} order by position
        `.execute(database);

        expect(lines.rows).toEqual([
          { title: 'Skeleton', block_id: FIRST_LIST },
          { title: 'Weights', block_id: FIRST_LIST },
        ]);
      });
    });

    it('THEN the second set of notes is written under the first', async () => {
      await withTestDatabase(async (database) => {
        const blocks = await sql<{ kind: string; body: string | null }>`
          select kind, body from asset_tab_block where tab_id = ${TAB} order by position
        `.execute(database);

        expect(blocks.rows).toEqual([
          { kind: 'checklist', body: null },
          { kind: 'notes', body: 'Quadruped.\n\nTail too.' },
        ]);
      });
    });

    it('THEN a second of any kind is refused from now on', async () => {
      await withTestDatabase(async (database) => {
        const refused = await sql`
          insert into asset_tab_block (asset_id, tab_id, kind, position)
          values (${DOUBLED}, ${TAB}, 'checklist', 9)
        `
          .execute(database)
          .then(
            () => null,
            (error: unknown) => error,
          );

        expect(refused).not.toBeNull();
      });
    });
  });

  /*
   * Run last, on the account the steps above left, so it too starts from a
   * complete schema and leaves one. Groups written before an asset could be
   * commented on say about it what they said about commenting on a card.
   */
  describe('WHEN groups written before assets could be commented on are migrated', () => {
    const TALKS = '00000000-0000-4000-8000-00000000a906';
    const HUSHED = '00000000-0000-4000-8000-00000000a907';
    const QUIET = '00000000-0000-4000-8000-00000000a908';
    const BOARD = '00000000-0000-4000-8000-0000000000f1';
    const LIST = '00000000-0000-4000-8000-0000000000f2';
    const CARD = '00000000-0000-4000-8000-0000000000f3';
    const ASSET = '00000000-0000-4000-8000-0000000000f4';

    /** Whether Postgres takes a comment about the card, the asset, both or neither. */
    async function refuses(cardId: string | null, assetId: string | null): Promise<boolean> {
      let refused = false;

      await withTestDatabase(async (database) => {
        refused = await sql`
          insert into comment (card_id, asset_id, body) values (${cardId}, ${assetId}, 'Hm.')
        `
          .execute(database)
          .then(
            () => false,
            () => true,
          );
      });

      return refused;
    }

    beforeAll(async () => {
      // Back past card types, webhooks and metrics as well, which came
      // after comments on assets.
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      await withTestDatabase(async (database) => {
        for (const [id, name] of [
          [TALKS, 'Reviewers'],
          [HUSHED, 'Watch only'],
          [QUIET, 'Library setup two'],
        ] as const) {
          await sql`
            insert into permission_group (id, account_id, name) values (${id}, ${ACCOUNT}, ${name})
          `.execute(database);
        }

        for (const [groupId, action, effect] of [
          [TALKS, 'card.comment', 'allow'],
          [HUSHED, 'card.comment', 'deny'],
          [QUIET, 'asset.update', 'allow'],
        ] as const) {
          await sql`
            insert into permission_rule (account_id, group_id, action, effect)
            values (${ACCOUNT}, ${groupId}, ${action}, ${effect})
          `.execute(database);
        }

        await sql`
          insert into board (id, project_id, name, position) values (${BOARD}, ${PROJECT}, 'Main', 1)
        `.execute(database);
        await sql`
          insert into list (id, board_id, name, position) values (${LIST}, ${BOARD}, 'Backlog', 1)
        `.execute(database);
        await sql`
          insert into card (id, account_id, project_id, list_id, card_key, title, type, position)
          values (${CARD}, ${ACCOUNT}, ${PROJECT}, ${LIST}, 'SLTM-TASK-1', 'Rig the davit', 'task', 1)
        `.execute(database);
        await sql`
          insert into asset (id, account_id, project_id, category_id, asset_key, name, position)
          values (${ASSET}, ${ACCOUNT}, ${PROJECT}, ${CATEGORY}, 'SLTM-AST-F4', 'Capstan', 1)
        `.execute(database);
        await sql`insert into comment (card_id, body) values (${CARD}, 'Said before.')`.execute(
          database,
        );
      });

      const { error } = await runMigrations(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
    });

    it('THEN each says about commenting on an asset what it said about commenting on a card', async () => {
      await withTestDatabase(async (database) => {
        const commenting = await sql<{ group_id: string; effect: string }>`
          select group_id, effect from permission_rule
          where action = 'asset.comment' and group_id in (${TALKS}, ${HUSHED}, ${QUIET})
          order by group_id
        `.execute(database);

        expect(commenting.rows).toEqual([
          { group_id: TALKS, effect: 'allow' },
          // A group that keeps somebody quiet on a card keeps them quiet on an
          // asset too.
          { group_id: HUSHED, effect: 'deny' },
          // Nothing said about comments, so nothing said about these.
        ]);
      });
    });

    it('THEN a comment is about a card or an asset, never both and never neither', async () => {
      expect(await refuses(CARD, null)).toBe(false);
      expect(await refuses(null, ASSET)).toBe(false);
      expect(await refuses(CARD, ASSET)).toBe(true);
      expect(await refuses(null, null)).toBe(true);
    });

    it('THEN rolling it back loses what was said about assets and keeps what was said on cards', async () => {
      // Card types, webhooks and metrics came after; back past them first.
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      const { error } = await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();

      await withTestDatabase(async (database) => {
        const kept = await sql<{ body: string }>`
          select body from comment where card_id = ${CARD} order by created_at
        `.execute(database);
        const rules = await sql<{ count: string }>`
          select count(*) from permission_rule where action = 'asset.comment'
        `.execute(database);

        expect(kept.rows.map((row) => row.body)).toEqual(['Said before.', 'Hm.']);
        expect(rules.rows[0]?.count).toBe('0');
      });

      // Back to a complete schema, as every step here leaves one.
      expect((await runMigrations(urlForDatabase(TEST_DATABASE_NAME))).error).toBeUndefined();
    });
  });

  /*
   * Run last, on the account the libraries above were made in, so it starts from
   * a complete schema and leaves one. A data migration: every card that was one
   * of four words becomes a reference to its project's own type, and nothing
   * about any card is lost on the way.
   */
  describe('WHEN cards written before a project named its own types are migrated', () => {
    const KILN = '00000000-0000-4000-8000-00000000d002';
    const BOARD = '00000000-0000-4000-8000-00000000f001';
    const LIST = '00000000-0000-4000-8000-00000000f002';
    const BINNED = '00000000-0000-4000-8000-00000000f0b1';
    const ALLOWS = '00000000-0000-4000-8000-00000000a909';
    const DENIES = '00000000-0000-4000-8000-00000000a90a';
    const SILENT = '00000000-0000-4000-8000-00000000a90b';

    const CARDS = [
      ['KILN-ART-208', 'Glaze the kiln door', 'art'],
      ['KILN-TASK-14', 'Write the firing schedule', 'task'],
      ['KILN-BUG-7', 'Kiln vents clip the roof', 'bug'],
      ['KILN-BUILD-3', 'Nightly with the new shaders', 'build'],
    ] as const;

    beforeAll(async () => {
      // Back past metrics and webhooks, and then the card types themselves.
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      await withTestDatabase(async (database) => {
        await sql`
          insert into project (id, account_id, name, code, slug)
          values (${KILN}, ${ACCOUNT}, 'Kiln', 'KILN', 'kiln')
        `.execute(database);
        await sql`
          insert into card_sequence (project_id, prefix, last_value)
          values (${KILN}, 'ART', 208), (${KILN}, 'TASK', 14), (${KILN}, 'BUG', 7),
                 (${KILN}, 'BUILD', 3)
        `.execute(database);
        await sql`
          insert into board (id, project_id, name, position) values (${BOARD}, ${KILN}, 'Main', 1000)
        `.execute(database);
        await sql`
          insert into list (id, board_id, name, position) values (${LIST}, ${BOARD}, 'Backlog', 1000)
        `.execute(database);

        for (const [index, [cardKey, title, type]] of CARDS.entries()) {
          await sql`
            insert into card (account_id, project_id, list_id, card_key, title, type, position)
            values (${ACCOUNT}, ${KILN}, ${LIST}, ${cardKey}, ${title}, ${type}, ${index + 1})
          `.execute(database);
        }

        // A bug somebody deleted last week, waiting in the bin with its comment.
        const binned = [
          {
            table: 'card',
            rows: [
              {
                id: BINNED,
                account_id: ACCOUNT,
                project_id: KILN,
                list_id: LIST,
                card_key: 'KILN-BUG-6',
                title: 'Smoke renders through walls',
                type: 'bug',
                position: 9,
              },
            ],
          },
          { table: 'comment', rows: [] },
        ];

        await sql`
          insert into deleted_thing (account_id, kind, subject_id, name, project_id, rows, purge_after)
          values (${ACCOUNT}, 'card', ${BINNED}, 'KILN-BUG-6', ${KILN},
                  ${JSON.stringify(binned)}::jsonb, now() + interval '7 days')
        `.execute(database);

        for (const [id, name] of [
          [ALLOWS, 'Project admins'],
          [DENIES, 'Hands off the project'],
          [SILENT, 'Cards only'],
        ] as const) {
          await sql`
            insert into permission_group (id, account_id, name) values (${id}, ${ACCOUNT}, ${name})
          `.execute(database);
        }

        for (const [groupId, action, effect] of [
          [ALLOWS, 'project.update', 'allow'],
          [DENIES, 'project.update', 'deny'],
          [SILENT, 'card.update', 'allow'],
        ] as const) {
          await sql`
            insert into permission_rule (account_id, group_id, action, effect)
            values (${ACCOUNT}, ${groupId}, ${action}, ${effect})
          `.execute(database);
        }
      });

      const { error } = await runMigrations(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
    });

    it('THEN every project has the four types it had, Task the default and Bug the bug label', async () => {
      await withTestDatabase(async (database) => {
        const types = await sql<{
          name: string;
          prefix: string;
          github_label: string | null;
          is_default: boolean;
        }>`
          select name, prefix, github_label, is_default from card_type
          where project_id = ${KILN} order by position
        `.execute(database);

        expect(types.rows).toEqual([
          { name: 'Art', prefix: 'ART', github_label: null, is_default: false },
          { name: 'Task', prefix: 'TASK', github_label: null, is_default: true },
          { name: 'Bug', prefix: 'BUG', github_label: 'bug', is_default: false },
          { name: 'Build', prefix: 'BUILD', github_label: null, is_default: false },
        ]);

        // The library's project too, which has no cards: every project has them.
        const elsewhere = await sql<{ total: number }>`
          select count(*)::int as total from card_type where project_id = ${PROJECT}
        `.execute(database);

        expect(elsewhere.rows[0]?.total).toBe(4);
      });
    });

    it('THEN every card is the type it was, and keeps its key and everything else', async () => {
      await withTestDatabase(async (database) => {
        const cards = await sql<{ card_key: string; title: string; type: string }>`
          select card.card_key, card.title, card_type.name as type
          from card join card_type on card_type.id = card.card_type_id
          where card.project_id = ${KILN} order by card.position
        `.execute(database);

        expect(cards.rows).toEqual([
          { card_key: 'KILN-ART-208', title: 'Glaze the kiln door', type: 'Art' },
          { card_key: 'KILN-TASK-14', title: 'Write the firing schedule', type: 'Task' },
          { card_key: 'KILN-BUG-7', title: 'Kiln vents clip the roof', type: 'Bug' },
          { card_key: 'KILN-BUILD-3', title: 'Nightly with the new shaders', type: 'Build' },
        ]);
      });
    });

    it('THEN a card in the bin names its type the same way, so it can still come back', async () => {
      await withTestDatabase(async (database) => {
        const binned = await sql<{ type_name: string | null; has_type: boolean; title: string }>`
          select
            card_type.name                         as type_name,
            card_row ? 'type'                      as has_type,
            card_row ->> 'title'                   as title
          from deleted_thing
            cross join jsonb_array_elements(deleted_thing.rows) as part
            cross join jsonb_array_elements(part -> 'rows') as card_row
            left join card_type on card_type.id = (card_row ->> 'card_type_id')::uuid
          where deleted_thing.subject_id = ${BINNED} and part ->> 'table' = 'card'
        `.execute(database);

        expect(binned.rows).toEqual([
          { type_name: 'Bug', has_type: false, title: 'Smoke renders through walls' },
        ]);
      });
    });

    it('THEN each group says about card types what it said about the project', async () => {
      await withTestDatabase(async (database) => {
        const shaping = await sql<{ group_id: string; effect: string }>`
          select group_id, effect from permission_rule
          where action = 'project.manageCardTypes'
            and group_id in (${ALLOWS}, ${DENIES}, ${SILENT})
          order by group_id
        `.execute(database);

        expect(shaping.rows).toEqual([
          { group_id: ALLOWS, effect: 'allow' },
          { group_id: DENIES, effect: 'deny' },
          // Nothing said about the project, so nothing said about its types.
        ]);
      });
    });

    it('THEN a key can take a prefix the project made, counted like the first four', async () => {
      await withTestDatabase(async (database) => {
        await sql`
          insert into card_sequence (project_id, prefix, last_value) values (${KILN}, 'STORY', 1)
        `.execute(database);

        const counters = await sql<{ prefix: string; last_value: number }>`
          select prefix, last_value from card_sequence where project_id = ${KILN} order by prefix
        `.execute(database);

        // Nothing re-counted: the next Art is still 209.
        expect(counters.rows).toEqual([
          { prefix: 'ART', last_value: 208 },
          { prefix: 'BUG', last_value: 7 },
          { prefix: 'BUILD', last_value: 3 },
          { prefix: 'STORY', last_value: 1 },
          { prefix: 'TASK', last_value: 14 },
        ]);
      });
    });
  });

  /*
   * Also last, and also from a complete schema to a complete schema. Before any
   * list could close cards, a board's last list did it; after, that list has the
   * switch on and nothing else does, so every board closes cards where it did.
   */
  describe('WHEN boards made before any list could close cards are migrated', () => {
    const QUAY = '00000000-0000-4000-8000-00000000e001';
    const MAIN = '00000000-0000-4000-8000-00000000e0b1';
    const SPRINT = '00000000-0000-4000-8000-00000000e0b2';

    beforeAll(async () => {
      await rollbackLastMigration(urlForDatabase(TEST_DATABASE_NAME));

      await withTestDatabase(async (database) => {
        await sql`
          insert into project (id, account_id, name, code, slug)
          values (${QUAY}, ${ACCOUNT}, 'Quay', 'QUAY', 'quay')
        `.execute(database);
        await sql`
          insert into board (id, project_id, name, position)
          values (${MAIN}, ${QUAY}, 'Main', 1000), (${SPRINT}, ${QUAY}, 'Sprint', 2000)
        `.execute(database);
        await sql`
          insert into list (board_id, name, position, archived_at)
          values (${MAIN}, 'Backlog', 1000, null),
                 (${MAIN}, 'Wont DO', 1500, null),
                 (${MAIN}, 'In progress', 2000, null),
                 (${MAIN}, 'Done', 3000, null),
                 (${MAIN}, 'Old shipped', 4000, now()),
                 (${SPRINT}, 'Everything', 1000, null)
        `.execute(database);
      });

      const { error } = await runMigrations(urlForDatabase(TEST_DATABASE_NAME));

      expect(error).toBeUndefined();
    });

    it('THEN only the last list still on each board closes cards, and its cards are done', async () => {
      await withTestDatabase(async (database) => {
        const lists = await sql<{ name: string; closes_cards: boolean; finishes_cards: boolean }>`
          select list.name, list.closes_cards, list.finishes_cards from list
            join board on board.id = list.board_id
          where board.project_id = ${QUAY}
          order by board.position, list.position
        `.execute(database);

        expect(lists.rows).toEqual([
          { name: 'Backlog', closes_cards: false, finishes_cards: false },
          // Nothing says it was anything but an ordinary column, so it stays one
          // until somebody switches it on.
          { name: 'Wont DO', closes_cards: false, finishes_cards: false },
          { name: 'In progress', closes_cards: false, finishes_cards: false },
          { name: 'Done', closes_cards: true, finishes_cards: true },
          // Archived, so it was not the end of the board any more.
          { name: 'Old shipped', closes_cards: false, finishes_cards: false },
          { name: 'Everything', closes_cards: true, finishes_cards: true },
        ]);
      });
    });

    it('THEN a list made without saying leaves cards open', async () => {
      await withTestDatabase(async (database) => {
        const made = await sql<{ closes_cards: boolean; finishes_cards: boolean }>`
          insert into list (board_id, name, position) values (${MAIN}, 'Later', 5000)
          returning closes_cards, finishes_cards
        `.execute(database);

        expect(made.rows).toEqual([{ closes_cards: false, finishes_cards: false }]);
      });
    });

    it('THEN a list cannot finish cards it does not close', async () => {
      let refused: unknown;

      await withTestDatabase(async (database) => {
        refused = await sql`
          insert into list (board_id, name, position, closes_cards, finishes_cards)
          values (${MAIN}, 'Shipped', 6000, false, true)
        `
          .execute(database)
          .then(
            () => undefined,
            (error: unknown) => error,
          );
      });

      expect(String(refused)).toContain('list_finishes_only_what_it_closes');
    });
  });
});
