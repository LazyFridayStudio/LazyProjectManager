import {
  addWebhookRuleCommand,
  createCommandSuccess,
  removeWebhookRuleCommand,
  updateWebhookRuleCommand,
  type CommandSuccess,
  type WebhookRule,
} from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand, type CommandTransaction } from '../../../cqrs/execute-command.js';
import type { RequestActor } from '../../../cqrs/request-context.js';
import { authoriseWithinProject } from '../../projects/project-access.js';
import {
  findRule,
  findWebhook,
  loadWritableWebhook,
  type WebhookPlace,
} from '../webhook-access.js';
import { assertRuleFits, ruleRow } from './rule-fit.js';

/**
 * A webhook's rules: which happenings to a card it is told about, which of
 * them, where to, and in what words. Each answers to `webhook.manage`, as the
 * webhook does.
 */

/** Adds a rule after the ones the webhook already has. */
export const addWebhookRuleHandler = defineCommandHandler({
  definition: addWebhookRuleCommand,

  async execute(input, context): Promise<CommandSuccess> {
    const place = await findWebhook(context, addWebhookRuleCommand.name, input.webhookId);
    const actor = await authoriseWithinProject({
      context,
      handlerName: addWebhookRuleCommand.name,
      projectId: place.projectId,
      action: 'webhook.manage',
    });

    const outcome = await executeCommand({
      database: context.database,
      commandName: addWebhookRuleCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: (transaction) => addRule({ transaction, actor, place, rule: input.rule }),
    });

    return outcome.applied ? createCommandSuccess(outcome.result) : createCommandSuccess();
  },
});

interface AddRule {
  readonly transaction: CommandTransaction;
  readonly actor: RequestActor;
  readonly place: WebhookPlace;
  readonly rule: WebhookRule;
}

async function addRule({ transaction, actor, place, rule }: AddRule): Promise<string> {
  const { database } = transaction;
  const webhook = await loadWritableWebhook(database, actor, place);

  await assertRuleFits({
    database,
    projectId: webhook.projectId,
    kind: webhook.kind,
    channelId: webhook.channelId,
    hasBot: webhook.hasBot,
    rule,
    field: 'rule',
  });

  const last = await database
    .selectFrom('webhookRule')
    .select((builder) => builder.fn.max<number | null>('position').as('position'))
    .where('webhookId', '=', webhook.id)
    .executeTakeFirst();

  const added = await database
    .insertInto('webhookRule')
    .values({
      accountId: webhook.accountId,
      webhookId: webhook.id,
      position: (last?.position ?? -1) + 1,
      ...ruleRow(rule),
    })
    .returning('id')
    .executeTakeFirstOrThrow();

  transaction.appendEvent({
    accountId: webhook.accountId,
    aggregateType: 'project',
    aggregateId: webhook.projectId,
    name: 'webhooks.ruleAdded',
    payload: {
      projectId: webhook.projectId,
      webhookId: webhook.id,
      ruleId: added.id,
      event: rule.event,
      target: rule.target,
      closePost: rule.closePost,
    },
  });

  return added.id;
}

/**
 * Replaces a rule, whole, with the one sent.
 *
 * Whatever the old rule had waiting to send still goes: it was decided by the
 * rule as it stood when the card changed. Switching a rule off drops it, as
 * switching a webhook off does.
 */
export const updateWebhookRuleHandler = defineCommandHandler({
  definition: updateWebhookRuleCommand,

  async execute(input, context): Promise<CommandSuccess> {
    const place = await findRule(context, updateWebhookRuleCommand.name, input.ruleId);
    const actor = await authoriseWithinProject({
      context,
      handlerName: updateWebhookRuleCommand.name,
      projectId: place.projectId,
      action: 'webhook.manage',
    });

    await executeCommand({
      database: context.database,
      commandName: updateWebhookRuleCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: async (transaction) => {
        const { database } = transaction;
        const webhook = await loadWritableWebhook(database, actor, place);

        await assertRuleFits({
          database,
          projectId: webhook.projectId,
          kind: webhook.kind,
          channelId: webhook.channelId,
          hasBot: webhook.hasBot,
          rule: input.rule,
          field: 'rule',
        });

        await database
          .updateTable('webhookRule')
          .set({ ...ruleRow(input.rule), updatedAt: new Date() })
          .where('id', '=', place.ruleId)
          .execute();

        if (!input.rule.enabled) {
          await database
            .deleteFrom('webhookDelivery')
            .where('ruleId', '=', place.ruleId)
            .where('state', '=', 'pending')
            .execute();
        }

        transaction.appendEvent({
          accountId: webhook.accountId,
          aggregateType: 'project',
          aggregateId: webhook.projectId,
          name: 'webhooks.ruleUpdated',
          payload: {
            projectId: webhook.projectId,
            webhookId: webhook.id,
            ruleId: place.ruleId,
            event: input.rule.event,
            target: input.rule.target,
            enabled: input.rule.enabled,
            closePost: input.rule.closePost,
          },
        });
      },
    });

    return createCommandSuccess(input.ruleId);
  },
});

/** Takes a rule away, and whatever it had waiting to send. */
export const removeWebhookRuleHandler = defineCommandHandler({
  definition: removeWebhookRuleCommand,

  async execute(input, context): Promise<CommandSuccess> {
    const place = await findRule(context, removeWebhookRuleCommand.name, input.ruleId);
    const actor = await authoriseWithinProject({
      context,
      handlerName: removeWebhookRuleCommand.name,
      projectId: place.projectId,
      action: 'webhook.manage',
    });

    await executeCommand({
      database: context.database,
      commandName: removeWebhookRuleCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: async (transaction) => {
        const webhook = await loadWritableWebhook(transaction.database, actor, place);

        await transaction.database
          .deleteFrom('webhookRule')
          .where('id', '=', place.ruleId)
          .execute();

        transaction.appendEvent({
          accountId: webhook.accountId,
          aggregateType: 'project',
          aggregateId: webhook.projectId,
          name: 'webhooks.ruleRemoved',
          payload: { projectId: webhook.projectId, webhookId: webhook.id, ruleId: place.ruleId },
        });
      },
    });

    return createCommandSuccess(input.ruleId);
  },
});
