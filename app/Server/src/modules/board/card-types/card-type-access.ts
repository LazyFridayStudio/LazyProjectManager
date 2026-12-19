import type { Database, DatabaseTransaction } from '@lpm/database';

import {
  CardTypeNotFoundError,
  ProjectNotFoundError,
  RetiredCardTypeError,
} from '../../../domain/index.js';
import { loadWritableProject, type CardAccessRequest } from '../cards/card-access.js';

type Reader = Database | DatabaseTransaction;

/** A type a card can be given: in its project, and still in use. */
export interface UsableCardType {
  readonly id: string;
  readonly name: string;
  /** The middle of the key a card given this type when it is made takes. */
  readonly prefix: string;
}

export interface UsableCardTypeRequest {
  readonly projectId: string;
  /** The type asked for, or nothing for the project's default. */
  readonly cardTypeId: string | null | undefined;
  /** The form field that named it, for a refusal to point at. */
  readonly field?: string;
}

/**
 * The type a card is being made or changed to, insisted upon being usable.
 *
 * Scoped to the project, which is what stops a valid-looking id from somebody
 * else's project being accepted. A retired type is refused rather than not
 * found: it is on the screen, on the cards that still are one.
 */
export async function loadUsableCardType(
  database: Reader,
  wanted: UsableCardTypeRequest,
): Promise<UsableCardType> {
  let query = database
    .selectFrom('cardType')
    .select(['id', 'name', 'prefix', 'retiredAt'])
    .where('projectId', '=', wanted.projectId);

  query =
    wanted.cardTypeId === null || wanted.cardTypeId === undefined
      ? query.where('isDefault', '=', true)
      : query.where('id', '=', wanted.cardTypeId);

  const type = await query.executeTakeFirst();

  if (type === undefined) {
    throw new CardTypeNotFoundError();
  }

  if (type.retiredAt !== null) {
    throw new RetiredCardTypeError(type.name, wanted.field);
  }

  return { id: type.id, name: type.name, prefix: type.prefix };
}

/** A type the caller may reshape, with what a change to it needs to check. */
export interface WritableCardType {
  readonly accountId: string;
  readonly projectId: string;
  readonly cardTypeId: string;
  readonly name: string;
  readonly isDefault: boolean;
  readonly retiredAt: Date | null;
}

/**
 * Loads a card type whose project the caller may write to.
 *
 * Its project is checked as a card's is, through the same loader, so a type is
 * reached exactly where its cards are. A type on a project the caller cannot
 * reach is not found, the way the project itself would not be.
 */
export async function loadWritableCardType(
  access: CardAccessRequest,
  cardTypeId: string,
): Promise<WritableCardType> {
  const type = await access.database
    .selectFrom('cardType')
    .select(['id', 'projectId', 'name', 'isDefault', 'retiredAt'])
    .where('id', '=', cardTypeId)
    .where('accountId', '=', access.actor.accountId)
    .executeTakeFirst();

  if (type === undefined) {
    throw new CardTypeNotFoundError();
  }

  const project = await loadWritableProject(access, type.projectId).catch((error: unknown) => {
    throw error instanceof ProjectNotFoundError ? new CardTypeNotFoundError() : error;
  });

  return {
    accountId: project.accountId,
    projectId: project.projectId,
    cardTypeId: type.id,
    name: type.name,
    isDefault: type.isDefault,
    retiredAt: type.retiredAt,
  };
}

/** What an issue arriving from a repository needs to know of the project's types. */
export interface CardTypeForIssueRow {
  readonly id: string;
  readonly prefix: string;
  readonly githubLabel: string | null;
  readonly isDefault: boolean;
  readonly retired: boolean;
}

/**
 * Every one of a project's types, in its order, read once per sync.
 *
 * Retired ones included: the rule that picks among them is the one that knows
 * to pass them over, and is tested to.
 */
export async function readCardTypesForIssues(
  database: Reader,
  projectId: string,
): Promise<CardTypeForIssueRow[]> {
  const rows = await database
    .selectFrom('cardType')
    .select(['id', 'prefix', 'githubLabel', 'isDefault', 'retiredAt'])
    .where('projectId', '=', projectId)
    .orderBy('position')
    .orderBy('createdAt')
    .execute();

  return rows.map((row) => ({
    id: row.id,
    prefix: row.prefix,
    githubLabel: row.githubLabel,
    isDefault: row.isDefault,
    retired: row.retiredAt !== null,
  }));
}
