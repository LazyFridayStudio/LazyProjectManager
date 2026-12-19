import { sql, type Kysely } from 'kysely';

/**
 * A project tells webhooks what happens to its cards.
 *
 * Four tables:
 *
 * - **`card_post`**: the posts a card answers — a Discord forum post or a Slack
 *   thread — so a webhook can reply where somebody asked rather than in a
 *   channel. A table rather than links read out of the description, because a
 *   description is somebody's words and they change for reasons of their own.
 *   One card links one post once, and the link is indexed because "every card
 *   this post is about" is asked each time one of them changes.
 * - **`webhook`**: somewhere a project sends, any number of them. The URL is
 *   kept encrypted, as the repository's secret is: for Discord and Slack it is
 *   all anybody needs to post as the webhook. A JSON webhook's signing secret
 *   is encrypted beside it. Nothing reads either back out to a screen; `host`
 *   and Discord's own name for it are what the settings show instead.
 *   `failure` is the last message that could not go, until one does. Names are
 *   unique in a project, ignoring case, so an agent can find one by name.
 * - **`webhook_rule`**: what a webhook is told. An event, which cards it is
 *   about, where it goes, and its words — null for the event's default.
 *   `filters` is one `jsonb` column because each is a list that is either
 *   absent or short, and is read whole.
 * - **`webhook_delivery`**: one message to one place, written by the worker
 *   when a card changes and sent by it afterwards. Unique on the event, the
 *   webhook, the rule and the target, which is what stops a retried event
 *   sending twice. A delivery keeps the exact body it will send, so what goes
 *   is what was true when the card changed, however long the platform takes to
 *   take it. It outlives its card (`set null`): a card finished and then binned
 *   was still finished.
 *
 * As in every migration, identifiers are snake_case by hand.
 */
export async function up(database: Kysely<unknown>): Promise<void> {
  await createCardPost(database);
  await createWebhook(database);
  await createWebhookRule(database);
  await createWebhookDelivery(database);
}

async function createCardPost(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .createTable('card_post')
    .addColumn('id', 'uuid', (column) => column.primaryKey().defaultTo(sql`gen_random_uuid()`))
    .addColumn('account_id', 'uuid', (column) =>
      column.notNull().references('account.id').onDelete('cascade'),
    )
    .addColumn('card_id', 'uuid', (column) =>
      column.notNull().references('card.id').onDelete('cascade'),
    )
    .addColumn('platform', 'text', (column) =>
      column.notNull().check(sql`platform in ('discord', 'slack')`),
    )
    // The Discord server, or the Slack workspace.
    .addColumn('space', 'text', (column) => column.notNull())
    // The Slack channel the thread is in; null for Discord.
    .addColumn('channel_id', 'text')
    .addColumn('thread_id', 'text', (column) => column.notNull())
    .addColumn('url', 'text', (column) => column.notNull())
    .addColumn('linked_by', 'uuid', (column) =>
      column.references('app_user.id').onDelete('set null'),
    )
    .addColumn('created_at', 'timestamptz', (column) => column.notNull().defaultTo(sql`now()`))
    .addUniqueConstraint('card_post_unique', ['card_id', 'url'])
    .execute();

  await sql`create index card_post_url_idx on card_post (url)`.execute(database);
}

async function createWebhook(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .createTable('webhook')
    .addColumn('id', 'uuid', (column) => column.primaryKey().defaultTo(sql`gen_random_uuid()`))
    .addColumn('account_id', 'uuid', (column) =>
      column.notNull().references('account.id').onDelete('cascade'),
    )
    .addColumn('project_id', 'uuid', (column) =>
      column.notNull().references('project.id').onDelete('cascade'),
    )
    .addColumn('name', 'text', (column) => column.notNull())
    .addColumn('kind', 'text', (column) =>
      column.notNull().check(sql`kind in ('discord', 'slack', 'json')`),
    )
    .addColumn('url_enc', 'text', (column) => column.notNull())
    .addColumn('signing_secret_enc', 'text')
    .addColumn('host', 'text', (column) => column.notNull())
    .addColumn('remote_name', 'text')
    .addColumn('channel_id', 'text')
    .addColumn('guild_id', 'text')
    .addColumn('enabled', 'boolean', (column) => column.notNull().defaultTo(true))
    .addColumn('created_by', 'uuid', (column) =>
      column.references('app_user.id').onDelete('set null'),
    )
    .addColumn('created_at', 'timestamptz', (column) => column.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (column) => column.notNull().defaultTo(sql`now()`))
    .addColumn('last_sent_at', 'timestamptz')
    .addColumn('failed_at', 'timestamptz')
    .addColumn('failure', 'text')
    .addColumn('failed_target', 'text')
    .execute();

  await sql`
    create unique index webhook_name_unique on webhook (project_id, lower(name))
  `.execute(database);
}

