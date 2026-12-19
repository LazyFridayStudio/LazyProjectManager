import { randomBytes } from 'node:crypto';

import {
  createCommandSuccess,
  createSecretSuccess,
  createWebhookCommand,
  describeWebhookAddress,
  readWebhookAddress,
  removeWebhookCommand,
  rotateWebhookSecretCommand,
  type CommandSuccess,
  type WebhookKind,
  type WebhookRule,
} from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand, type CommandTransaction } from '../../../cqrs/execute-command.js';
import type { RequestActor } from '../../../cqrs/request-context.js';
import {
  ProjectArchivedError,
  WebhookNameTakenError,
  WebhookRefusedError,
} from '../../../domain/index.js';
import { encryptSecret } from '../../../security/secret-box.js';
import { authoriseWithinProject, loadProjectForWrite } from '../../projects/project-access.js';
import type { FetchLike } from '../../scm/forge/github-app.js';
import { readDiscordBot } from '../discord-bot.js';
import { findWebhook, isNameTaken, loadWritableWebhook } from '../webhook-access.js';
import { readDiscordWebhook, WebhookCheckError } from '../webhook-client.js';
import { assertRuleFits, ruleRow } from './rule-fit.js';

/** What a platform said about a webhook when it was checked. Only Discord says anything. */
export interface RemoteWebhook {
  readonly name: string | null;
  readonly channelId: string | null;
  readonly guildId: string | null;
}

interface CreateWebhookInput {
  readonly commandId: string;
  readonly projectId: string;
  readonly name: string;
  readonly kind: WebhookKind;
  readonly url: string;
  readonly channelId: string | null;
  readonly botToken: string | null;
  readonly enabled: boolean;
  readonly rules: readonly WebhookRule[];
}

/**
 * Gives a project a webhook, and whatever rules came with it.
 *
 * `webhook.manage`, which leads and owners have: a webhook says things about a
 * project's cards somewhere outside it, and its URL is a credential.
 *
 * A Discord webhook is checked with Discord before anything is kept, for the
 * reason app credentials are: a webhook stored and then found not to work is
 * found the day a card is finished and nothing appears, by somebody who did not
 * paste it. Slack and JSON webhooks have nothing to ask, and are proved by
 * sending a test.
 *
 * A JSON webhook is made a signing secret, returned here once and never again.
 * A Discord webhook given a bot token has the bot checked too: that the token
 * is a bot's, and that the bot can see the webhook's channel.
 */
export const createWebhookHandler = defineCommandHandler({
  definition: createWebhookCommand,

  async execute(input, context): Promise<CommandSuccess> {
    const actor = await authoriseWithinProject({
      context,
      handlerName: createWebhookCommand.name,
      projectId: input.projectId,
      action: 'webhook.manage',
    });
    const url = readUrl(input.kind, input.url);
    const secret = input.kind === 'json' ? makeSigningSecret() : null;

    // Encrypted before anything else happens, as the repository's secret is: a
    // server with no key configured says so before it has asked anybody
    // anything or written anything.
    const urlEnc = encryptSecret(url, context.environment.APP_SECRET);
    const signingSecretEnc =
      secret === null ? null : encryptSecret(secret, context.environment.APP_SECRET);
    const botTokenEnc =
      input.botToken === null
        ? null
        : encryptSecret(input.botToken, context.environment.APP_SECRET);
    const remote = await proveWebhook(context.fetch, input.kind, url);
    const botName =
      input.botToken === null
        ? null
        : await proveBot(context.fetch, { token: input.botToken, channelId: remote.channelId });

    const outcome = await executeCommand({
      database: context.database,
      commandName: createWebhookCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: (transaction) =>
        createWebhook({
          transaction,
          actor,
          input,
          sealed: { urlEnc, signingSecretEnc, host: hostOf(input.kind, url), botTokenEnc, botName },
          remote,
        }),
    });

    if (!outcome.applied) {
      return createCommandSuccess();
    }

    // The secret rides back in the reply, and only this once, as an agent's key
    // does: nothing can read it back afterwards, and a replayed command is not
    // a second chance to.
    return secret === null
      ? createCommandSuccess(outcome.result)
      : createSecretSuccess(outcome.result, secret);
  },
});

