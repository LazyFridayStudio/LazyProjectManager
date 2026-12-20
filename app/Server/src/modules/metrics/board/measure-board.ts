import { sql, type Database, type DatabaseTransaction } from '@lpm/database';
import {
  EVERY_BOARD,
  readingDayOf,
  type BoardSource,
  type MetricCard,
  type MetricFigures,
} from '@lpm/shared';

const MILLISECONDS_PER_DAY = 86_400_000;

/** The most cards a measure names. Enough to act on, few enough to read. */
const CARDS_NAMED = 5;

type Reader = Database | DatabaseTransaction;

export interface BoardMeasureRequest {
  readonly projectId: string;
  readonly source: BoardSource;
  /** A board's id, or `all` for every board in the project. */
  readonly scope: string;
  readonly now: Date;
}

/** What a measure read as: its figures, and the cards behind them. */
export interface BoardMeasure {
  readonly figures: MetricFigures;
  readonly cards: readonly MetricCard[];
}

/**
 * Measures a project's board as it stands.
 *
 * Every measure counts the same cards: on a list and a board still in use,
 * and not a legend, which gathers work rather than being any. Null when the
 * one board a measure covers has been archived, so the tile can say so
 * rather than show a nought nobody earned.
 */
export async function measureBoard(
  database: Reader,
  request: BoardMeasureRequest,
): Promise<BoardMeasure | null> {
  if (request.scope !== EVERY_BOARD && !(await boardInUse(database, request))) {
    return null;
  }

  return MEASURES[request.source](database, request);
}

const MEASURES: Readonly<
  Record<BoardSource, (database: Reader, request: BoardMeasureRequest) => Promise<BoardMeasure>>
> = {
  boardOpenClosed: measureOpenClosed,
  boardInProgress: async (database, request) => {
    const cards = await cardsInProgress(database, request);

    return { figures: { cardsInProgress: cards.length }, cards: cards.slice(0, CARDS_NAMED) };
  },
  boardLongestInProgress: async (database, request) => {
    const cards = await cardsInProgress(database, request);

    return {
      figures: { daysInProgress: cards[0]?.days ?? 0 },
      cards: cards.slice(0, CARDS_NAMED),
    };
  },
  boardClosedThisWeek: measureClosedThisWeek,
  boardBlocked: measureBlocked,
  boardOverdue: measureOverdue,
};

async function boardInUse(database: Reader, request: BoardMeasureRequest): Promise<boolean> {
  const board = await database
    .selectFrom('board')
    .select('id')
    .where('id', '=', request.scope)
    .where('projectId', '=', request.projectId)
    .where('archivedAt', 'is', null)
    .executeTakeFirst();

  return board !== undefined;
}

/** The cards every measure counts, joined to the list and the board they are on. */
function cardsInScope(database: Reader, request: BoardMeasureRequest) {
  const query = database
    .selectFrom('card')
    .innerJoin('list', 'list.id', 'card.listId')
    .innerJoin('board', 'board.id', 'list.boardId')
    .where('card.projectId', '=', request.projectId)
    .where('card.isLegend', '=', false)
    .where('list.archivedAt', 'is', null)
    .where('board.archivedAt', 'is', null);

  return request.scope === EVERY_BOARD ? query : query.where('board.id', '=', request.scope);
}

async function measureOpenClosed(
  database: Reader,
  request: BoardMeasureRequest,
): Promise<BoardMeasure> {
  // Raw fragments name columns snake_case: the plugin does not reach inside one.
  const row = await cardsInScope(database, request)
    .select([
      sql<string>`count(*) filter (where card.closed_at is null)`.as('open'),
      sql<string>`count(*) filter (where card.closed_at is not null)`.as('closed'),
    ])
    .executeTakeFirstOrThrow();

  return { figures: { openCards: Number(row.open), closedCards: Number(row.closed) }, cards: [] };
}

/**
 * Every open card past its board's first list, longest in progress first.
 *
 * In progress is everything between the list work arrives on and the one it
 * finishes on, since a board names its own lists and no one name means doing
 * it. A card's clock starts when it last left that first list, read from the
 * moves the board writes down; one that never sat there, made straight into a
 * later list, started when it was made.
 */
