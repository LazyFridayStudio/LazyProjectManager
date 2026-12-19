import {
  isEveryPartDone,
  webhookReachesPlatform,
  type MessageFacts,
  type PostPart,
  type PostPlatform,
  type WebhookEvent,
  type WebhookKind,
  type WebhookRuleFilters,
  type WebhookTarget,
} from '@lpm/shared';

/**
 * Something that happened to a card, as a webhook rule is matched against it
 * and a message is written about it.
 *
 * Read once per domain event, and then asked about by every rule of every
 * webhook the project has, so nothing here touches the database.
 */
export interface CardHappening {
  readonly event: WebhookEvent;
  readonly occurredAt: Date;
  readonly project: { readonly id: string; readonly name: string; readonly slug: string };
  readonly board: { readonly id: string; readonly name: string };
  /** How many boards the project uses, so a board's name is only said when it tells somebody something. */
  readonly boardCount: number;
  readonly card: {
    readonly id: string;
    readonly key: string;
    readonly title: string;
    readonly typeId: string;
    readonly typeName: string;
    readonly priority: string | null;
    /** The card in LPM, or null on a server that does not know its own address. */
    readonly url: string | null;
    readonly createdAt: Date;
    readonly closedAt: Date | null;
    readonly reporterName: string | null;
  };
  /** Where a moved card came from. Null for every other event. */
  readonly fromList: { readonly id: string; readonly name: string } | null;
  /** Where a moved card went, the list a card was made in, or the one it was finished on. */
  readonly toList: { readonly id: string; readonly name: string } | null;
  readonly actorName: string;
  /** The fields an edit changed. Empty for every other event. */
  readonly changes: readonly string[];
}

/** A rule, as much of it as deciding whether it is about a happening needs. */
export interface RuleToMatch {
  readonly event: WebhookEvent;
  readonly filters: WebhookRuleFilters;
}

/**
 * Whether a rule is about this happening.
 *
 * Every filter has to agree, and one that is null agrees with anything. Lists
 * are compared by name, trimmed and ignoring case, so one rule covers every
 * board whose lists are called the same.
 */
export function ruleMatches(rule: RuleToMatch, happening: CardHappening): boolean {
  const { filters } = rule;

  return (
    rule.event === happening.event &&
    allows(filters.boardIds, happening.board.id) &&
    allows(filters.cardTypeIds, happening.card.typeId) &&
    namesList(filters.fromLists, happening.fromList) &&
    namesList(filters.toLists, happening.toList) &&
    (filters.fields === null || filters.fields.some((field) => happening.changes.includes(field)))
  );
}

function allows(chosen: readonly string[] | null, value: string): boolean {
  return chosen === null || chosen.includes(value);
}

function namesList(
  chosen: readonly string[] | null,
  list: { readonly name: string } | null,
): boolean {
  if (chosen === null) {
    return true;
  }

  const name = list?.name.trim().toLowerCase();

  return name !== undefined && chosen.some((wanted) => wanted.trim().toLowerCase() === name);
}

/** A post a card answers, as a delivery can be aimed at it. */
export interface LinkedPost {
  readonly platform: PostPlatform;
  readonly space: string;
  readonly channelId: string | null;
  readonly threadId: string;
  readonly url: string;
}

/** The webhook a message would go through, as much as choosing where it goes needs. */
export interface Sender {
  readonly kind: WebhookKind;
  /** The Discord server the webhook is in, when Discord said. */
  readonly guildId: string | null;
  /** The channel it posts in: Discord says, and Slack is told. */
  readonly channelId: string | null;
}

export type DeliveryTarget =
  { readonly kind: 'channel' } | { readonly kind: 'post'; readonly post: LinkedPost };

/**
 * Where a rule's message goes for one card.
 *
 * A post is only a target when the webhook can reply in it. A Discord webhook
 * replies in Discord posts on its own server. A Slack webhook only ever posts in
 * the one channel it was made for — Slack will not let it choose another — so
 * it replies only in threads in that channel, and only once it has been told
 * which channel that is. A JSON webhook is sent every post.
 */
