import { sql, type Kysely } from 'kysely';

/**
 * A finished card says so in the Discord posts it answers.
 *
 * Three tables:
 *
 * - **`card_discord_post`**: which posts a card answers. A post is a forum
 *   thread, so `thread_id` is what names it, and one card links one post once.
 *   It is a table rather than links read out of the description, because a
 *   description is somebody's words and they change for reasons of their own.
 *   Indexed by thread as well, because "every card this post is about" is the
 *   question asked each time one of them is finished.
 * - **`discord_webhook`**: where a project posts, one per project, beside its
 *   repository connection. The URL holds a token that is all anybody needs to
 *   post as the webhook, so it is kept encrypted, as the repository's secret is,
 *   and nothing reads it back out. The name and channel are what the settings
 *   screen shows instead. `failure` is the last message that could not go, and
 *   the next one that does clears it.
 * - **`discord_delivery`**: one message to one post, written by the worker when
 *   a card is finished and sent by it afterwards. Unique on the event and the
 *   post, which is what stops a retried event posting twice. A delivery keeps
 *   its words, so what is sent is what was true when the card was finished,
 *   however long Discord takes to take it. It outlives its card (`set null`):
 *   a card finished and then binned was still finished.
 *
 * As in every migration, identifiers are snake_case by hand.
 */
export async function up(database: Kysely<unknown>): Promise<void> {
  await createCardDiscordPost(database);
  await createDiscordWebhook(database);
  await createDiscordDelivery(database);
}

async function createCardDiscordPost(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .createTable('card_discord_post')
    .addColumn('id', 'uuid', (column) => column.primaryKey().defaultTo(sql`gen_random_uuid()`))
    .addColumn('account_id', 'uuid', (column) =>
      column.notNull().references('account.id').onDelete('cascade'),
    )
    .addColumn('card_id', 'uuid', (column) =>
      column.notNull().references('card.id').onDelete('cascade'),
    )
    .addColumn('guild_id', 'text', (column) => column.notNull())
    .addColumn('thread_id', 'text', (column) => column.notNull())
    .addColumn('url', 'text', (column) => column.notNull())
    .addColumn('linked_by', 'uuid', (column) =>
      column.references('app_user.id').onDelete('set null'),
    )
    .addColumn('created_at', 'timestamptz', (column) => column.notNull().defaultTo(sql`now()`))
    .addUniqueConstraint('card_discord_post_unique', ['card_id', 'thread_id'])
    .execute();

  await sql`
    create index card_discord_post_thread_idx on card_discord_post (thread_id)
  `.execute(database);
}

async function createDiscordWebhook(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .createTable('discord_webhook')
    .addColumn('id', 'uuid', (column) => column.primaryKey().defaultTo(sql`gen_random_uuid()`))
    .addColumn('account_id', 'uuid', (column) =>
      column.notNull().references('account.id').onDelete('cascade'),
    )
    .addColumn('project_id', 'uuid', (column) =>
      column.notNull().unique().references('project.id').onDelete('cascade'),
    )
    .addColumn('webhook_url_enc', 'text', (column) => column.notNull())
    .addColumn('name', 'text', (column) => column.notNull())
    .addColumn('channel_id', 'text', (column) => column.notNull())
    .addColumn('guild_id', 'text')
    .addColumn('connected_by', 'uuid', (column) =>
      column.references('app_user.id').onDelete('set null'),
    )
    .addColumn('connected_at', 'timestamptz', (column) => column.notNull().defaultTo(sql`now()`))
    .addColumn('last_posted_at', 'timestamptz')
    .addColumn('failed_at', 'timestamptz')
    .addColumn('failure', 'text')
    .addColumn('failed_post_url', 'text')
    .execute();
}

async function createDiscordDelivery(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .createTable('discord_delivery')
    .addColumn('id', 'uuid', (column) => column.primaryKey().defaultTo(sql`gen_random_uuid()`))
    .addColumn('account_id', 'uuid', (column) =>
      column.notNull().references('account.id').onDelete('cascade'),
    )
    .addColumn('project_id', 'uuid', (column) =>
      column.notNull().references('project.id').onDelete('cascade'),
    )
    .addColumn('card_id', 'uuid', (column) => column.references('card.id').onDelete('set null'))
    // The event that finished the card. Not a foreign key: the delivery stands
    // on its own once written, and is only ever looked up the other way.
    .addColumn('domain_event_id', 'uuid', (column) => column.notNull())
    .addColumn('thread_id', 'text', (column) => column.notNull())
    .addColumn('post_url', 'text', (column) => column.notNull())
    .addColumn('content', 'text', (column) => column.notNull())
    .addColumn('state', 'text', (column) =>
      column
        .notNull()
        .defaultTo('pending')
        .check(sql`state in ('pending', 'sent', 'failed')`),
    )
    .addColumn('attempts', 'integer', (column) => column.notNull().defaultTo(0))
    .addColumn('next_attempt_at', 'timestamptz', (column) => column.notNull().defaultTo(sql`now()`))
    .addColumn('sent_at', 'timestamptz')
    .addColumn('failure', 'text')
    .addColumn('created_at', 'timestamptz', (column) => column.notNull().defaultTo(sql`now()`))
    .addUniqueConstraint('discord_delivery_once', ['domain_event_id', 'thread_id'])
    .execute();

  // What the worker asks every pass: what is waiting and due.
  await sql`
    create index discord_delivery_due_idx on discord_delivery (next_attempt_at)
      where state = 'pending'
  `.execute(database);
}

/**
 * The tables go, and with them every link from a card to a post.
 *
 * Nothing else knows about them: a build without this has no way to post, so
 * keeping the links would only keep a promise nothing was left to honour.
 */
export async function down(database: Kysely<unknown>): Promise<void> {
  await database.schema.dropTable('discord_delivery').execute();
  await database.schema.dropTable('discord_webhook').execute();
  await database.schema.dropTable('card_discord_post').execute();
}
