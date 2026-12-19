import type { Database } from '@lpm/database';
import {
  renderMessage,
  webhookRuleFiltersSchema,
  type PostPart,
  type WebhookEvent,
  type WebhookKind,
  type WebhookRuleFilters,
  type WebhookTarget,
} from '@lpm/shared';

import {
  buildBody,
  chooseTargets,
  closesThePost,
  describeHappening,
  ruleMatches,
  type CardHappening,
  type DeliveryTarget,
  type LinkedPost,
} from '../../../domain/index.js';
import { readHappening, webhookEventFor, type CardEvent } from './read-happening.js';

export interface Planning {
  /** Where LPM is, for a link to the card, or null on a server not told. */
  readonly baseUrl: string | null;
}

interface RuleRow {
  readonly webhookId: string;
  readonly kind: WebhookKind;
  readonly guildId: string | null;
  readonly channelId: string | null;
  readonly ruleId: string;
  readonly filters: WebhookRuleFilters;
  readonly target: WebhookTarget;
  readonly template: string | null;
  readonly closePost: boolean;
}

/**
 * Writes down what each webhook should be told about something that happened
 * to a card, and where.
 *
 * Only writes it. Sending is the worker's next step, `sendDueWebhookDeliveries`,
 * because the drain marks an event done whether or not its consumers managed,
 * so a consumer that called a platform itself would have one try and no way to
 * wait out a 429. A row per message, unique on the event, the webhook, the rule
 * and where it goes, is what lets a send be retried, and what stops an event
 * being told twice when it is drained again after a crash.
 *
 * The words are decided now rather than when they are sent, so a message held
 * up by a platform still says what was true when the card changed. So is
 * whether it closes its post, from the same count of the post's cards, so a
 * post closes exactly when its message says everything in it is done.
 *
 * Nothing is read about the card at all for a project with no webhook switched
 * on with a rule for this kind of event, which is nearly every event.
 */
export async function planWebhookDeliveries(
  database: Database,
  event: CardEvent,
  planning: Planning,
): Promise<number> {
  const webhookEvent = webhookEventFor(event.name);
  const { projectId } = event.payload;

  if (webhookEvent === null || typeof projectId !== 'string') {
    return 0;
  }

  const rules = await readRules(database, {
    projectId,
    accountId: event.accountId,
    webhookEvent,
    occurredAt: event.occurredAt,
  });

  if (rules.length === 0) {
    return 0;
  }

  const happening = await readHappening(database, {
    event,
    webhookEvent,
    projectId,
    baseUrl: planning.baseUrl,
  });

  if (happening === null) {
    return 0;
  }

  const matching = rules.filter((rule) => ruleMatches({ event: webhookEvent, ...rule }, happening));
  const posts = matching.some((rule) => rule.target !== 'channel')
    ? await readPosts(database, happening.card.id)
    : [];
  const parts = readPartsOnce(database, happening);
  let planned = 0;

  for (const rule of matching) {
    const targets = chooseTargets(rule.target, rule, posts);

    for (const target of targets) {
      planned += await writeDelivery(database, { event, happening, rule, target, parts });
    }
  }

  return planned;
}

/**
 * The rules switched on for this kind of event that were there when it happened.
 *
 * A rule hears what happens after it is made and nothing from before. The
 * worker reads events in the order they happened, whenever it gets to them, and
 * the rules it finds are today's. A worker that was not running for six weeks
 * comes back to six weeks of events, and without this a rule made this morning
 * would tell a channel about every card made or finished in all that time, as
 * if it were news. Both times are the database's own clock, so they compare.
 */
async function readRules(
  database: Database,
  request: { projectId: string; accountId: string; webhookEvent: WebhookEvent; occurredAt: Date },
): Promise<RuleRow[]> {
  const rows = await database
    .selectFrom('webhookRule')
    .innerJoin('webhook', 'webhook.id', 'webhookRule.webhookId')
    .select([
      'webhook.id as webhookId',
      'webhook.kind',
      'webhook.guildId',
      'webhook.channelId',
      'webhookRule.id as ruleId',
      'webhookRule.filters',
      'webhookRule.target',
      'webhookRule.template',
      'webhookRule.closePost',
    ])
    .where('webhook.projectId', '=', request.projectId)
    .where('webhook.accountId', '=', request.accountId)
    .where('webhook.enabled', '=', true)
    .where('webhookRule.enabled', '=', true)
    .where('webhookRule.event', '=', request.webhookEvent)
    .where('webhookRule.createdAt', '<=', request.occurredAt)
    .orderBy('webhook.createdAt')
    .orderBy('webhookRule.position')
    .execute();

  return rows.map((row) => ({ ...row, filters: webhookRuleFiltersSchema.parse(row.filters) }));
}

