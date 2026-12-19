import { sql, type Kysely } from 'kysely';

/**
 * A project names its own card types.
 *
 * Every install had the same four — art, task, bug, build — held by the
 * `card_type_known` check on `card.type`. Anything that was not art, a bug or
 * a build was a task, and a studio that split its work by story and spike said
 * so in a title, where nothing could filter, colour or count it.
 *
 * A type is a row of its project's now, and a card points at one:
 *
 * - **Every project gets the four it had**, with the colours the board always
 *   drew them in, so nothing changes for anybody who does not touch them. Task
 *   is the default, which is what an issue with no recognised label has always
 *   become, and Bug answers to the `bug` label, the one a sync already read.
 * - **Every card points at the one it was.** `type` goes, and so does the check
 *   that held it to four. A card binned before today is rewritten the same way,
 *   so it comes back to a table with no `type` column.
 * - **A key's middle is any prefix a type can have.** `card_sequence` held its
 *   prefixes to the four as well; a counter for `STORY` is a row like any other.
 *   No key changes: the prefix a card was given is in its key for good.
 * - **Shaping the types is its own permission**, `project.manageCardTypes`. A
 *   group already says what it thinks of changing the project, and it says the
 *   same of this, so a studio's project admins can on the day it lands.
 *
 * As in every migration, identifiers are snake_case by hand, and the four are
 * written out rather than imported: a migration is a record of what ran.
 */

const SEEDED_TYPES = [
  { name: 'Art', prefix: 'ART', color: '#eda363', label: null, isDefault: false, position: 1000 },
  { name: 'Task', prefix: 'TASK', color: '#63aeeb', label: null, isDefault: true, position: 2000 },
  { name: 'Bug', prefix: 'BUG', color: '#eb7d73', label: 'bug', isDefault: false, position: 3000 },
  {
    name: 'Build',
    prefix: 'BUILD',
    color: '#63eba3',
    label: null,
    isDefault: false,
    position: 4000,
  },
] as const;

export async function up(database: Kysely<unknown>): Promise<void> {
  await createCardTypes(database);
  await giveEveryProjectItsFourTypes(database);
  await pointEveryCardAtItsType(database);
  await letKeysTakeAnyPrefix(database);
  await pointBinnedCardsAtTheirType(database);
  await letGroupsSpeakAboutCardTypes(database);
}

/**
 * The table, and what keeps a project's types tellable apart.
 *
 * A name, a prefix and a label are each unique in the project. Two types called
 * Story is a picker nobody can choose from, two sharing a prefix are keys that
 * no longer say what they are, and one label naming two types is an issue that
 * could become either.
 *
 * One default per project at most, and never a retired one; the commands keep
 * it at exactly one. A card's type is not cascaded: a type cards still are
 * cannot go until they are some other type.
 */
async function createCardTypes(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .createTable('card_type')
    .addColumn('id', 'uuid', (column) => column.primaryKey().defaultTo(sql`gen_random_uuid()`))
    .addColumn('account_id', 'uuid', (column) =>
      column.notNull().references('account.id').onDelete('cascade'),
    )
    .addColumn('project_id', 'uuid', (column) =>
      column.notNull().references('project.id').onDelete('cascade'),
    )
    .addColumn('name', 'text', (column) => column.notNull())
    .addColumn('prefix', 'text', (column) => column.notNull())
    .addColumn('color', 'text', (column) => column.notNull())
    .addColumn('github_label', 'text')
    .addColumn('position', 'numeric', (column) => column.notNull())
    .addColumn('is_default', 'boolean', (column) => column.notNull().defaultTo(false))
    .addColumn('retired_at', 'timestamptz')
    .addColumn('created_at', 'timestamptz', (column) => column.notNull().defaultTo(sql`now()`))
    .addUniqueConstraint('card_type_prefix_unique_in_project', ['project_id', 'prefix'])
    .addCheckConstraint('card_type_color_is_hex', sql`color ~ '^#[0-9a-f]{6}$'`)
    .addCheckConstraint('card_type_prefix_shape', sql`prefix ~ '^[A-Z][A-Z0-9]{0,9}$'`)
    .addCheckConstraint(
      'card_type_default_in_use',
      sql`not (is_default and retired_at is not null)`,
    )
    .execute();

  await sql`
    create unique index card_type_name_unique_in_project on card_type (project_id, lower(name))
  `.execute(database);

  await sql`
    create unique index card_type_label_unique_in_project
      on card_type (project_id, lower(github_label))
      where github_label is not null
  `.execute(database);

  await sql`
    create unique index card_type_one_default on card_type (project_id) where is_default
  `.execute(database);

  // What every picker reads, in order.
  await sql`create index card_type_in_project_idx on card_type (project_id, position)`.execute(
    database,
  );
}

