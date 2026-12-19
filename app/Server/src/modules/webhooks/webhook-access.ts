import type { DatabaseTransaction } from '@lpm/database';
import type { WebhookKind } from '@lpm/shared';

import {
  requireActor,
  type RequestActor,
  type RequestContext,
} from '../../cqrs/request-context.js';
import { ProjectArchivedError, WebhookNotFoundError } from '../../domain/index.js';
import { loadProjectForWrite } from '../projects/project-access.js';

/**
 * Finding which project a webhook or a rule belongs to, before the permission
 * to change it is asked about there.
 *
 * Scoped to the caller's account, so an id from another install is a webhook
 * that does not exist rather than one that exists and is refused.
 */

export interface WebhookPlace {
  readonly webhookId: string;
  readonly projectId: string;
  readonly kind: WebhookKind;
}

export async function findWebhook(
  context: RequestContext,
  handlerName: string,
  webhookId: string,
): Promise<WebhookPlace> {
  const actor = requireActor(context, handlerName);
  const row = await context.database
    .selectFrom('webhook')
    .select(['id', 'projectId', 'kind'])
    .where('id', '=', webhookId)
    .where('accountId', '=', actor.accountId)
    .executeTakeFirst();

  if (row === undefined) {
    throw new WebhookNotFoundError();
  }

  return { webhookId: row.id, projectId: row.projectId, kind: row.kind };
}

export async function findRule(
  context: RequestContext,
  handlerName: string,
  ruleId: string,
): Promise<WebhookPlace & { readonly ruleId: string }> {
  const actor = requireActor(context, handlerName);
  const row = await context.database
    .selectFrom('webhookRule')
    .innerJoin('webhook', 'webhook.id', 'webhookRule.webhookId')
    .select([
      'webhookRule.id as ruleId',
      'webhook.id as webhookId',
      'webhook.projectId',
      'webhook.kind',
    ])
    .where('webhookRule.id', '=', ruleId)
    .where('webhookRule.accountId', '=', actor.accountId)
    .executeTakeFirst();

  if (row === undefined) {
    throw new WebhookNotFoundError('rule');
  }

  return row;
}

export interface WritableWebhook {
  readonly id: string;
  readonly accountId: string;
  readonly projectId: string;
  readonly name: string;
  readonly kind: WebhookKind;
  readonly enabled: boolean;
  readonly channelId: string | null;
  /** Whether it has a bot to close posts with. Never the bot's token. */
  readonly hasBot: boolean;
}

/**
 * Loads a webhook about to be changed, inside the caller's transaction, and
 * refuses it when its project is archived: an archived project is read-only,
 * including what it tells the world.
 */
export async function loadWritableWebhook(
  database: DatabaseTransaction,
  actor: RequestActor,
  place: Pick<WebhookPlace, 'webhookId' | 'projectId'>,
): Promise<WritableWebhook> {
  const project = await loadProjectForWrite(database, actor, place.projectId);

  if (project.archivedAt !== null) {
    throw new ProjectArchivedError();
  }

  const webhook = await database
    .selectFrom('webhook')
    .select(['id', 'accountId', 'projectId', 'name', 'kind', 'enabled', 'channelId'])
    .select((builder) => builder('botTokenEnc', 'is not', null).$castTo<boolean>().as('hasBot'))
    .where('id', '=', place.webhookId)
    .where('accountId', '=', actor.accountId)
    .forUpdate()
    .executeTakeFirst();

  if (webhook === undefined) {
    throw new WebhookNotFoundError();
  }

  return webhook;
}

/** Whether another webhook on the project already answers to a name, ignoring case. */
export async function isNameTaken(
  database: DatabaseTransaction,
  request: { projectId: string; name: string; except: string | null },
): Promise<boolean> {
  let query = database
    .selectFrom('webhook')
    .select('id')
    .where('projectId', '=', request.projectId)
    .where((builder) => builder(builder.fn('lower', ['name']), '=', request.name.toLowerCase()));

  if (request.except !== null) {
    query = query.where('id', '<>', request.except);
  }

  return (await query.executeTakeFirst()) !== undefined;
}