async function readPosts(database: Database, cardId: string): Promise<LinkedPost[]> {
  return database
    .selectFrom('cardPost')
    .select(['platform', 'space', 'channelId', 'threadId', 'url'])
    .where('cardId', '=', cardId)
    .orderBy('createdAt')
    .orderBy('id')
    .execute();
}

/** The cards linked to a post, by its URL. */
type PartsReader = (url: string) => Promise<PostPart[]>;

interface DeliveryWrite {
  readonly event: CardEvent;
  readonly happening: CardHappening;
  readonly rule: RuleRow;
  readonly target: DeliveryTarget;
  readonly parts: PartsReader;
}

async function writeDelivery(database: Database, write: DeliveryWrite): Promise<number> {
  const { event, happening, rule, target } = write;
  const parts = target.kind === 'post' ? await write.parts(target.post.url) : null;
  const text = renderMessage({
    template: rule.template,
    event: happening.event,
    kind: rule.kind,
    facts: describeHappening(happening, parts),
  });
  const body = buildBody({ kind: rule.kind, text, happening, target, parts });

  const written = await database
    .insertInto('webhookDelivery')
    .values({
      accountId: event.accountId,
      projectId: happening.project.id,
      webhookId: rule.webhookId,
      ruleId: rule.ruleId,
      cardId: happening.card.id,
      domainEventId: event.id,
      event: happening.event,
      target: target.kind === 'post' ? target.post.url : 'channel',
      // Discord takes the post on the address; Slack's thread is in the body.
      threadId: target.kind === 'post' && rule.kind === 'discord' ? target.post.threadId : null,
      body: JSON.stringify(body),
      closePost: closesThePost({ kind: rule.kind, closePost: rule.closePost, target, parts }),
    })
    .onConflict((conflict) =>
      conflict.columns(['domainEventId', 'webhookId', 'ruleId', 'target']).doNothing(),
    )
    .returning('id')
    .executeTakeFirst();

  return written === undefined ? 0 : 1;
}

/**
 * How the cards a post is about stand, read once per post however many rules
 * send to it.
 *
 * Every card in the project linked to the same post, on any board, in the
 * order the boards show them. A card in the bin is not here: binning a card
 * takes its rows out, its links with them. Done is judged as at the moment
 * being reported — for a finish, the moment the card was finished — so a card
 * finished after it is still to do in this message, and says so in its own.
 */
function readPartsOnce(database: Database, happening: CardHappening): PartsReader {
  const known = new Map<string, Promise<PostPart[]>>();

  return (url) => {
    const asked = known.get(url) ?? readParts(database, { happening, url });

    known.set(url, asked);

    return asked;
  };
}

async function readParts(
  database: Database,
  request: { happening: CardHappening; url: string },
): Promise<PostPart[]> {
  const { happening, url } = request;
  const rows = await database
    .selectFrom('cardPost')
    .innerJoin('card', 'card.id', 'cardPost.cardId')
    .innerJoin('list', 'list.id', 'card.listId')
    .innerJoin('board', 'board.id', 'list.boardId')
    .select(['card.title', 'card.closedAt', 'board.name as boardName'])
    .where('cardPost.url', '=', url)
    .where('card.projectId', '=', happening.project.id)
    .orderBy('board.position')
    .orderBy('list.position')
    .orderBy('card.position')
    .execute();

  const asOf = (
    happening.event === 'card.finished' && happening.card.closedAt !== null
      ? happening.card.closedAt
      : happening.occurredAt
  ).getTime();

  return rows.map((row) => ({
    title: row.title,
    boardName: row.boardName,
    done: row.closedAt !== null && row.closedAt.getTime() <= asOf,
  }));
}
