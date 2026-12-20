import type { Database, DatabaseTransaction } from '@lpm/database';

import { requireActor, type RequestContext } from '../../cqrs/request-context.js';
import { LayoutBlockNotFoundError, MetricNotFoundError } from '../../domain/index.js';
import { decryptSecret } from '../../security/secret-box.js';

/**
 * Finding which project a metric is on, before the permission to touch it is
 * asked about there.
 *
 * Scoped to the caller's account, so an id from another install is a metric
 * that does not exist rather than one that exists and is refused.
 */
export async function findMetric(
  context: RequestContext,
  handlerName: string,
  metricId: string,
): Promise<{ readonly metricId: string; readonly projectId: string }> {
  const actor = requireActor(context, handlerName);
  const row = await context.database
    .selectFrom('metric')
    .select(['id', 'projectId'])
    .where('id', '=', metricId)
    .where('accountId', '=', actor.accountId)
    .executeTakeFirst();

  if (row === undefined) {
    throw new MetricNotFoundError();
  }

  return { metricId: row.id, projectId: row.projectId };
}

/**
 * Which project a divider, heading, note or goal is on, found the way
 * {@link findMetric} finds a measure.
 */
export async function findLayoutBlock(
  context: RequestContext,
  handlerName: string,
  blockId: string,
): Promise<{ readonly blockId: string; readonly projectId: string }> {
  const actor = requireActor(context, handlerName);
  const row = await context.database
    .selectFrom('metricLayoutBlock')
    .select(['id', 'projectId'])
    .where('id', '=', blockId)
    .where('accountId', '=', actor.accountId)
    .executeTakeFirst();

  if (row === undefined) {
    throw new LayoutBlockNotFoundError();
  }

  return { blockId: row.id, projectId: row.projectId };
}

/**
 * Where a block a project adds goes on its tab: after every block it has,
 * measures and layout blocks alike.
 *
 * Read inside the command's transaction, so two pastes at once can at worst
 * share a place, and the tab breaks the tie by when each was tracked.
 */
export async function nextPlace(
  database: Database | DatabaseTransaction,
  projectId: string,
): Promise<number> {
  const measures = await database
    .selectFrom('metric')
    // Null when the project has no block yet.
    .select((builder) => builder.fn.max<number | null>('place').as('last'))
    .where('projectId', '=', projectId)
    .executeTakeFirstOrThrow();
  const layout = await database
    .selectFrom('metricLayoutBlock')
    .select((builder) => builder.fn.max<number | null>('place').as('last'))
    .where('projectId', '=', projectId)
    .executeTakeFirstOrThrow();

  return Math.max(measures.last ?? -1, layout.last ?? -1) + 1;
}

/**
 * The project's Steam key, readable, or null when it has none.
 *
 * Read only to put in a request to Steam, and never returned from anything a
 * person or an agent can ask.
 */
export async function loadSteamKey(
  database: Database | DatabaseTransaction,
  request: { readonly projectId: string; readonly appSecret: string | undefined },
): Promise<string | null> {
  const row = await database
    .selectFrom('projectSteamKey')
    .select('keyEnc')
    .where('projectId', '=', request.projectId)
    .executeTakeFirst();

  return row === undefined ? null : decryptSecret(row.keyEnc, request.appSecret);
}
