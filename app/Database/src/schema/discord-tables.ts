import type { ColumnType, Generated } from 'kysely';

/**
 * Table types for the Discord posts a card answers, and telling them it is done.
 *
 * As in the other schema files, columns are camelCase here and the
 * `CamelCasePlugin` renders them snake_case in SQL.
 */

type CreatedAt = ColumnType<Date, Date | undefined, never>;

/** One Discord post a card answers. */
export interface CardDiscordPostTable {
  id: Generated<string>;
  accountId: string;
  cardId: string;
  guildId: string;
  /** The forum post, which is a thread. One card links one post once. */
  threadId: string;
  /** The link written one way, whichever way it was pasted. */
  url: string;
  linkedBy: string | null;
  createdAt: CreatedAt;
}

/** Where a project posts in Discord. One per project. */
export interface DiscordWebhookTable {
  id: Generated<string>;
  accountId: string;
  projectId: string;
  /**
   * Encrypted at rest, and never read back out to anybody.
   *
   * The token in it is all anybody needs to post as the webhook, and posting
   * needs it whole, so a hash would be no use.
   */
  webhookUrlEnc: string;
  /** What the webhook was called when it was connected, which is what is shown. */
  name: string;
  channelId: string;
  guildId: string | null;
  connectedBy: string | null;
  connectedAt: CreatedAt;
  lastPostedAt: Date | null;
  /**
   * The last message that could not go, and why, in words a person can act on.
   *
   * All three cleared by the next one that goes. `failedPostUrl` is the post it
   * was for, or null when the webhook itself was refused.
   */
  failedAt: Date | null;
  failure: string | null;
  failedPostUrl: string | null;
}

export type DiscordDeliveryState = 'pending' | 'sent' | 'failed';

/**
 * One message to one post, written when a card is finished and sent after.
 *
 * Unique on the event and the thread, so the same finish never posts twice in
 * the same post however often the worker comes round to it.
 */
export interface DiscordDeliveryTable {
  id: Generated<string>;
  accountId: string;
  projectId: string;
  /** Null once the card has gone; it was still finished. */
  cardId: string | null;
  domainEventId: string;
  threadId: string;
  postUrl: string;
  /** The words, decided when the card was finished. */
  content: string;
  state: ColumnType<DiscordDeliveryState, DiscordDeliveryState | undefined, DiscordDeliveryState>;
  /** Tries that failed and may be tried again. A 429 is a wait, not a try. */
  attempts: Generated<number>;
  nextAttemptAt: Generated<Date>;
  sentAt: Date | null;
  failure: string | null;
  createdAt: CreatedAt;
}