interface Sealed {
  readonly urlEnc: string;
  readonly signingSecretEnc: string | null;
  readonly host: string;
  readonly botTokenEnc: string | null;
  readonly botName: string | null;
}

interface CreateRequest {
  readonly transaction: CommandTransaction;
  readonly actor: RequestActor;
  readonly input: CreateWebhookInput;
  readonly sealed: Sealed;
  readonly remote: RemoteWebhook;
}

async function createWebhook(request: CreateRequest): Promise<string> {
  const { transaction, actor, input, sealed, remote } = request;
  const { database } = transaction;
  const project = await loadProjectForWrite(database, actor, input.projectId);

  if (project.archivedAt !== null) {
    throw new ProjectArchivedError();
  }

  if (await isNameTaken(database, { projectId: project.id, name: input.name, except: null })) {
    throw new WebhookNameTakenError(input.name);
  }

  const channelId = input.kind === 'slack' ? input.channelId : remote.channelId;

  for (const [index, rule] of input.rules.entries()) {
    await assertRuleFits({
      database,
      projectId: project.id,
      kind: input.kind,
      channelId,
      hasBot: sealed.botTokenEnc !== null,
      rule,
      field: `rules.${String(index)}`,
    });
  }

  const webhook = await database
    .insertInto('webhook')
    .values({
      accountId: actor.accountId,
      projectId: project.id,
      name: input.name,
      kind: input.kind,
      ...sealed,
      remoteName: remote.name,
      channelId,
      guildId: remote.guildId,
      enabled: input.enabled,
      createdBy: actor.userId,
    })
    .returning('id')
    .executeTakeFirstOrThrow();

  await insertRules(database, {
    accountId: actor.accountId,
    webhookId: webhook.id,
    rules: input.rules,
  });

  transaction.appendEvent({
    accountId: actor.accountId,
    aggregateType: 'project',
    aggregateId: project.id,
    name: 'webhooks.created',
    // Never the URL or the secret: a domain event is a permanent record, and a
    // permanent record of a token is a token nobody can take back.
    payload: {
      projectId: project.id,
      webhookId: webhook.id,
      name: input.name,
      kind: input.kind,
      host: sealed.host,
      hasBot: sealed.botTokenEnc !== null,
      rules: input.rules.length,
    },
  });

  return webhook.id;
}

async function insertRules(
  database: CommandTransaction['database'],
  request: { accountId: string; webhookId: string; rules: readonly WebhookRule[] },
): Promise<void> {
  if (request.rules.length === 0) {
    return;
  }

  await database
    .insertInto('webhookRule')
    .values(
      request.rules.map((rule, position) => ({
        accountId: request.accountId,
        webhookId: request.webhookId,
        position,
        ...ruleRow(rule),
      })),
    )
    .execute();
}

/**
 * Takes a webhook away. Its rules go with it, and so does whatever it had
 * waiting to send: there is nothing left to send it through. The posts linked
 * on cards stay, for whichever webhook replies in them next.
 */
export const removeWebhookHandler = defineCommandHandler({
  definition: removeWebhookCommand,

  async execute(input, context): Promise<CommandSuccess> {
    const place = await findWebhook(context, removeWebhookCommand.name, input.webhookId);
    const actor = await authoriseWithinProject({
      context,
      handlerName: removeWebhookCommand.name,
      projectId: place.projectId,
      action: 'webhook.manage',
    });

    await executeCommand({
      database: context.database,
      commandName: removeWebhookCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: async (transaction) => {
        const webhook = await loadWritableWebhook(transaction.database, actor, place);

        await transaction.database.deleteFrom('webhook').where('id', '=', webhook.id).execute();

        transaction.appendEvent({
          accountId: webhook.accountId,
          aggregateType: 'project',
          aggregateId: webhook.projectId,
          name: 'webhooks.removed',
          payload: { projectId: webhook.projectId, webhookId: webhook.id, name: webhook.name },
        });
      },
    });

    return createCommandSuccess(input.webhookId);
  },
});

