import { sql, type DatabaseTransaction } from '@lpm/database';
import { formatCardKey } from '@lpm/shared';

export interface AllocateCardKeyRequest {
  readonly database: DatabaseTransaction;
  readonly projectId: string;
  /** The project's code, which is the root of the key: `DRCH`. */
  readonly projectCode: string;
  /** The prefix of the card's type, which is the middle of the key: `ART`. */
  readonly prefix: string;
}

/**
 * Takes the next ticket key for a project.
 *
 * The counter row is bumped and read back in one statement, so two people
 * creating a card at the same instant take different numbers — Postgres
 * serialises them on the row lock. Reading then writing would hand both of them
 * the same key.
 *
 * A prefix the project has never keyed a card with starts its own count at 1:
 * the row is made by the same statement, so a type made this morning needs no
 * counter set up beside it. A prefix whose type has since been renamed keeps
 * counting from where it was, because the counter is the prefix's and not the
 * type's.
 *
 * Runs inside the caller's transaction, which is what makes a rolled-back create
 * give its number back instead of leaving a gap in the sequence.
 */
export async function allocateCardKey(request: AllocateCardKeyRequest): Promise<string> {
  const { database, projectId, projectCode, prefix } = request;

  const sequence = await database
    .insertInto('cardSequence')
    .values({ projectId, prefix, lastValue: 1 })
    .onConflict((conflict) =>
      conflict
        .columns(['projectId', 'prefix'])
        .doUpdateSet({ lastValue: sql<number>`card_sequence.last_value + 1` }),
    )
    .returning('lastValue')
    .executeTakeFirstOrThrow();

  return formatCardKey(projectCode, prefix, sequence.lastValue);
}
