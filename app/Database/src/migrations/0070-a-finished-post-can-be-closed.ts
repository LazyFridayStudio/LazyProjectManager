import { sql, type Kysely } from 'kysely';

/**
 * A Discord forum post is closed once everything in it is done.
 *
 * A webhook can post in a forum post but cannot close one: closing takes a bot
 * with Manage Threads. So:
 *
 * - **`webhook`** gains a bot: its token, encrypted with `APP_SECRET` as the
 *   URL is, and the name Discord gave when the token was checked, which is all
 *   a screen shows. Only a Discord webhook has one, and a name without a token
 *   (or a token without a name) is never written.
 * - **`webhook_rule`** gains `close_post`. Only a rule that tells a finished
 *   card's posts can close them; whether the webhook has a bot is the server's
 *   to check, since a bot can be taken away after.
 * - **`webhook_delivery`** gains `close_post`, decided when the message is
 *   written, from the same count of the post's cards the message says, so a
 *   post closes exactly when its message says it is all done. Closing is a step
 *   after the message: a delivery whose message went (`sent_at`) and that still
 *   has a post to close stays `pending` until it is closed (`closed_at`) or
 *   given up on, and a failure to close never sends the message again.
 *
 * As in every migration, identifiers are snake_case by hand.
 */
export async function up(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .alterTable('webhook')
    .addColumn('bot_token_enc', 'text')
    .addColumn('bot_name', 'text')
    .execute();
  await sql`
    alter table webhook
      add constraint webhook_bot_is_discord check (bot_token_enc is null or kind = 'discord'),
      add constraint webhook_bot_has_a_name check ((bot_token_enc is null) = (bot_name is null))
  `.execute(database);

  await database.schema
    .alterTable('webhook_rule')
    .addColumn('close_post', 'boolean', (column) => column.notNull().defaultTo(false))
    .execute();
  await sql`
    alter table webhook_rule
      add constraint webhook_rule_closes_finished_posts check (
        not close_post or (event = 'card.finished' and target in ('posts', 'postsElseChannel'))
      )
  `.execute(database);

  await database.schema
    .alterTable('webhook_delivery')
    .addColumn('close_post', 'boolean', (column) => column.notNull().defaultTo(false))
    .addColumn('closed_at', 'timestamptz')
    .execute();
  await sql`
    alter table webhook_delivery
      add constraint webhook_delivery_closes_a_post check (not close_post or thread_id is not null)
  `.execute(database);
}

/**
 * The bots go, and with them every rule's wish to close posts.
 *
 * A message that went and was still waiting to close its post is marked sent
 * first: a build without this knows nothing of closing, and would otherwise
 * take it for a message not yet sent and send it again. Its post stays open.
 */
export async function down(database: Kysely<unknown>): Promise<void> {
  await sql`
    update webhook_delivery set state = 'sent'
    where state = 'pending' and sent_at is not null
  `.execute(database);

  await database.schema
    .alterTable('webhook_delivery')
    .dropConstraint('webhook_delivery_closes_a_post')
    .execute();
  await database.schema
    .alterTable('webhook_delivery')
    .dropColumn('closed_at')
    .dropColumn('close_post')
    .execute();

  await database.schema
    .alterTable('webhook_rule')
    .dropConstraint('webhook_rule_closes_finished_posts')
    .execute();
  await database.schema.alterTable('webhook_rule').dropColumn('close_post').execute();

  await database.schema.alterTable('webhook').dropConstraint('webhook_bot_has_a_name').execute();
  await database.schema.alterTable('webhook').dropConstraint('webhook_bot_is_discord').execute();
  await database.schema
    .alterTable('webhook')
    .dropColumn('bot_name')
    .dropColumn('bot_token_enc')
    .execute();
}
