import { sql, type Kysely } from 'kysely';

/**
 * A project tracks how the things it has shipped are doing.
 *
 * Three tables:
 *
 * - **`metric`**: one thing tracked on the Metrics tab — today, a Steam
 *   Workshop item. `source` says where its numbers come from and
 *   `external_id` is its id there, and a project tracks each one once.
 *   `figures` holds the last reading whole, so a tile is one row; it is
 *   `jsonb` because which figures there are depends on the source, and on
 *   whether the project has a Steam key. `next_read_at` is the item's own clock
 *   and `failure` is the last reading that could not happen, until one does.
 *   `title` and `picture_url` are copied from the source on each reading, so
 *   an item renamed on Steam is renamed here within the hour.
 * - **`metric_reading`**: what an item read as, one row a day, keyed on the
 *   item and the day. The day's last reading replaces the one before it. Steam
 *   keeps no history of its own, so these rows are the only record there is —
 *   which is why removing an item sends it to the bin with all of them.
 * - **`project_steam_key`**: a project's Steam Web API key, at most one,
 *   encrypted with `APP_SECRET` as a webhook's address is. Its own table so the
 *   project row never carries a credential to anything that selects it.
 *
 * As in every migration, identifiers are snake_case by hand.
 */
export async function up(database: Kysely<unknown>): Promise<void> {
  await createMetric(database);
  await createMetricReading(database);
  await createProjectSteamKey(database);
}

async function createMetric(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .createTable('metric')
    .addColumn('id', 'uuid', (column) => column.primaryKey().defaultTo(sql`gen_random_uuid()`))
    .addColumn('account_id', 'uuid', (column) =>
      column.notNull().references('account.id').onDelete('cascade'),
    )
    .addColumn('project_id', 'uuid', (column) =>
      column.notNull().references('project.id').onDelete('cascade'),
    )
    .addColumn('source', 'text', (column) =>
      column.notNull().check(sql`source in ('steamWorkshop')`),
    )
    .addColumn('external_id', 'text', (column) => column.notNull())
    .addColumn('title', 'text', (column) => column.notNull())
    .addColumn('picture_url', 'text')
    .addColumn('figures', 'jsonb', (column) => column.notNull().defaultTo(sql`'{}'::jsonb`))
    .addColumn('tracked_by', 'uuid', (column) =>
      column.references('app_user.id').onDelete('set null'),
    )
    .addColumn('created_at', 'timestamptz', (column) => column.notNull().defaultTo(sql`now()`))
    .addColumn('read_at', 'timestamptz')
    .addColumn('next_read_at', 'timestamptz', (column) => column.notNull().defaultTo(sql`now()`))
    .addColumn('failed_at', 'timestamptz')
    .addColumn('failure', 'text')
    .addUniqueConstraint('metric_tracked_once', ['project_id', 'source', 'external_id'])
    .execute();

  // What the worker asks every pass: which items are due. Almost always none.
  await sql`create index metric_due_idx on metric (next_read_at)`.execute(database);
}

async function createMetricReading(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .createTable('metric_reading')
    .addColumn('metric_id', 'uuid', (column) =>
      column.notNull().references('metric.id').onDelete('cascade'),
    )
    .addColumn('day', 'date', (column) => column.notNull())
    .addColumn('figures', 'jsonb', (column) => column.notNull())
    .addColumn('read_at', 'timestamptz', (column) => column.notNull())
    .addPrimaryKeyConstraint('metric_reading_one_a_day', ['metric_id', 'day'])
    .execute();
}

async function createProjectSteamKey(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .createTable('project_steam_key')
    .addColumn('project_id', 'uuid', (column) =>
      column.primaryKey().references('project.id').onDelete('cascade'),
    )
    .addColumn('account_id', 'uuid', (column) =>
      column.notNull().references('account.id').onDelete('cascade'),
    )
    .addColumn('key_enc', 'text', (column) => column.notNull())
    .addColumn('set_by', 'uuid', (column) => column.references('app_user.id').onDelete('set null'))
    .addColumn('set_at', 'timestamptz', (column) => column.notNull().defaultTo(sql`now()`))
    .execute();
}

/** Nothing is tracked, and no project has a Steam key. Every reading goes with them. */
export async function down(database: Kysely<unknown>): Promise<void> {
  await database.schema.dropTable('project_steam_key').execute();
  await database.schema.dropTable('metric_reading').execute();
  await database.schema.dropTable('metric').execute();
}
