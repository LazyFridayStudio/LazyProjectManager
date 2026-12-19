import { sql, type Kysely } from 'kysely';

/**
 * An asset has a conversation, the way a card does.
 *
 * The same `comment` table rather than an `asset_comment` beside it, for the
 * reason `work_log` is one table: a comment is the same shape whichever thing
 * it is about, and its mentions already hang off `comment.id`. Two tables would
 * mean two mention tables, or one mention table pointing at either, and the
 * panel that lists what is waiting for somebody would be asked to read both.
 *
 * So `card_id` stops being required, `asset_id` arrives beside it, and a check
 * holds every comment to exactly one of them. Neither is a remark about
 * nothing; both is one that would show in two conversations at once.
 *
 * Commenting on an asset is its own permission, `asset.comment`, and every group
 * already says what it thinks of it: whatever it says about commenting on a
 * card. Without this, a group written before today says nothing about the new
 * action, and saying nothing falls back to the role — which for an agent is no
 * action at all. `on conflict do nothing`, as `0062` did: a group that already
 * speaks about it said the more specific thing.
 *
 * As in every migration, identifiers are snake_case by hand.
 */
export async function up(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .alterTable('comment')
    .addColumn('asset_id', 'uuid', (column) => column.references('asset.id').onDelete('cascade'))
    .execute();

  await sql`alter table comment alter column card_id drop not null`.execute(database);

  await sql`
    alter table comment
      add constraint comment_is_about_one_thing
      check (num_nonnulls(card_id, asset_id) = 1)
  `.execute(database);

  // What an asset's panel asks: its conversation, oldest first. The card's
  // index is partial on what is still showing, and so is this one.
  await sql`
    create index comment_on_asset_idx on comment (asset_id, created_at)
      where deleted_at is null and asset_id is not null
  `.execute(database);

  await sql`
    insert into permission_rule (account_id, group_id, action, effect)
    select rule.account_id, rule.group_id, 'asset.comment', rule.effect
    from permission_rule as rule
    where rule.action = 'card.comment'
    on conflict (group_id, action) do nothing
  `.execute(database);
}

/**
 * Back to comments on cards alone.
 *
 * What was said about an asset goes, along with who was named in it, because
 * there is nowhere for it to go: `card_id` is required again and an asset
 * comment has none. The rules about the action go too, since a rule naming an
 * action this build does not know is one nothing checks.
 */
export async function down(database: Kysely<unknown>): Promise<void> {
  await sql`delete from permission_rule where action = 'asset.comment'`.execute(database);
  // Their mentions go with them: `comment_mention` cascades from `comment`.
  await sql`delete from comment where asset_id is not null`.execute(database);

  await sql`drop index comment_on_asset_idx`.execute(database);
  await sql`alter table comment drop constraint comment_is_about_one_thing`.execute(database);
  await sql`alter table comment alter column card_id set not null`.execute(database);
  await database.schema.alterTable('comment').dropColumn('asset_id').execute();
}
