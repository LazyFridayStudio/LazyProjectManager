import type { MetricFigures } from '@lpm/shared';

/**
 * What Steam says about Workshop items, read into figures.
 *
 * Pure, so every shape Steam answers in is a test rather than something found
 * out on a live install: an item it knows, one it does not, one that has gone
 * private, and the fields only a request with a key is given.
 *
 * Two endpoints answer in the same shape. The keyless
 * `ISteamRemoteStorage/GetPublishedFileDetails` says subscribers, favourites and
 * visitors; the keyed `IPublishedFileService/GetDetails` says those and adds
 * votes, a comment count and the awards an item was given. Which one asked is
 * what decides whether a missing vote count means "none" or "not asked".
 */

/** One item, as far as a tile needs it. */
export interface WorkshopItem {
  readonly title: string;
  readonly pictureUrl: string | null;
  readonly figures: MetricFigures;
}

/**
 * Each item asked about, and what Steam said: the item, or null for one it
 * would not show — unknown, deleted, private or banned.
 */
export type WorkshopAnswer = ReadonlyMap<string, WorkshopItem | null>;

/** Steam's `result` for an item it answered about. Anything else is an item it would not show. */
const STEAM_OK = 1;

interface ReadRequest {
  /** The parsed body. */
  readonly body: unknown;
  /** The ids that were asked about. An id Steam left out of its answer is one it would not show. */
  readonly asked: readonly string[];
  /** Whether the request carried a key, and so asked for votes, comments and awards. */
  readonly keyed: boolean;
}

/**
 * Reads an answer, or returns null when it is not one at all — a page of HTML
 * from something in between, or JSON in a shape Steam does not send. That is
 * Steam being unreachable rather than every item being gone, and the caller
 * keeps the figures it had.
 */
export function readWorkshopAnswer(request: ReadRequest): WorkshopAnswer | null {
  const details = detailsOf(request.body);

  if (details === null) {
    return null;
  }

  const byId = new Map<string, WorkshopItem | null>(request.asked.map((id) => [id, null]));

  for (const detail of details) {
    const id = textOf(detail.publishedfileid);

    if (id !== null && byId.has(id)) {
      byId.set(id, readItem(detail, request.keyed));
    }
  }

  return byId;
}

function detailsOf(body: unknown): readonly Record<string, unknown>[] | null {
  if (!isRecord(body) || !isRecord(body.response)) {
    return null;
  }

  const details = body.response.publishedfiledetails;

  // An empty answer to a question about nothing can leave the list out, and
  // that is still an answer.
  if (details === undefined) {
    return [];
  }

  return Array.isArray(details) ? details.filter(isRecord) : null;
}

function readItem(detail: Record<string, unknown>, keyed: boolean): WorkshopItem | null {
  if (detail.result !== STEAM_OK || detail.banned === true || detail.banned === 1) {
    return null;
  }

  const title = textOf(detail.title);

  // An item Steam answered about with no title is one it is not really showing.
  if (title === null) {
    return null;
  }

  return {
    title,
    pictureUrl: readPicture(detail.preview_url),
    figures: { ...readOpenFigures(detail), ...(keyed ? readKeyedFigures(detail) : {}) },
  };
}

/** What Steam tells anybody who asks. */
function readOpenFigures(detail: Record<string, unknown>): MetricFigures {
  return withoutMissing({
    subscribers: countOf(detail.subscriptions),
    lifetimeSubscribers: countOf(detail.lifetime_subscriptions),
    favourites: countOf(detail.favorited),
    lifetimeFavourites: countOf(detail.lifetime_favorited),
    visitors: countOf(detail.views),
  });
}

/**
 * What Steam only tells a request with a key.
 *
 * Awards are the reactions an item was given, added up. The keyed request asks
 * for them, so an item with none simply has no list — and that is nought, not
 * a figure Steam did not say. Votes and comments are left out when absent: an
 * item whose votes are hidden has some, and nought would be a claim.
 */
function readKeyedFigures(detail: Record<string, unknown>): MetricFigures {
  const votes = isRecord(detail.vote_data) ? detail.vote_data : {};
  const reactions = Array.isArray(detail.reactions) ? detail.reactions.filter(isRecord) : [];

  return withoutMissing({
    likes: countOf(votes.votes_up),
    dislikes: countOf(votes.votes_down),
    comments: countOf(detail.num_comments_public),
    awards: reactions.reduce((total, reaction) => total + (countOf(reaction.count) ?? 0), 0),
  });
}

/** Only an https picture, so a tile never asks a browser to load something insecure. */
function readPicture(value: unknown): string | null {
  const url = textOf(value);

  return url?.startsWith('https://') ? url : null;
}

/** A whole, non-negative number, however Steam wrote it: some come as text. */
function countOf(value: unknown): number | undefined {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;

  return typeof number === 'number' && Number.isSafeInteger(number) && number >= 0
    ? number
    : undefined;
}

function textOf(value: unknown): string | null {
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    return String(value);
  }

  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function withoutMissing(figures: Record<string, number | undefined>): MetricFigures {
  return Object.fromEntries(
    Object.entries(figures).filter((entry): entry is [string, number] => entry[1] !== undefined),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