export function chooseTargets(
  target: WebhookTarget,
  sender: Sender,
  posts: readonly LinkedPost[],
): DeliveryTarget[] {
  const channel: DeliveryTarget = { kind: 'channel' };

  if (target === 'channel') {
    return [channel];
  }

  const reachable = posts
    .filter((post) => canReply(sender, post))
    .map((post): DeliveryTarget => ({ kind: 'post', post }));

  if (target === 'posts') {
    return reachable;
  }

  return reachable.length > 0 ? reachable : [channel];
}

function canReply(sender: Sender, post: LinkedPost): boolean {
  if (!webhookReachesPlatform(sender.kind, post.platform)) {
    return false;
  }

  if (sender.kind === 'discord') {
    return sender.guildId === null || sender.guildId === post.space;
  }

  if (sender.kind === 'slack') {
    return sender.channelId !== null && sender.channelId === post.channelId;
  }

  return true;
}

/**
 * Whether a message also closes the post it goes to.
 *
 * Only a Discord forum post, only for a rule that asks, and only when
 * everything the post asked for is done — judged from the same parts the
 * message counts, so the post closes exactly when its message says it is all
 * done, and a card finished a moment later is still to do in this one.
 */
export function closesThePost(request: {
  readonly kind: WebhookKind;
  readonly closePost: boolean;
  readonly target: DeliveryTarget;
  readonly parts: readonly PostPart[] | null;
}): boolean {
  const { kind, closePost, target, parts } = request;

  return (
    closePost &&
    kind === 'discord' &&
    target.kind === 'post' &&
    target.post.platform === 'discord' &&
    parts !== null &&
    parts.length > 0 &&
    isEveryPartDone(parts)
  );
}

/** What a message can say, from the happening and, for a post, how its cards stand. */
export function describeHappening(
  happening: CardHappening,
  parts: readonly PostPart[] | null,
): MessageFacts {
  const { card } = happening;

  return {
    card: {
      key: card.key,
      title: card.title,
      type: card.typeName,
      priority: card.priority,
      url: card.url,
      createdAt: card.createdAt.toISOString(),
      reporter: card.reporterName,
    },
    board: { name: happening.board.name, namesBoards: happening.boardCount > 1 },
    list: { from: happening.fromList?.name ?? null, to: happening.toList?.name ?? null },
    actor: { name: happening.actorName },
    project: { name: happening.project.name },
    changes: happening.changes,
    parts,
  };
}

export interface BodyRequest {
  readonly kind: WebhookKind;
  readonly text: string;
  readonly happening: CardHappening;
  readonly target: DeliveryTarget;
  readonly parts: readonly PostPart[] | null;
}

/**
 * Exactly what is sent, decided when the card changed.
 *
 * Discord gets its message with every mention switched off, so nothing in a
 * title can ping anybody; the post it replies in goes on the address instead.
 * Slack gets its text, the thread to reply in, and no unfurled previews. A
 * JSON webhook gets the whole happening, with the same text beside it for a
 * receiver that only wants to pass a sentence on.
 */
export function buildBody(request: BodyRequest): Record<string, unknown> {
  const { kind, text, target } = request;

  if (kind === 'discord') {
    return { content: text, allowed_mentions: { parse: [] } };
  }

  if (kind === 'slack') {
    return {
      text,
      ...(target.kind === 'post' ? { thread_ts: target.post.threadId } : {}),
      unfurl_links: false,
      unfurl_media: false,
    };
  }

  return buildJsonEvent(request);
}

function buildJsonEvent({ text, happening, target, parts }: BodyRequest): Record<string, unknown> {
  const { card } = happening;

  return {
    event: happening.event,
    occurredAt: happening.occurredAt.toISOString(),
    project: happening.project,
    board: happening.board,
    card: {
      id: card.id,
      key: card.key,
      title: card.title,
      type: card.typeName,
      priority: card.priority,
      url: card.url,
      createdAt: card.createdAt.toISOString(),
      closedAt: card.closedAt?.toISOString() ?? null,
      reporter: card.reporterName,
    },
    list: { from: happening.fromList, to: happening.toList },
    actor: { name: happening.actorName },
    changes: happening.changes,
    post: target.kind === 'post' ? { url: target.post.url, platform: target.post.platform } : null,
    parts:
      parts === null
        ? null
        : {
            done: parts.filter((part) => part.done).length,
            total: parts.length,
            cards: parts.map((part) => ({
              title: part.title,
              board: part.boardName,
              done: part.done,
            })),
          },
    text,
  };
}