async function cardsInProgress(
  database: Reader,
  request: BoardMeasureRequest,
): Promise<MetricCard[]> {
  const open = await cardsInScope(database, request)
    .select([
      'card.id',
      'card.cardKey',
      'card.title',
      'card.listId',
      'card.createdAt',
      // The list is in use, so its board has at least this one: never null.
      sql<string>`(
        select first_list.id from list first_list
        where first_list.board_id = list.board_id and first_list.archived_at is null
        order by first_list.position, first_list.id
        limit 1
      )`.as('firstListId'),
    ])
    .where('card.closedAt', 'is', null)
    .execute();
  // Still on the first list is waiting, not in progress.
  const inProgress = open.filter((card) => card.listId !== card.firstListId);
  const started = await whenEachLeft(database, inProgress);

  return inProgress
    .map((card) => ({
      id: card.id,
      key: card.cardKey,
      title: card.title,
      days: wholeDaysBetween(started.get(card.id) ?? card.createdAt, request.now),
    }))
    .sort((first, second) => second.days - first.days || first.key.localeCompare(second.key));
}

/**
 * When each card last left its board's first list, for the cards that ever did.
 *
 * One read of the board's moves for all of them, newest first, so the first
 * move out of the first list met for a card is its latest.
 */
async function whenEachLeft(
  database: Reader,
  cards: readonly { readonly id: string; readonly firstListId: string }[],
): Promise<Map<string, Date>> {
  if (cards.length === 0) {
    return new Map();
  }

  const firstListOf = new Map(cards.map((card) => [card.id, card.firstListId]));
  const moves = await database
    .selectFrom('domainEvent')
    .select([
      'aggregateId',
      'occurredAt',
      sql<string | null>`payload->>'fromListId'`.as('fromListId'),
    ])
    .where('aggregateType', '=', 'card')
    .where('aggregateId', 'in', [...firstListOf.keys()])
    .where('name', '=', 'board.cardMoved')
    .orderBy('occurredAt', 'desc')
    .execute();
  const left = new Map<string, Date>();

  for (const move of moves) {
    if (!left.has(move.aggregateId) && move.fromListId === firstListOf.get(move.aggregateId)) {
      left.set(move.aggregateId, move.occurredAt);
    }
  }

  return left;
}

async function measureClosedThisWeek(
  database: Reader,
  request: BoardMeasureRequest,
): Promise<BoardMeasure> {
  const weekAgo = new Date(request.now.getTime() - 7 * MILLISECONDS_PER_DAY);
  const rows = await cardsInScope(database, request)
    .select(['card.id', 'card.cardKey', 'card.title', 'card.closedAt', countOfAll()])
    .where('card.closedAt', '>=', weekAgo)
    .orderBy('card.closedAt', 'desc')
    .limit(CARDS_NAMED)
    .execute();

  return {
    figures: { closedThisWeek: totalOf(rows) },
    cards: rows.map((row) => ({
      id: row.id,
      key: row.cardKey,
      title: row.title,
      days: row.closedAt === null ? null : wholeDaysBetween(row.closedAt, request.now),
    })),
  };
}

async function measureBlocked(
  database: Reader,
  request: BoardMeasureRequest,
): Promise<BoardMeasure> {
  const rows = await cardsInScope(database, request)
    .select(['card.id', 'card.cardKey', 'card.title', countOfAll()])
    .where('card.closedAt', 'is', null)
    .where('card.blocked', '=', true)
    .orderBy('card.updatedAt', 'desc')
    .limit(CARDS_NAMED)
    .execute();

  return {
    figures: { blockedCards: totalOf(rows) },
    cards: rows.map((row) => ({ id: row.id, key: row.cardKey, title: row.title, days: null })),
  };
}

/** Open cards due before today, the latest first. Today is the UTC day, as a reading's is. */
async function measureOverdue(
  database: Reader,
  request: BoardMeasureRequest,
): Promise<BoardMeasure> {
  const today = readingDayOf(request.now);
  const rows = await cardsInScope(database, request)
    .select(['card.id', 'card.cardKey', 'card.title', 'card.dueOn', countOfAll()])
    .where('card.closedAt', 'is', null)
    .where('card.dueOn', '<', today)
    .orderBy('card.dueOn')
    .limit(CARDS_NAMED)
    .execute();

  return {
    figures: { overdueCards: totalOf(rows) },
    cards: rows.map((row) => ({
      id: row.id,
      key: row.cardKey,
      title: row.title,
      days:
        row.dueOn === null
          ? null
          : wholeDaysBetween(new Date(`${row.dueOn}T00:00:00Z`), new Date(`${today}T00:00:00Z`)),
    })),
  };
}

/** Every row the query matched, carried on each of the few it returns. */
function countOfAll() {
  return sql<string>`count(*) over ()`.as('total');
}

function totalOf(rows: readonly { readonly total: string }[]): number {
  return Number(rows[0]?.total ?? 0);
}

function wholeDaysBetween(from: Date, to: Date): number {
  return Math.max(0, Math.floor((to.getTime() - from.getTime()) / MILLISECONDS_PER_DAY));
}
