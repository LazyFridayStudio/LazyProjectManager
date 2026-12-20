import {
  createCommandSuccess,
  readWorkshopItemId,
  trackMetricsCommand,
  type CommandSuccess,
} from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand, type CommandTransaction } from '../../../cqrs/execute-command.js';
import type { RequestActor, RequestContext } from '../../../cqrs/request-context.js';
import {
  ProjectArchivedError,
  SteamRefusedError,
  type WorkshopAnswer,
  type WorkshopItem,
} from '../../../domain/index.js';
import { authoriseWithinProject, loadProjectForWrite } from '../../projects/project-access.js';
import { loadSteamKey, nextPlace } from '../metric-access.js';
import { recordReading } from '../record-reading.js';
import { askSteamAboutItems, SteamUnavailableError } from '../steam-client.js';

/**
 * Starts tracking Workshop items on a project's Metrics tab.
 *
 * `metric.manage`, which leads and owners have: what is tracked is what the
 * whole project reads on its tab.
 *
 * Steam is asked about every item before anything is kept, outside the
 * transaction, for the reason a Discord webhook is checked first: an item
 * stored and then found not to exist is found by somebody staring at a tile
 * with no numbers on it. The same answer is the item's first reading.
 *
 * An item the project already tracks is passed over rather than refused, so
 * pasting the whole list again to add one mod adds that mod.
 */
export const trackMetricsHandler = defineCommandHandler({
  definition: trackMetricsCommand,

  async execute(input, context): Promise<CommandSuccess> {
    const actor = await authoriseWithinProject({
      context,
      handlerName: trackMetricsCommand.name,
      projectId: input.projectId,
      action: 'metric.manage',
    });
    const ids = distinctIds(input.items);
    const items = everyItemSteamShows(
      ids,
      await askSteam(context, { projectId: input.projectId, ids }),
    );

    const outcome = await executeCommand({
      database: context.database,
      commandName: trackMetricsCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: (transaction) =>
        track({
          transaction,
          actor,
          projectId: input.projectId,
          items,
        }),
    });

    return createCommandSuccess(outcome.applied ? (outcome.result ?? undefined) : undefined);
  },
});

/** Every item pasted, once each, in the order it was pasted. */
function distinctIds(items: readonly string[]): string[] {
  // The schema has already refused anything that is not an item.
  return [...new Set(items.map((item) => readWorkshopItemId(item) ?? ''))].filter(
    (id) => id !== '',
  );
}

/** Steam's answer about these items, or a refusal saying why there is none. */
async function askSteam(
  context: RequestContext,
  request: { readonly projectId: string; readonly ids: readonly string[] },
): Promise<WorkshopAnswer> {
  try {
    return await askSteamAboutItems({
      fetch: context.fetch,
      ids: request.ids,
      key: await loadSteamKey(context.database, {
        projectId: request.projectId,
        appSecret: context.environment.APP_SECRET,
      }),
    });
  } catch (error) {
    if (error instanceof SteamUnavailableError) {
      throw new SteamRefusedError(error.message, 'items');
    }

    throw error;
  }
}

/**
 * Each item and what Steam said about it, or a refusal naming every id Steam
 * would not show.
 *
 * All of them rather than the first: somebody who pasted twenty links with two
 * typos in them should fix both at once.
 */
function everyItemSteamShows(
  ids: readonly string[],
  answer: WorkshopAnswer,
): { readonly id: string; readonly item: WorkshopItem }[] {
  const shown = ids.flatMap((id) => {
    const item = answer.get(id) ?? null;

    return item === null ? [] : [{ id, item }];
  });
  const unseen = ids.filter((id) => (answer.get(id) ?? null) === null);

  if (unseen.length === 0) {
    return shown;
  }

  throw new SteamRefusedError(
    unseen.length === 1
      ? `Steam does not show Workshop item ${unseen.join('')}. Check the link, and that the item is public.`
      : `Steam does not show Workshop items ${unseen.join(', ')}. Check the links, and that the items are public.`,
    'items',
  );
}

interface TrackRequest {
  readonly transaction: CommandTransaction;
  readonly actor: RequestActor;
  readonly projectId: string;
  readonly items: readonly { readonly id: string; readonly item: WorkshopItem }[];
}

/** The id of the first item it started tracking, or null when every one already was. */
async function track(request: TrackRequest): Promise<string | null> {
  const { transaction, actor } = request;
  const { database } = transaction;
  const project = await loadProjectForWrite(database, actor, request.projectId);

  if (project.archivedAt !== null) {
    throw new ProjectArchivedError();
  }

  const now = new Date();
  const tracked: { id: string; title: string }[] = [];
  // At the end of the tab, in the order pasted.
  const firstPlace = await nextPlace(database, project.id);

  for (const { id, item } of request.items) {
    const metric = await database
      .insertInto('metric')
      .values({
        accountId: actor.accountId,
        projectId: project.id,
        source: 'steamWorkshop',
        externalId: id,
        title: item.title,
        pictureUrl: item.pictureUrl,
        trackedBy: actor.userId,
        place: firstPlace + tracked.length,
      })
      .onConflict((conflict) => conflict.columns(['projectId', 'source', 'externalId']).doNothing())
      .returning('id')
      .executeTakeFirst();

    if (metric !== undefined) {
      await recordReading(database, { metricId: metric.id, item, at: now });
      tracked.push({ id: metric.id, title: item.title });
    }
  }

  if (tracked.length > 0) {
    transaction.appendEvent({
      accountId: actor.accountId,
      aggregateType: 'project',
      aggregateId: project.id,
      name: 'metrics.tracked',
      payload: {
        projectId: project.id,
        metricIds: tracked.map((each) => each.id),
        titles: tracked.map((each) => each.title),
      },
    });
  }

  return tracked[0]?.id ?? null;
}
