import { sql, type DatabaseTransaction } from '@lpm/database';

export interface BinnedCardsRetyping {
  readonly projectId: string;
  /** The type going away. */
  readonly fromCardTypeId: string;
  /** The type the binned cards become instead. */
  readonly toCardTypeId: string;
}

/**
 * Gives the cards waiting in the bin another type, as the ones on the board are
 * given one when their type is deleted.
 *
 * A card in the bin still names its type, and restoring it puts that id back
 * into a column that has to point at a type that exists. Rewriting it now is
 * what lets a card deleted last week come back after its type has gone, as the
 * type its old colleagues became.
 *
 * In SQL rather than read and written back here, because the rows are keyed by
 * column name and the database plugin would rename the keys of anything read.
 * Only a card's own row is touched, and only its `card_type_id`.
 */
export async function retypeBinnedCards(
  transaction: DatabaseTransaction,
  retyping: BinnedCardsRetyping,
): Promise<void> {
  const from = sql.val(retyping.fromCardTypeId);
  const to = sql.val(retyping.toCardTypeId);

  await sql`
    update deleted_thing
    set rows = (
      select coalesce(jsonb_agg(
        case
          when part.value ->> 'table' = 'card' then jsonb_set(part.value, '{rows}', (
            select coalesce(jsonb_agg(
              case
                when card_row.value ->> 'card_type_id' = ${from}::text
                  then jsonb_set(card_row.value, '{card_type_id}', to_jsonb(${to}::text))
                else card_row.value
              end
              order by card_row.position
            ), '[]'::jsonb)
            from jsonb_array_elements(part.value -> 'rows')
                   with ordinality as card_row (value, position)
          ))
          else part.value
        end
        order by part.position
      ), '[]'::jsonb)
      from jsonb_array_elements(deleted_thing.rows) with ordinality as part (value, position)
    )
    where kind = 'card'
      and project_id = ${retyping.projectId}::uuid
  `.execute(transaction);
}
