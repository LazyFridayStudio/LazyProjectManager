import {
  connectDiscordCommand,
  createCommandSuccess,
  disconnectDiscordCommand,
  readDiscordWebhook,
  type CommandSuccess,
  type DiscordWebhookAddress,
} from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand, type CommandTransaction } from '../../../cqrs/execute-command.js';
import type { RequestActor } from '../../../cqrs/request-context.js';
import { InvariantViolatedError, ProjectArchivedError } from '../../../domain/index.js';
import { authoriseWithinProject, loadProjectForWrite } from '../../projects/project-access.js';
import { encryptSecret } from '../../../security/secret-box.js';
import type { FetchLike } from '../../scm/forge/github-app.js';
import { DiscordWebhookError, readWebhook, type WebhookInfo } from '../discord-client.js';

interface ConnectDiscordInput {
  commandId: string;
  projectId: string;
  webhookUrl: string;
}

/**
 * Gives a project a Discord webhook to post through.
 *
 * `scm.connect`, the permission that connects the repository: both are where a
 * project talks to the world outside it, and both hand over a credential.
 *
 * Checked with Discord before anything is kept, for the reason app credentials
 * are: a webhook stored and then found not to work is found the day a card is
 * finished and nothing appears, by somebody who did not paste it.
 *
 * Connecting again replaces it, which is how a leaked URL is changed. The last
 * failure goes with the old one, since it was about a webhook no longer used.
 */
export const connectDiscordHandler = defineCommandHandler({
  definition: connectDiscordCommand,

  async execute(input: ConnectDiscordInput, context): Promise<CommandSuccess> {
    const actor = await authoriseWithinProject({
      context,
      handlerName: connectDiscordCommand.name,
      projectId: input.projectId,
      action: 'scm.connect',
    });
    const address = readAddress(input.webhookUrl);

    // Encrypted before anything else happens, as the repository's secret is: a
    // server with no key configured says so before it has asked Discord
    // anything or written anything.
    const webhookUrlEnc = encryptSecret(
      `https://discord.com/api/webhooks/${address.webhookId}/${address.token}`,
      context.environment.APP_SECRET,
    );
    const webhook = await proveWebhook(context.fetch, address);

    const outcome = await executeCommand({
      database: context.database,
      commandName: connectDiscordCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: (transaction) => connect({ transaction, actor, input, webhook, webhookUrlEnc }),
    });

    return outcome.applied ? createCommandSuccess(outcome.result) : createCommandSuccess();
  },
});

interface ConnectRequest {
  readonly transaction: CommandTransaction;
  readonly actor: RequestActor;
  readonly input: ConnectDiscordInput;
  readonly webhook: WebhookInfo;
  readonly webhookUrlEnc: string;
}

async function connect(request: ConnectRequest): Promise<string> {
  const { transaction, actor, input, webhook, webhookUrlEnc } = request;
  const project = await loadProjectForWrite(transaction.database, actor, input.projectId);

  if (project.archivedAt !== null) {
    throw new ProjectArchivedError();
  }

  const values = {
    webhookUrlEnc,
    name: webhook.name,
    channelId: webhook.channelId,
    guildId: webhook.guildId,
    connectedBy: actor.userId,
    connectedAt: new Date(),
    failedAt: null,
    failure: null,
    failedPostUrl: null,
  };

  const row = await transaction.database
    .insertInto('discordWebhook')
    .values({ accountId: actor.accountId, projectId: project.id, ...values })
    .onConflict((conflict) => conflict.column('projectId').doUpdateSet(values))
    .returning('id')
    .executeTakeFirstOrThrow();

  transaction.appendEvent({
    accountId: actor.accountId,
    aggregateType: 'project',
    aggregateId: project.id,
    name: 'discord.connected',
    // Never the URL: a domain event is a permanent record, and a permanent
    // record of a token is a token nobody can take back.
    payload: { projectId: project.id, name: webhook.name, channelId: webhook.channelId },
  });

  return row.id;
}

/**
 * Forgets the webhook.
 *
 * Messages still waiting go with it: there is nothing left to send them
 * through. The links on cards stay, so connecting again carries on.
 */
export const disconnectDiscordHandler = defineCommandHandler({
  definition: disconnectDiscordCommand,

  async execute(input: { commandId: string; projectId: string }, context): Promise<CommandSuccess> {
    const actor = await authoriseWithinProject({
      context,
      handlerName: disconnectDiscordCommand.name,
      projectId: input.projectId,
      action: 'scm.connect',
    });

    await executeCommand({
      database: context.database,
      commandName: disconnectDiscordCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: async (transaction) => {
        const project = await loadProjectForWrite(transaction.database, actor, input.projectId);

        const removed = await transaction.database
          .deleteFrom('discordWebhook')
          .where('projectId', '=', project.id)
          .where('accountId', '=', actor.accountId)
          .returning('id')
          .executeTakeFirst();

        await transaction.database
          .deleteFrom('discordDelivery')
          .where('projectId', '=', project.id)
          .where('state', '=', 'pending')
          .execute();

        if (removed !== undefined) {
          transaction.appendEvent({
            accountId: actor.accountId,
            aggregateType: 'project',
            aggregateId: project.id,
            name: 'discord.disconnected',
            payload: { projectId: project.id },
          });
        }
      },
    });

    return createCommandSuccess(input.projectId);
  },
});

function readAddress(webhookUrl: string): DiscordWebhookAddress {
  const address = readDiscordWebhook(webhookUrl);

  if (address === null) {
    // The schema refused this already; here for the type, and for a caller
    // that reached the handler some other way.
    throw new InvariantViolatedError("That is not a Discord webhook's URL.", {
      webhookUrl: "That is not a Discord webhook's URL.",
    });
  }

  return address;
}

/** Asks Discord about the webhook, and turns a no into words on the field. */
async function proveWebhook(
  fetchImpl: FetchLike,
  address: DiscordWebhookAddress,
): Promise<WebhookInfo> {
  try {
    return await readWebhook(fetchImpl, address);
  } catch (error) {
    if (error instanceof DiscordWebhookError) {
      throw new InvariantViolatedError(error.message, { webhookUrl: error.message });
    }

    throw error;
  }
}