async function giveEveryProjectItsFourTypes(database: Kysely<unknown>): Promise<void> {
  const seeded = sql.join(
    SEEDED_TYPES.map(
      (type) => sql`(
        ${sql.lit(type.name)},
        ${sql.lit(type.prefix)},
        ${sql.lit(type.color)},
        ${type.label === null ? sql`null::text` : sql.lit(type.label)},
        ${sql.lit(type.position)},
        ${sql.lit(type.isDefault)}
      )`,
    ),
  );

  await sql`
    insert into card_type
      (account_id, project_id, name, prefix, color, github_label, position, is_default)
    select
      project.account_id, project.id,
      seeded.name, seeded.prefix, seeded.color, seeded.github_label, seeded.position,
      seeded.is_default
    from project
      cross join (values ${seeded})
        as seeded (name, prefix, color, github_label, position, is_default)
  `.execute(database);
}

/**
 * Every card becomes a reference to the type it was.
 *
 * Each of the four old values is its own type's prefix in lower case, which is
 * what the join reads. The check held every card to the four, so every card
 * finds one.
 */
async function pointEveryCardAtItsType(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .alterTable('card')
    .addColumn('card_type_id', 'uuid', (column) => column.references('card_type.id'))
    .execute();

  await sql`
    update card set card_type_id = card_type.id
    from card_type
    where card_type.project_id = card.project_id
      and card_type.prefix = upper(card.type)
  `.execute(database);

  await sql`alter table card alter column card_type_id set not null`.execute(database);
  await sql`alter table card drop constraint card_type_known`.execute(database);
  await database.schema.alterTable('card').dropColumn('type').execute();

  // How many cards a type has, which is what deleting one asks first.
  await sql`create index card_by_type_idx on card (card_type_id)`.execute(database);
}

async function letKeysTakeAnyPrefix(database: Kysely<unknown>): Promise<void> {
  await sql`alter table card_sequence drop constraint card_sequence_prefix_known`.execute(database);
  await sql`
    alter table card_sequence
      add constraint card_sequence_prefix_shape check (prefix ~ '^[A-Z][A-Z0-9]{0,9}$')
  `.execute(database);
}

/**
 * A card waiting in the bin is rewritten the way the cards on the board were.
 *
 * Its rows go back with `jsonb_populate_recordset` against the table as it is
 * when somebody restores it, which from today has no `type` to fill and a
 * `card_type_id` that may not be empty. Everything else in the row, and every
 * other table's rows beside it, is left exactly as it was.
 */
async function pointBinnedCardsAtTheirType(database: Kysely<unknown>): Promise<void> {
  await sql`
    update deleted_thing
    set rows = (
      select coalesce(jsonb_agg(
        case
          when part.value ->> 'table' = 'card' then jsonb_set(part.value, '{rows}', (
            select coalesce(jsonb_agg(
              (card_row.value - 'type') || jsonb_build_object('card_type_id', card_type.id)
              order by card_row.position
            ), '[]'::jsonb)
            from jsonb_array_elements(part.value -> 'rows')
                   with ordinality as card_row (value, position)
              left join card_type
                on card_type.project_id = (card_row.value ->> 'project_id')::uuid
               and card_type.prefix = upper(card_row.value ->> 'type')
          ))
          else part.value
        end
        order by part.position
      ), '[]'::jsonb)
      from jsonb_array_elements(deleted_thing.rows) with ordinality as part (value, position)
    )
    where kind = 'card'
  `.execute(database);
}

