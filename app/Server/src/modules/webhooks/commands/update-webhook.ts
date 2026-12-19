import {
  createCommandSuccess,
  updateWebhookCommand,
  type CommandSuccess,
  type WebhookKind,
} from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand, type CommandTransaction } from '../../../cqrs/execute-command.js';
import type { RequestActor } from '../../../cqrs/request-context.js';
import { WebhookNameTakenError, WebhookRefusedError } from '../../../domain/index.js';
import { encryptSecret } from '../../../security/secret-box.js';
import { authoriseWithinProject } from '../../projects/project-access.js';
import {
  findWebhook,
  isNameTaken,
  loadWritableWebhook,
  type WebhookPlace,
} from '../webhook-access.js';
import { hostOf, proveWebhook, readUrl, type RemoteWebhook } from './webhook-commands.js';

interface UpdateWebhookInput {
  readonly commandId: string;
  readonly webhookId: string;
  readonly name?: string | undefined;
  readonly url?: string | undefined;
  readonly channelId?: string | null | undefined;
  readonly enabled?: boolean | undefined;
}

/** A new address, sealed and checked before the transaction opens. */
interface NewAddress {
  readonly urlEnc: string;
  readonly host: string;
  readonly remote: RemoteWebhook;
}

/**
 * Changes a webhook: its name, its URL, the Slack channel it posts in, or
 * whether it sends anything at all. Only what is sent changes.
 *
 * A new URL is how a leaked one is replaced, so it is checked as the first was,
 * and the last failure goes with the old one, since it was about an address no
 * longer used.
 *
 * Switching a webhook off drops whatever it had waiting: a message held back
 * until it is switched on again would be about something long past.
 */
export const updateWebhookHandler = defineCommandHandler({
  definition: updateWebhookCommand,

  async execute(input, context): Promise<CommandSuccess> {
    const place = await findWebhook(context, updateWebhookCommand.name, input.webhookId);
    const actor = await authoriseWithinProject({
      context,
      handlerName: updateWebhookCommand.name,
      projectId: place.projectId,
      action: 'webhook.manage',
    });

    if (input.channelId !== undefined && place.kind !== 'slack') {
      throw new WebhookRefusedError('Only a Slack webhook is told its channel.', 'channelId');
    }

    let address: NewAddress | null = null;

    if (input.url !== undefined) {
      const url = readUrl(place.kind, input.url);
      const urlEnc = encryptSecret(url, context.environment.APP_SECRET);

      address = {
        urlEnc,
        host: hostOf(place.kind, url),
        remote: await proveWebhook(context.fetch, place.kind, url),
      };
    }

    await executeCommand({
      database: context.database,
      commandName: updateWebhookCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: (transaction) => updateWebhook({ transaction, actor, place, input, address }),
    });

    return createCommandSuccess(input.webhookId);
  },
});

interface UpdateRequest {
  readonly transaction: CommandTransaction;
  readonly actor: RequestActor;
  readonly place: WebhookPlace;
  readonly input: UpdateWebhookInput;
  readonly address: NewAddress | null;
}

async function updateWebhook(request: UpdateRequest): Promise<void> {
  const { transaction, actor, place, input, address } = request;
  const { database } = transaction;
  const webhook = await loadWritableWebhook(database, actor, place);

  if (
    input.name !== undefined &&
    (await isNameTaken(database, {
      projectId: webhook.projectId,
      name: input.name,
      except: webhook.id,
    }))
  ) {
    throw new WebhookNameTakenError(input.name);
  }

  const changed = (['name', 'url', 'channelId', 'enabled'] as const).filter(
    (key) => input[key] !== undefined,
  );

  if (changed.length === 0) {
    return;
  }

  const changes = {
    ...(input.name === undefined ? {} : { name: input.name }),
    ...(input.enabled === undefined ? {} : { enabled: input.enabled }),
    ...(input.channelId === undefined ? {} : { channelId: input.channelId }),
    ...(address === null ? {} : addressChanges(webhook.kind, address)),
  };

  await database
    .updateTable('webhook')
    .set({ ...changes, updatedAt: new Date() })
    .where('id', '=', webhook.id)
    .execute();

  if (input.enabled === false) {
    await database
      .deleteFrom('webhookDelivery')
      .where('webhookId', '=', webhook.id)
      .where('state', '=', 'pending')
      .execute();
  }

  transaction.appendEvent({
    accountId: webhook.accountId,
    aggregateType: 'project',
    aggregateId: webhook.projectId,
    name: 'webhooks.updated',
    // Which things changed, never what the URL changed to.
    payload: {
      projectId: webhook.projectId,
      webhookId: webhook.id,
      changed,
    },
  });
}

/** What a new address changes: the address, what Discord said about it, and the last failure. */
function addressChanges(kind: WebhookKind, address: NewAddress) {
  const discord =
    kind === 'discord'
      ? {
          remoteName: address.remote.name,
          channelId: address.remote.channelId,
          guildId: address.remote.guildId,
        }
      : {};

  return {
    urlEnc: address.urlEnc,
    host: address.host,
    ...discord,
    failedAt: null,
    failure: null,
    failedTarget: null,
  };
}
