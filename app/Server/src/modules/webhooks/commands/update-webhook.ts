import {
  createCommandSuccess,
  ONLY_DISCORD_HAS_A_BOT,
  updateWebhookCommand,
  type CommandSuccess,
  type WebhookKind,
} from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand, type CommandTransaction } from '../../../cqrs/execute-command.js';
import type { RequestActor, RequestContext } from '../../../cqrs/request-context.js';
import { WebhookNameTakenError, WebhookRefusedError } from '../../../domain/index.js';
import { decryptSecret, encryptSecret } from '../../../security/secret-box.js';
import { authoriseWithinProject } from '../../projects/project-access.js';
import {
  findWebhook,
  isNameTaken,
  loadWritableWebhook,
  type WebhookPlace,
} from '../webhook-access.js';
import { hostOf, proveBot, proveWebhook, readUrl, type RemoteWebhook } from './webhook-commands.js';

interface UpdateWebhookInput {
  readonly commandId: string;
  readonly webhookId: string;
  readonly name?: string | undefined;
  readonly url?: string | undefined;
  readonly channelId?: string | null | undefined;
  readonly botToken?: string | null | undefined;
  readonly enabled?: boolean | undefined;
}

/** A new address, sealed and checked before the transaction opens. */
interface NewAddress {
  readonly urlEnc: string;
  readonly host: string;
  readonly remote: RemoteWebhook;
}

/** A bot given, changed or taken away: sealed and checked before the transaction opens. */
interface NewBot {
  readonly botTokenEnc: string | null;
  readonly botName: string | null;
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
 *
 * A bot token, given or changed, is checked with Discord against the channel
 * the webhook will post in, as is the bot it has when a new URL moves it to
 * another channel. A bot cannot be taken away while a rule closes posts with it.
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

    if (input.botToken !== undefined && place.kind !== 'discord') {
      throw new WebhookRefusedError(ONLY_DISCORD_HAS_A_BOT, 'botToken');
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

    const bot = await prepareBot(context, { place, input, address });

    await executeCommand({
      database: context.database,
      commandName: updateWebhookCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: (transaction) => updateWebhook({ transaction, actor, place, input, address, bot }),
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
  readonly bot: NewBot | null;
}

async function updateWebhook(request: UpdateRequest): Promise<void> {
  const { transaction, actor, place, input, address, bot } = request;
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

  const changed = (['name', 'url', 'channelId', 'botToken', 'enabled'] as const).filter(
    (key) => input[key] !== undefined,
  );

  if (changed.length === 0) {
    return;
  }

  if (input.botToken === null) {
    await assertNoRuleCloses(database, webhook.id);
  }

  await database
    .updateTable('webhook')
    .set({ ...changesFor(webhook.kind, { input, address, bot }), updatedAt: new Date() })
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

function changesFor(
  kind: WebhookKind,
  { input, address, bot }: Pick<UpdateRequest, 'input' | 'address' | 'bot'>,
) {
  return {
    ...(input.name === undefined ? {} : { name: input.name }),
    ...(input.enabled === undefined ? {} : { enabled: input.enabled }),
    ...(input.channelId === undefined ? {} : { channelId: input.channelId }),
    ...(address === null ? {} : addressChanges(kind, address)),
    ...(bot ?? {}),
  };
}

/**
 * A bot that closes posts cannot be taken away from under a rule that closes
 * them: the rule would be kept, and then quietly close nothing.
 */
async function assertNoRuleCloses(
  database: CommandTransaction['database'],
  webhookId: string,
): Promise<void> {
  const closing = await database
    .selectFrom('webhookRule')
    .select('id')
    .where('webhookId', '=', webhookId)
    .where('closePost', '=', true)
    .executeTakeFirst();

  if (closing !== undefined) {
    throw new WebhookRefusedError(
      'A rule on this webhook closes posts with this bot. Untick that on the rule first, or give the webhook a new token rather than taking this one away.',
      'botToken',
    );
  }
}

/**
 * The bot as it will be after this change, checked, or null when it does not
 * change.
 *
 * A new token is checked against the channel the webhook will post in. So is
 * the bot it already has when a new URL moves the webhook to another channel:
 * a bot that cannot see the new one would otherwise be found out the first
 * time it tried to close a post there.
 */
async function prepareBot(
  context: RequestContext,
  {
    place,
    input,
    address,
  }: { place: WebhookPlace; input: UpdateWebhookInput; address: NewAddress | null },
): Promise<NewBot | null> {
  const secret = context.environment.APP_SECRET;

  if (input.botToken === null) {
    return { botTokenEnc: null, botName: null };
  }

  if (input.botToken === undefined && address === null) {
    return null;
  }

  const stored = await context.database
    .selectFrom('webhook')
    .select(['channelId', 'botTokenEnc'])
    .where('id', '=', place.webhookId)
    .executeTakeFirstOrThrow();
  const channelId = address?.remote.channelId ?? stored.channelId;

  if (input.botToken !== undefined) {
    const botTokenEnc = encryptSecret(input.botToken, secret);

    return {
      botTokenEnc,
      botName: await proveBot(context.fetch, { token: input.botToken, channelId }),
    };
  }

  if (address === null || stored.botTokenEnc === null || channelId === stored.channelId) {
    return null;
  }

  const token = decryptSecret(stored.botTokenEnc, secret);

  return {
    botTokenEnc: stored.botTokenEnc,
    botName: await proveBot(context.fetch, { token, channelId }),
  };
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
