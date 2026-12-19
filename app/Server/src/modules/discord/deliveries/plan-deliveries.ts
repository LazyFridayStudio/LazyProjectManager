import type { Database } from '@lpm/database';

import { writeFinishedMessage, type PostPart } from '../../../domain/index.js';

/** The event that says a card was finished, as much of it as planning needs. */
export interface FinishedEvent {
  readonly id: string;
  readonly accountId: string;
  /** The card. */
  readonly aggregateId: string;
  readonly payload: Record<string, unknown>;
}

interface FinishedCard {
  readonly id: string;
  readonly projectId: string;
  readonly title: string;
  readonly boardName: string;
  readonly closedAt: Date;
}

/**
 * Writes down what each Discord post a finished card answers should be told.
 *
 * Only writes it. Sending is the worker's next step, `sendDueDiscordPosts`,
 * because the drain marks an event done whether or not its consumers managed,
 * so a consumer that called Discord itself would have one try and no way to
 * wait out a 429. A row per post, unique on the event and the post, is what
 * lets a send be retried, and what stops this event being told twice when it
 * is drained again after a crash.
 *
 * The words are decided now rather than when they are sent, so a message held
 * up by Discord still says what was true when the card was finished.
 *
 * Nothing is written for a project with no webhook, for a card with no posts,
 * or for a card that is no longer the card this event finished: one taken back
 * out since has nothing to report, and one finished again since has an event of
 * its own.
 */
export async function planDiscordDeliveries(
  database: Database,
  event: FinishedEvent,
): Promise<number> {
  const card = await readFinishedCard(database, event);

  if (card === null) {
    return 0;
  }

  const [posts, boardCount] = await Promise.all([
    database
      .selectFrom('cardDiscordPost')
      .select(['threadId', 'url'])
      .where('cardId', '=', card.id)
      .orderBy('createdAt')
      .execute(),
    countBoards(database, card.projectId),
  ]);

  let planned = 0;

  for (const post of posts) {
    const parts = await readPostParts(database, { card, threadId: post.threadId });
    const content = writeFinishedMessage({ finished: card, parts, namesBoards: boardCount > 1 });

    const written = await database
      .insertInto('discordDelivery')
      .values({
        accountId: event.accountId,
        projectId: card.projectId,
        cardId: card.id,
        domainEventId: event.id,
        threadId: post.threadId,
        postUrl: post.url,
        content,
      })
      .onConflict((conflict) => conflict.columns(['domainEventId', 'threadId']).doNothing())
      .returning('id')
      .executeTakeFirst();

    planned += written === undefined ? 0 : 1;
  }

  return planned;
}

/** The card, if it is still the finished card this event was about, and its project posts. */
async function readFinishedCard(
  database: Database,
  event: FinishedEvent,
): Promise<FinishedCard | null> {
  const { projectId, closedAt } = event.payload;

  if (typeof projectId !== 'string' || typeof closedAt !== 'string') {
    return null;
  }

  const card = await database
    .selectFrom('card')
    .innerJoin('list', 'list.id', 'card.listId')
    .innerJoin('board', 'board.id', 'list.boardId')
    .innerJoin('discordWebhook', 'discordWebhook.projectId', 'card.projectId')
    .select(['card.id', 'card.projectId', 'card.title', 'card.closedAt', 'board.name as boardName'])
    .where('card.id', '=', event.aggregateId)
    .where('card.projectId', '=', projectId)
    .where('card.accountId', '=', event.accountId)
    .executeTakeFirst();

  // Finished, and finished at the moment the event says. A card reopened since
  // has nothing to tell; one finished again has its own event coming.
  if (card?.closedAt?.getTime() !== Date.parse(closedAt)) {
    return null;
  }

  return { ...card, closedAt: card.closedAt };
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

/**
 * Every card in the project the post is about, on any board, in the order the
 * boards show them.
 *
 * A card in the bin is not here: binning a card takes its rows out, its links
 * with them. Done is judged as at the finish being reported, so a card finished
 * after this one is still to do in this message, and says so in its own.
 */
async function readPostParts(
  database: Database,
  request: { card: FinishedCard; threadId: string },
): Promise<PostPart[]> {
  const rows = await database
    .selectFrom('cardDiscordPost')
    .innerJoin('card', 'card.id', 'cardDiscordPost.cardId')
    .innerJoin('list', 'list.id', 'card.listId')
    .innerJoin('board', 'board.id', 'list.boardId')
    .select(['card.title', 'card.closedAt', 'board.name as boardName'])
    .where('cardDiscordPost.threadId', '=', request.threadId)
    .where('card.projectId', '=', request.card.projectId)
    .orderBy('board.position')
    .orderBy('list.position')
    .orderBy('card.position')
    .execute();

  const finishedAt = request.card.closedAt.getTime();

  return rows.map((row) => ({
    title: row.title,
    boardName: row.boardName,
    done: row.closedAt !== null && row.closedAt.getTime() <= finishedAt,
  }));
}
