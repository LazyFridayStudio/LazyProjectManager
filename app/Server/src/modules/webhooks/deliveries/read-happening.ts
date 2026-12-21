import type { Database } from '@lpm/database';
import type { WebhookEvent } from '@lpm/shared';

import type { CardHappening } from '../../../domain/index.js';

/** A domain event, as much of it as reading what happened needs. */
export interface CardEvent {
  readonly id: string;
  readonly accountId: string;
  /** The card. */
  readonly aggregateId: string;
  readonly name: string;
  readonly payload: Record<string, unknown>;
  readonly actorId: string | null;
  readonly occurredAt: Date;
}

/**
 * The board's events a webhook can be told about, and what each is called on
 * a rule. A card sent to another board has moved list as surely as one dragged
 * across its own.
 */
const WEBHOOK_EVENTS: Readonly<Record<string, WebhookEvent>> = {
  'board.cardCreated': 'card.created',
  'board.cardMoved': 'card.moved',
  'board.cardChangedBoard': 'card.moved',
  'board.cardFinished': 'card.finished',
  'board.cardUpdated': 'card.updated',
};

/** What a domain event is called on a rule, or null for one no rule is about. */
export function webhookEventFor(name: string): WebhookEvent | null {
  return WEBHOOK_EVENTS[name] ?? null;
}

/** Who a forge is, as a message names it. */
const FORGE_NAMES: Readonly<Record<string, string>> = {
  github: 'GitHub',
  gitlab: 'GitLab',
};

export interface HappeningRequest {
  readonly event: CardEvent;
  readonly webhookEvent: WebhookEvent;
  readonly projectId: string;
  /** Where LPM is, for a link to the card, or null on a server not told. */
  readonly baseUrl: string | null;
}

interface CardRow {
  readonly id: string;
  readonly cardKey: string;
  readonly title: string;
  readonly cardTypeId: string;
  readonly typeName: string;
  readonly priority: string | null;
  readonly createdAt: Date;
  readonly closedAt: Date | null;
  readonly reporterName: string | null;
  readonly listId: string;
  readonly listName: string;
  readonly boardId: string;
  readonly boardName: string;
  readonly projectName: string;
  readonly projectSlug: string;
}

/**
 * Reads what happened to a card, as rules are matched against it.
 *
 * Null when there is nothing to tell: a card gone to the bin since, an event
 * that is not what it looks like, or one that would only be noise. A card
 * reordered within its list has not moved list. A card that arrived from a
 * forge already closed is history, not news. An edit that changed nothing has
 * no fields to name. A finish taken back since, or finished again since, is not
 * the card this event finished: the second finish has its own event.
 */
export async function readHappening(
  database: Database,
  request: HappeningRequest,
): Promise<CardHappening | null> {
  const { event, webhookEvent, projectId } = request;
  const card = await readCard(database, { cardId: event.aggregateId, projectId, event });

  if (card === null || isNoise(webhookEvent, event.payload, card)) {
    return null;
  }

  const lists = await readLists(database, { webhookEvent, payload: event.payload, card });

  return {
    event: webhookEvent,
    occurredAt: event.occurredAt,
    project: { id: projectId, name: card.projectName, slug: card.projectSlug },
    board: lists.board,
    boardCount: await countBoards(database, projectId),
    card: {
      id: card.id,
      key: card.cardKey,
      title: card.title,
      typeId: card.cardTypeId,
      typeName: card.typeName,
      priority: card.priority,
      url:
        request.baseUrl === null
          ? null
          : `${request.baseUrl}/p/${card.projectSlug}/tasks?board=${card.boardId}&card=${card.id}`,
      createdAt: card.createdAt,
      closedAt: card.closedAt,
      reporterName: card.reporterName,
    },
    fromList: lists.from,
    toList: lists.to,
    actorName: await readActorName(database, event),
    changes: webhookEvent === 'card.updated' ? readChanges(event.payload) : [],
  };
}

async function readCard(
  database: Database,
  request: { cardId: string; projectId: string; event: CardEvent },
): Promise<CardRow | null> {
  const card = await database
    .selectFrom('card')
    .innerJoin('list', 'list.id', 'card.listId')
    .innerJoin('board', 'board.id', 'list.boardId')
    .innerJoin('project', 'project.id', 'card.projectId')
    .innerJoin('cardType', 'cardType.id', 'card.cardTypeId')
    .leftJoin('appUser as reporter', 'reporter.id', 'card.reporterId')
    .select([
      'card.id',
      'card.cardKey',
      'card.title',
      'card.cardTypeId',
      'cardType.name as typeName',
      'card.priority',
      'card.createdAt',
      'card.closedAt',
      'reporter.displayName as reporterName',
      'list.id as listId',
      'list.name as listName',
      'board.id as boardId',
      'board.name as boardName',
      'project.name as projectName',
      'project.slug as projectSlug',
    ])
    .where('card.id', '=', request.cardId)
    .where('card.projectId', '=', request.projectId)
    .where('card.accountId', '=', request.event.accountId)
    .executeTakeFirst();

  return card ?? null;
}

