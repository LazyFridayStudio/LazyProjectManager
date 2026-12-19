import type { Database } from '@lpm/database';
import {
  webhookRuleFiltersSchema,
  webhooksQuery,
  type WebhookRuleView,
  type WebhookView,
} from '@lpm/shared';

import { defineQueryHandler } from '../../../cqrs/query-registry.js';
import { authoriseWithinProject } from '../../projects/project-access.js';

/**
 * The webhooks a project tells about its cards, their rules, and how each is
 * doing.
 *
 * The URL, the signing secret and the bot's token are never read here: not
 * selected, so not even in memory on the way to being left out. A screen that could show a URL would
 * let anybody who can open the project post in the channel as the webhook.
 * Where it sends is said by its host alone.
 */
export const listWebhooksHandler = defineQueryHandler({
  definition: webhooksQuery,

  async execute(params: { projectId: string }, context): Promise<{ webhooks: WebhookView[] }> {
    const actor = await authoriseWithinProject({
      context,
      handlerName: webhooksQuery.name,
      projectId: params.projectId,
      action: 'project.view',
    });

    const webhooks = await context.database
      .selectFrom('webhook')
      .select([
        'id',
        'name',
        'kind',
        'enabled',
        'host',
        'remoteName',
        'channelId',
        'botName',
        'createdAt',
        'lastSentAt',
        'failedAt',
        'failure',
        'failedTarget',
      ])
      .select((builder) =>
        builder('signingSecretEnc', 'is not', null).$castTo<boolean>().as('signed'),
      )
      .where('projectId', '=', params.projectId)
      .where('accountId', '=', actor.accountId)
      .orderBy('createdAt')
      .orderBy('id')
      .execute();

    if (webhooks.length === 0) {
      return { webhooks: [] };
    }

    const ids = webhooks.map((webhook) => webhook.id);
    const rules = await loadRules(context.database, ids);
    const waiting = await countWaiting(context.database, ids);

    return {
      webhooks: webhooks.map((webhook) =>
        toView(webhook, {
          rules: rules.get(webhook.id) ?? [],
          waiting: waiting.get(webhook.id) ?? 0,
        }),
      ),
    };
  },
});

interface WebhookRow {
  readonly id: string;
  readonly name: string;
  readonly kind: WebhookView['kind'];
  readonly enabled: boolean;
  readonly host: string;
  readonly remoteName: string | null;
  readonly channelId: string | null;
  readonly botName: string | null;
  readonly signed: boolean;
  readonly createdAt: Date;
  readonly lastSentAt: Date | null;
  readonly failedAt: Date | null;
  readonly failure: string | null;
  readonly failedTarget: string | null;
}

function toView(
  webhook: WebhookRow,
  { rules, waiting }: { rules: WebhookRuleView[]; waiting: number },
): WebhookView {
  return {
    id: webhook.id,
    name: webhook.name,
    kind: webhook.kind,
    enabled: webhook.enabled,
    host: webhook.host,
    remoteName: webhook.remoteName,
    channelId: webhook.channelId,
    signed: webhook.signed,
    botName: webhook.botName,
    createdAt: webhook.createdAt.toISOString(),
    lastSentAt: webhook.lastSentAt?.toISOString() ?? null,
    waiting,
    // Recorded and cleared together, so either being set says there is one.
    lastFailure:
      webhook.failedAt === null || webhook.failure === null
        ? null
        : {
            at: webhook.failedAt.toISOString(),
            reason: webhook.failure,
            target: webhook.failedTarget,
          },
    rules,
  };
}

async function loadRules(
  database: Database,
  webhookIds: readonly string[],
): Promise<Map<string, WebhookRuleView[]>> {
  const rows = await database
    .selectFrom('webhookRule')
    .select(['id', 'webhookId', 'event', 'filters', 'target', 'template', 'enabled', 'closePost'])
    .where('webhookId', 'in', [...webhookIds])
    .orderBy('position')
    .orderBy('createdAt')
    .execute();

  const byWebhook = new Map<string, WebhookRuleView[]>();

  for (const row of rows) {
    const rules = byWebhook.get(row.webhookId) ?? [];

    rules.push({
      id: row.id,
      event: row.event,
      // Kept as it was checked, and read back through the same schema, so a
      // filter missing from an older row reads as no filter.
      filters: webhookRuleFiltersSchema.parse(row.filters),
      target: row.target,
      template: row.template,
      enabled: row.enabled,
      closePost: row.closePost,
    });
    byWebhook.set(row.webhookId, rules);
  }

  return byWebhook;
}

async function countWaiting(
  database: Database,
  webhookIds: readonly string[],
): Promise<Map<string, number>> {
  const rows = await database
    .selectFrom('webhookDelivery')
    .select(['webhookId'])
    .select((builder) => builder.fn.countAll<string>().as('total'))
    .where('webhookId', 'in', [...webhookIds])
    .where('state', '=', 'pending')
    .groupBy('webhookId')
    .execute();

  return new Map(rows.map((row) => [row.webhookId, Number(row.total)]));
}
