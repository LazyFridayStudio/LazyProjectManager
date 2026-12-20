import { createCommandSuccess, setSteamKeyCommand, type CommandSuccess } from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand, type CommandTransaction } from '../../../cqrs/execute-command.js';
import type { RequestActor, RequestContext } from '../../../cqrs/request-context.js';
import { ProjectArchivedError, SteamRefusedError } from '../../../domain/index.js';
import { encryptSecret } from '../../../security/secret-box.js';
import { authoriseWithinProject, loadProjectForWrite } from '../../projects/project-access.js';
import { checkSteamKey, SteamUnavailableError } from '../steam-client.js';

/**
 * Gives a project a Steam Web API key, or takes it away.
 *
 * `metric.manage`. The key is encrypted before anything else happens, as a
 * webhook's address is — a server with no `APP_SECRET` says so before it has
 * asked Steam anything — and then checked with Steam, so a key that does not
 * work is refused on the field rather than found an hour later on every tile.
 *
 * Either way every item the project tracks is made due, so the figures a key
 * adds arrive on the worker's next pass rather than within the hour, and the
 * ones it took away stop being claimed as current just as soon.
 */
export const setSteamKeyHandler = defineCommandHandler({
  definition: setSteamKeyCommand,

  async execute(input, context): Promise<CommandSuccess> {
    const actor = await authoriseWithinProject({
      context,
      handlerName: setSteamKeyCommand.name,
      projectId: input.projectId,
      action: 'metric.manage',
    });
    const keyEnc =
      input.key === null ? null : encryptSecret(input.key, context.environment.APP_SECRET);

    if (input.key !== null) {
      await proveKey(context, input.key);
    }

    await executeCommand({
      database: context.database,
      commandName: setSteamKeyCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: (transaction) => setKey({ transaction, actor, projectId: input.projectId, keyEnc }),
    });

    return createCommandSuccess(input.projectId);
  },
});

async function proveKey(context: RequestContext, key: string): Promise<void> {
  try {
    await checkSteamKey(context.fetch, key);
  } catch (error) {
    if (error instanceof SteamUnavailableError) {
      throw new SteamRefusedError(error.message, 'key');
    }

    throw error;
  }
}

interface SetKeyRequest {
  readonly transaction: CommandTransaction;
  readonly actor: RequestActor;
  readonly projectId: string;
  /** Null to take the key away. */
  readonly keyEnc: string | null;
}

async function setKey(request: SetKeyRequest): Promise<void> {
  const { transaction, actor, keyEnc } = request;
  const { database } = transaction;
  const project = await loadProjectForWrite(database, actor, request.projectId);

  if (project.archivedAt !== null) {
    throw new ProjectArchivedError();
  }

  if (keyEnc === null) {
    const removed = await database
      .deleteFrom('projectSteamKey')
      .where('projectId', '=', project.id)
      .executeTakeFirst();

    // Taking away a key that was not there changes nothing, and says nothing.
    if (removed.numDeletedRows === 0n) {
      return;
    }
  } else {
    await database
      .insertInto('projectSteamKey')
      .values({ projectId: project.id, accountId: actor.accountId, keyEnc, setBy: actor.userId })
      .onConflict((conflict) =>
        conflict
          .column('projectId')
          .doUpdateSet({ keyEnc, setBy: actor.userId, setAt: new Date() }),
      )
      .execute();
  }

  await database
    .updateTable('metric')
    .set({ nextReadAt: new Date() })
    .where('projectId', '=', project.id)
    .execute();

  transaction.appendEvent({
    accountId: actor.accountId,
    aggregateType: 'project',
    aggregateId: project.id,
    // Never the key: a domain event is a permanent record, and a permanent
    // record of a credential is one nobody can take back.
    name: keyEnc === null ? 'metrics.steamKeyRemoved' : 'metrics.steamKeySet',
    payload: { projectId: project.id },
  });
}