/**
 * Every group says about shaping the card types what it says about changing
 * the project.
 *
 * Without this, a group written before today says nothing about the new action,
 * and saying nothing falls back to the role, which for an agent is nothing at
 * all. `on conflict do nothing`, as every split before it did: a group that
 * already speaks about it said the more specific thing.
 */
async function letGroupsSpeakAboutCardTypes(database: Kysely<unknown>): Promise<void> {
  await sql`
    insert into permission_rule (account_id, group_id, action, effect)
    select rule.account_id, rule.group_id, 'project.manageCardTypes', rule.effect
    from permission_rule as rule
    where rule.action = 'project.update'
    on conflict (group_id, action) do nothing
  `.execute(database);
}

/**
 * Back to the four.
 *
 * Each card goes back to the old value its type's prefix stands for, and a type
 * that is none of the four comes back as a task, which is what such a card was
 * before there was anything else to be. Counters for any other prefix go, so the
 * check over the four can hold again; the keys they handed out stay on their
 * cards.
 */
export async function down(database: Kysely<unknown>): Promise<void> {
  await sql`delete from permission_rule where action = 'project.manageCardTypes'`.execute(database);
  await nameBinnedCardsTypesAgain(database);
  await nameEveryCardsTypeAgain(database);
  await holdKeysToTheFourPrefixes(database);
  await database.schema.dropTable('card_type').execute();
}

/** Which of the four a type stands for, read off its prefix. */
const OLD_VALUE_OF_TYPE = sql`
  case card_type.prefix
    when 'ART' then 'art'
    when 'BUG' then 'bug'
    when 'BUILD' then 'build'
    else 'task'
  end
`;

async function nameEveryCardsTypeAgain(database: Kysely<unknown>): Promise<void> {
  await database.schema.alterTable('card').addColumn('type', 'text').execute();

  await sql`
    update card set type = ${OLD_VALUE_OF_TYPE}
    from card_type
    where card_type.id = card.card_type_id
  `.execute(database);

  await sql`alter table card alter column type set not null`.execute(database);
  await sql`
    alter table card
      add constraint card_type_known check (type in ('art', 'task', 'bug', 'build'))
  `.execute(database);
  await database.schema.alterTable('card').dropColumn('card_type_id').execute();
}

async function holdKeysToTheFourPrefixes(database: Kysely<unknown>): Promise<void> {
  await sql`
    delete from card_sequence where prefix not in ('ART', 'TASK', 'BUG', 'BUILD')
  `.execute(database);
  await sql`alter table card_sequence drop constraint card_sequence_prefix_shape`.execute(database);
  await sql`
    alter table card_sequence
      add constraint card_sequence_prefix_known
      check (prefix in ('ART', 'TASK', 'BUG', 'BUILD'))
  `.execute(database);
}

async function nameBinnedCardsTypesAgain(database: Kysely<unknown>): Promise<void> {
  await sql`
    update deleted_thing
    set rows = (
      select coalesce(jsonb_agg(
        case
          when part.value ->> 'table' = 'card' then jsonb_set(part.value, '{rows}', (
            select coalesce(jsonb_agg(
              (card_row.value - 'card_type_id') || jsonb_build_object('type', ${OLD_VALUE_OF_TYPE})
              order by card_row.position
            ), '[]'::jsonb)
            from jsonb_array_elements(part.value -> 'rows')
                   with ordinality as card_row (value, position)
              left join card_type
                on card_type.id = (card_row.value ->> 'card_type_id')::uuid
          ))
          else part.value
        end
        order by part.position
      ), '[]'::jsonb)
      from jsonb_array_elements(deleted_thing.rows) with ordinality as part (value, position)
    )
    where kind = 'card'
  `.execute(database);
}