/**
 * Makes a JSON webhook a new signing secret, and returns it once.
 *
 * Only a JSON webhook signs what it sends: Discord's and Slack's URLs are their
 * own credential, and changing one is done there.
 */
export const rotateWebhookSecretHandler = defineCommandHandler({
  definition: rotateWebhookSecretCommand,

  async execute(input, context): Promise<CommandSuccess> {
    const place = await findWebhook(context, rotateWebhookSecretCommand.name, input.webhookId);
    const actor = await authoriseWithinProject({
      context,
      handlerName: rotateWebhookSecretCommand.name,
      projectId: place.projectId,
      action: 'webhook.manage',
    });

    if (place.kind !== 'json') {
      throw new WebhookRefusedError(
        'Only a JSON webhook signs what it sends. A Discord or Slack webhook is changed by making a new one there and giving this webhook its URL.',
        'webhookId',
      );
    }

    const secret = makeSigningSecret();
    const signingSecretEnc = encryptSecret(secret, context.environment.APP_SECRET);

    const outcome = await executeCommand({
      database: context.database,
      commandName: rotateWebhookSecretCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: async (transaction) => {
        const webhook = await loadWritableWebhook(transaction.database, actor, place);

        await transaction.database
          .updateTable('webhook')
          .set({ signingSecretEnc, updatedAt: new Date() })
          .where('id', '=', webhook.id)
          .execute();

        transaction.appendEvent({
          accountId: webhook.accountId,
          aggregateType: 'project',
          aggregateId: webhook.projectId,
          name: 'webhooks.secretRotated',
          payload: { projectId: webhook.projectId, webhookId: webhook.id },
        });
      },
    });

    return outcome.applied ? createSecretSuccess(input.webhookId, secret) : createCommandSuccess();
  },
});

/** A webhook's address, read one way, or refused on the field it came in. */
export function readUrl(kind: WebhookKind, text: string): string {
  const url = readWebhookAddress(kind, text);

  if (url === null) {
    // The schema refused this already for a new webhook; here for a changed
    // URL, whose kind the schema could not know.
    throw new WebhookRefusedError(describeWebhookAddress(kind));
  }

  return url;
}

/** Where a webhook sends, said without its token: shown on the settings screen. */
export function hostOf(kind: WebhookKind, url: string): string {
  return kind === 'discord' ? 'discord.com' : new URL(url).host;
}

/**
 * A JSON webhook's signing secret: 32 random bytes, which no guess reaches.
 * The prefix only says what it is to whoever finds one in a config file.
 */
function makeSigningSecret(): string {
  return `whsec_${randomBytes(32).toString('base64url')}`;
}

/**
 * Asks Discord about a bot, and turns a no into words on `botToken`. Says the
 * bot's name, which is what the settings show for it.
 */
export async function proveBot(
  fetchImpl: FetchLike,
  request: { readonly token: string; readonly channelId: string | null },
): Promise<string> {
  try {
    return (await readDiscordBot(fetchImpl, request)).name;
  } catch (error) {
    if (error instanceof WebhookCheckError) {
      throw new WebhookRefusedError(error.message, 'botToken');
    }

    throw error;
  }
}

/** Asks Discord about a Discord webhook, and turns a no into words on the field. */
export async function proveWebhook(
  fetchImpl: FetchLike,
  kind: WebhookKind,
  url: string,
): Promise<RemoteWebhook> {
  if (kind !== 'discord') {
    return { name: null, channelId: null, guildId: null };
  }

  try {
    return await readDiscordWebhook(fetchImpl, url);
  } catch (error) {
    if (error instanceof WebhookCheckError) {
      throw new WebhookRefusedError(error.message);
    }

    throw error;
  }
}