async function createWebhookRule(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .createTable('webhook_rule')
    .addColumn('id', 'uuid', (column) => column.primaryKey().defaultTo(sql`gen_random_uuid()`))
    .addColumn('account_id', 'uuid', (column) =>
      column.notNull().references('account.id').onDelete('cascade'),
    )
    .addColumn('webhook_id', 'uuid', (column) =>
      column.notNull().references('webhook.id').onDelete('cascade'),
    )
    .addColumn('position', 'integer', (column) => column.notNull())
    .addColumn('event', 'text', (column) =>
      column
        .notNull()
        .check(sql`event in ('card.created', 'card.moved', 'card.finished', 'card.updated')`),
    )
    .addColumn('filters', 'jsonb', (column) => column.notNull().defaultTo(sql`'{}'::jsonb`))
    .addColumn('target', 'text', (column) =>
      column.notNull().check(sql`target in ('channel', 'posts', 'postsElseChannel')`),
    )
    .addColumn('template', 'text')
    .addColumn('enabled', 'boolean', (column) => column.notNull().defaultTo(true))
    .addColumn('created_at', 'timestamptz', (column) => column.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (column) => column.notNull().defaultTo(sql`now()`))
    .execute();

  await sql`create index webhook_rule_webhook_idx on webhook_rule (webhook_id)`.execute(database);
}

async function createWebhookDelivery(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .createTable('webhook_delivery')
    .addColumn('id', 'uuid', (column) => column.primaryKey().defaultTo(sql`gen_random_uuid()`))
    .addColumn('account_id', 'uuid', (column) =>
      column.notNull().references('account.id').onDelete('cascade'),
    )
    .addColumn('project_id', 'uuid', (column) =>
      column.notNull().references('project.id').onDelete('cascade'),
    )
    .addColumn('webhook_id', 'uuid', (column) =>
      column.notNull().references('webhook.id').onDelete('cascade'),
    )
    .addColumn('rule_id', 'uuid', (column) =>
      column.notNull().references('webhook_rule.id').onDelete('cascade'),
    )
    .addColumn('card_id', 'uuid', (column) => column.references('card.id').onDelete('set null'))
    // The event that changed the card. Not a foreign key: the delivery stands
    // on its own once written, and is only ever looked up the other way.
    .addColumn('domain_event_id', 'uuid', (column) => column.notNull())
    .addColumn('event', 'text', (column) => column.notNull())
    // `channel`, or the address of the post it replies in.
    .addColumn('target', 'text', (column) => column.notNull())
    // What a reply goes into: Discord's `thread_id`, or Slack's `thread_ts`.
    .addColumn('thread_id', 'text')
    .addColumn('body', 'jsonb', (column) => column.notNull())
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
    .addUniqueConstraint('webhook_delivery_once', [
      'domain_event_id',
      'webhook_id',
      'rule_id',
      'target',
    ])
    .execute();

  // What the worker asks every pass: what is waiting and due.
  await sql`
    create index webhook_delivery_due_idx on webhook_delivery (next_attempt_at)
      where state = 'pending'
  `.execute(database);
}

/**
 * The tables go, and with them every link from a card to a post.
 *
 * Nothing else knows about them: a build without this has nowhere to send, so
 * keeping the links would only keep a promise nothing was left to honour.
 */
export async function down(database: Kysely<unknown>): Promise<void> {
  await database.schema.dropTable('webhook_delivery').execute();
  await database.schema.dropTable('webhook_rule').execute();
  await database.schema.dropTable('webhook').execute();
  await database.schema.dropTable('card_post').execute();
}