function isNoise(
  webhookEvent: WebhookEvent,
  payload: Record<string, unknown>,
  card: CardRow,
): boolean {
  if (webhookEvent === 'card.created') {
    return payload.closed === true;
  }

  if (webhookEvent === 'card.moved') {
    return payload.fromListId === payload.toListId;
  }

  if (webhookEvent === 'card.finished') {
    const { closedAt } = payload;

    return typeof closedAt !== 'string' || card.closedAt?.getTime() !== Date.parse(closedAt);
  }

  return readChanges(payload).length === 0;
}

interface NamedList {
  readonly id: string;
  readonly name: string;
}

interface Lists {
  readonly board: { readonly id: string; readonly name: string };
  readonly from: NamedList | null;
  readonly to: NamedList | null;
}

/**
 * The lists a message names, and the board it is about.
 *
 * A move names the lists it was between, as they are called now; a list since
 * removed is said as gone rather than dropping the message. A new card names
 * the list it was made in, and a closed one the list it closed in. Anything
 * else names where the card is.
 */
async function readLists(
  database: Database,
  request: { webhookEvent: WebhookEvent; payload: Record<string, unknown>; card: CardRow },
): Promise<Lists> {
  const { webhookEvent, payload, card } = request;
  const here = {
    board: { id: card.boardId, name: card.boardName },
    from: null,
    to: { id: card.listId, name: card.listName },
  };

  // A card closing names the list it closed in, which a rule can be about:
  // Done and not Won't do. One closed before the event said so is read where
  // the card is.
  if (
    webhookEvent !== 'card.moved' &&
    webhookEvent !== 'card.created' &&
    webhookEvent !== 'card.finished'
  ) {
    return here;
  }

  const toListId = webhookEvent === 'card.moved' ? payload.toListId : payload.listId;
  const fromListId = webhookEvent === 'card.moved' ? payload.fromListId : null;
  const ids = [toListId, fromListId].filter((id): id is string => typeof id === 'string');

  if (ids.length === 0) {
    return here;
  }

  const rows = await database
    .selectFrom('list')
    .innerJoin('board', 'board.id', 'list.boardId')
    .select(['list.id', 'list.name', 'board.id as boardId', 'board.name as boardName'])
    .where('list.id', 'in', ids)
    .execute();
  const named = (id: unknown): NamedList | null => {
    if (typeof id !== 'string') {
      return null;
    }

    const row = rows.find((candidate) => candidate.id === id);

    return { id, name: row?.name ?? 'a list since removed' };
  };
  const to = rows.find((row) => row.id === toListId);

  return {
    board: to === undefined ? here.board : { id: to.boardId, name: to.boardName },
    from: named(fromListId),
    to: named(toListId) ?? here.to,
  };
}

/** The fields an edit changed, as its event names them. */
function readChanges(payload: Record<string, unknown>): string[] {
  const { changedFields } = payload;

  return Array.isArray(changedFields)
    ? changedFields.filter((field): field is string => typeof field === 'string')
    : [];
}

/**
 * Who did it: the forge, when the change came from an issue, otherwise the
 * person, otherwise LPM itself.
 */
async function readActorName(database: Database, event: CardEvent): Promise<string> {
  const { source } = event.payload;

  if (typeof source === 'string' && source !== 'hand') {
    return FORGE_NAMES[source] ?? source;
  }

  if (event.actorId === null) {
    return 'LPM';
  }

  const actor = await database
    .selectFrom('appUser')
    .select('displayName')
    .where('id', '=', event.actorId)
    .executeTakeFirst();

  return actor?.displayName ?? 'LPM';
}

/** The boards in use, because a board's name only tells somebody something when there are two. */
async function countBoards(database: Database, projectId: string): Promise<number> {
  const counted = await database
    .selectFrom('board')
    .select((builder) => builder.fn.countAll<string>().as('total'))
    .where('projectId', '=', projectId)
    .where('archivedAt', 'is', null)
    .executeTakeFirst();

  return Number(counted?.total ?? 0);
}
