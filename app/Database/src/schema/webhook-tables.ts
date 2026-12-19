import type { ColumnType, Generated, JSONColumnType } from 'kysely';

/**
 * Table types for the webhooks a project tells about its cards, and the posts a
 * card answers.
 *
 * As in the other schema files, columns are camelCase here and the
 * `CamelCasePlugin` renders them snake_case in SQL.
 */

type CreatedAt = ColumnType<Date, Date | undefined, never>;
type UpdatedAt = ColumnType<Date, Date | undefined, Date>;

/** One post a card answers: a Discord forum post or a Slack thread. */
export interface CardPostTable {
  id: Generated<string>;
  accountId: string;
  cardId: string;
  platform: 'discord' | 'slack';
  /** The Discord server, or the Slack workspace. */
  space: string;
  /** The Slack channel the thread is in; null for Discord. */
  channelId: string | null;
  /** Discord's post id, or Slack's thread `ts`. */
  threadId: string;
  /** The link written one way, whichever way it was pasted. One card links one post once. */
  url: string;
  linkedBy: string | null;
  createdAt: CreatedAt;
}

export type WebhookKindColumn = 'discord' | 'slack' | 'json';

/** Somewhere a project sends what happens to its cards. */
export interface WebhookTable {
  id: Generated<string>;
  accountId: string;
  projectId: string;
  name: string;
  kind: WebhookKindColumn;
  /** Its address, encrypted with `APP_SECRET`. Never read back out to a screen. */
  urlEnc: string;
  /** A JSON webhook's signing secret, encrypted the same way. */
  signingSecretEnc: string | null;
  /**
   * A Discord webhook's bot, which closes forum posts: its token, encrypted the
   * same way and never read back out to a screen, and the name Discord gave it.
   */
  botTokenEnc: string | null;
  botName: string | null;
  /** Where it sends, which is all the settings say about its address. */
  host: string;
  /** What Discord calls it. */
  remoteName: string | null;
  /** The channel it posts in: Discord says, and Slack is told. */
  channelId: string | null;
  guildId: string | null;
  enabled: Generated<boolean>;
  createdBy: string | null;
  createdAt: CreatedAt;
  updatedAt: UpdatedAt;
  lastSentAt: Date | null;
  failedAt: Date | null;
  failure: string | null;
  /** The post the last failure was about, or null when it was the webhook's own. */
  failedTarget: string | null;
}

/** Which of a project's cards a rule is about. Null is every one. */
export interface WebhookRuleFiltersColumn {
  readonly boardIds?: readonly string[] | null;
  readonly cardTypeIds?: readonly string[] | null;
  readonly fromLists?: readonly string[] | null;
  readonly toLists?: readonly string[] | null;
  readonly fields?: readonly string[] | null;
}

/** One thing a webhook is told about. */
export interface WebhookRuleTable {
  id: Generated<string>;
  accountId: string;
  webhookId: string;
  position: number;
  event: 'card.created' | 'card.moved' | 'card.finished' | 'card.updated';
  filters: JSONColumnType<WebhookRuleFiltersColumn>;
  target: 'channel' | 'posts' | 'postsElseChannel';
  /** Null for the event's default words. */
  template: string | null;
  enabled: Generated<boolean>;
  /** Whether a post is closed once everything in it is done. Only a finished card's posts. */
  closePost: Generated<boolean>;
  createdAt: CreatedAt;
  updatedAt: UpdatedAt;
}

export type WebhookDeliveryState = 'pending' | 'sent' | 'failed';

/**
 * One message to one place, waiting, sent, or given up on.
 *
 * One that also closes its post stays `pending` after its message goes
 * (`sentAt`) until the post is closed (`closedAt`) or closing is given up on.
 */
export interface WebhookDeliveryTable {
  id: Generated<string>;
  accountId: string;
  projectId: string;
  webhookId: string;
  ruleId: string;
  cardId: string | null;
  domainEventId: string;
  /** `card.finished` and the rest, as the receiver is told it. */
  event: string;
  /** `channel`, or the address of the post it replies in. */
  target: string;
  /** Discord's `thread_id` or Slack's `thread_ts`, for a reply. */
  threadId: string | null;
  /** Exactly what is sent. */
  body: JSONColumnType<Record<string, unknown>>;
  state: Generated<WebhookDeliveryState>;
  attempts: Generated<number>;
  nextAttemptAt: ColumnType<Date, Date | undefined, Date>;
  sentAt: Date | null;
  failure: string | null;
  /** Whether the post is closed after the message: everything in it was done when it was written. */
  closePost: Generated<boolean>;
  closedAt: Date | null;
  createdAt: CreatedAt;
}
