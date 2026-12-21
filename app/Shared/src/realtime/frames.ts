import { z } from 'zod';

/**
 * What travels over the WebSocket.
 *
 * Only ever "this went stale" — never the new data. A frame carrying the change
 * itself would be a second way to learn what a project is, and the two would
 * disagree the first time one of them was written wrong. The client refetches
 * the query it already has, through the same path it always uses.
 */

/** The families of cached answer a change can invalidate. */
export const INVALIDATION_SCOPES = [
  'board',
  'card',
  'projects',
  'assets',
  'asset',
  'metrics',
] as const;

export type InvalidationScope = (typeof INVALIDATION_SCOPES)[number];

/**
 * Sent by the client once, naming the project it is looking at.
 *
 * A socket is told what to watch rather than being sent everything the person
 * could see: one board is what a tab has open, and filtering server-side is
 * what stops a busy studio's traffic reaching a tab that would drop it anyway.
 */
export const watchFrameSchema = z.object({
  type: z.literal('watch'),
  projectId: z.string().uuid(),
});

export type WatchFrame = z.infer<typeof watchFrameSchema>;

export const invalidationFrameSchema = z.object({
  type: z.literal('invalidate'),
  projectId: z.string().uuid(),
  scopes: z.array(z.enum(INVALIDATION_SCOPES)).min(1),
  /** Present when one card in particular changed, so its panel can refetch. */
  cardId: z.string().uuid().nullable(),
});

export type InvalidationFrame = z.infer<typeof invalidationFrameSchema>;

/** Sent once a watch has been accepted, so a client knows it is listening. */
export const watchingFrameSchema = z.object({
  type: z.literal('watching'),
  projectId: z.string().uuid(),
});

export const serverFrameSchema = z.discriminatedUnion('type', [
  invalidationFrameSchema,
  watchingFrameSchema,
]);

export type ServerFrame = z.infer<typeof serverFrameSchema>;

/** The Redis channel every invalidation for one account is published on. */
export function getInvalidationChannel(accountId: string): string {
  return `lpm:invalidate:${accountId}`;
}

/**
 * Which caches a domain event makes stale.
 *
 * Named here rather than in the worker so both sides of the socket agree about
 * what a `board.cardMoved` means without the worker having to know what the
 * browser keeps.
 */
/** The asset events that change what is inside one asset and nothing around it. */
const ASSET_WORK_EVENTS = [
  'assets.tab',
  'assets.block',
  'assets.checklistItem',
  'assets.templateApplied',
] as const;

/** Events that show in an open card's panel and on no chip, count or list. */
const CARD_ONLY_EVENTS: ReadonlySet<string> = new Set(['board.commented', 'scm.linked']);
const CARD_ONLY_PREFIXES = ['board.post', 'webhooks.'] as const;

/** Whole families of events that make the same caches stale, whichever of them it is. */
const SCOPES_BY_FAMILY: readonly {
  readonly prefix: string;
  readonly scopes: readonly InvalidationScope[];
}[] = [
  { prefix: 'projects.', scopes: ['projects'] },
  // An item tracked or taken away, or a key that changes which figures it has.
  // Only the Metrics tab draws any of it. The hourly readings are not events at
  // all: the tab asks again on its own clock, and a reading an hour is not
  // something to write in the audit trail.
  { prefix: 'metrics.', scopes: ['metrics'] },
];

/** Single events that make different caches stale from the rest of their family. */
const SCOPES_BY_EVENT: ReadonlyMap<string, readonly InvalidationScope[]> = new Map([
  // A comment shows in the asset's panel and nowhere else; no tile and no count
  // in the sidebar carries one.
  ['assets.commented', ['asset']],
  // Changing how a list closes cards opens or closes every card on it: the
  // sidebar counts the open ones, the Metrics tab measures them, and an open
  // card's panel says it is closed. A rename refetching those is nothing.
  ['board.listUpdated', ['board', 'card', 'projects', 'metrics']],
]);

export function getScopesForEvent(eventName: string): readonly InvalidationScope[] {
  const family = SCOPES_BY_FAMILY.find(({ prefix }) => eventName.startsWith(prefix));

  if (family !== undefined) {
    return family.scopes;
  }

  const single = SCOPES_BY_EVENT.get(eventName);

  if (single !== undefined) {
    return single;
  }

  if (ASSET_WORK_EVENTS.some((prefix) => eventName.startsWith(prefix))) {
    // The work inside an asset: its tabs, their blocks, a checklist's lines, a
    // template applied. The tile counts the tabs and the panel draws them; the
    // sidebar counts assets and categories, and none of these changes either.
    return ['assets', 'asset'];
  }

  if (eventName.startsWith('assets.')) {
    // The library draws tiles, the panel draws one asset, and the sidebar
    // counts them: a tag shows in two of the three, and a category being
    // deleted rearranges all of them under whoever is reading.
    return ['assets', 'asset', 'projects'];
  }

  if (eventName.startsWith('files.')) {
    // A file could have arrived on a card or on an asset, and the event does
    // not say which. Four refetches on an upload is nothing: an upload is a
    // rare, deliberate act, and getting this wrong means somebody stares at a
    // panel that will not show the picture they just added.
    return ['board', 'card', 'assets', 'asset'];
  }

  if (eventName.startsWith('board.card') || eventName.startsWith('board.subtask')) {
    // A card's chip is on the board, its detail is in its own cache, and the
    // sidebar counts the open ones; a move or a rename shows in all three. The
    // Metrics tab measures the board, so a card closed is a count changed there.
    return ['board', 'card', 'projects', 'metrics'];
  }

  if (
    CARD_ONLY_EVENTS.has(eventName) ||
    CARD_ONLY_PREFIXES.some((prefix) => eventName.startsWith(prefix))
  ) {
    // What a repository said shows on the card and nowhere else; no chip on the
    // board carries a commit. The same goes for the posts a card answers, and
    // for whether the project has a webhook to post in them.
    return ['card'];
  }

  if (eventName.startsWith('board.list')) {
    return ['board'];
  }

  if (eventName.startsWith('board.board')) {
    // The picker is on the board, and an open card's panel names every board it
    // could be sent to; a rename or a removal is wrong in both until refetched.
    // A board measure says the board's name, and stops when it is archived.
    return ['board', 'card', 'metrics'];
  }

  return ['board'];
}
