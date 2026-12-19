import {
  createCommandSuccess,
  linkDiscordPostCommand,
  readDiscordPost,
  unlinkDiscordPostCommand,
  type CommandSuccess,
  type DiscordPost,
} from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand, type CommandTransaction } from '../../../cqrs/execute-command.js';
import { requireActor, type RequestContext } from '../../../cqrs/request-context.js';
import { InvariantViolatedError } from '../../../domain/index.js';
import { assertProjectPermission, loadMembershipRole } from '../../projects/project-access.js';
import { loadWritableCard, type WritableCard } from '../cards/card-access.js';

interface DiscordPostInput {
  commandId: string;
  cardId: string;
  url: string;
}

/**
 * Says a card answers a Discord post.
 *
 * `card.update`: which post a card answers is part of what the card says, the
 * way its description is. A post already linked stays linked once, and saying
 * so again records nothing, so an agent that is not sure can simply send it.
 */
export const linkDiscordPostHandler = defineCommandHandler({
  definition: linkDiscordPostCommand,

  async execute(input: DiscordPostInput, context): Promise<CommandSuccess> {
    return changeLink({ input, context, name: linkDiscordPostCommand.name, write: linkPost });
  },
});

/**
 * Says a card no longer answers a Discord post.
 *
 * A post that was never linked is already unlinked, so that is not refused
 * either: what was asked for is true.
 */
export const unlinkDiscordPostHandler = defineCommandHandler({
  definition: unlinkDiscordPostCommand,

  async execute(input: DiscordPostInput, context): Promise<CommandSuccess> {
    return changeLink({ input, context, name: unlinkDiscordPostCommand.name, write: unlinkPost });
  },
});

interface LinkWrite {
  readonly transaction: CommandTransaction;
  readonly card: WritableCard;
  readonly post: DiscordPost;
  readonly actorId: string;
}

interface LinkChange {
  readonly input: DiscordPostInput;
  readonly context: RequestContext;
  readonly name: string;
  readonly write: (change: LinkWrite) => Promise<void>;
}

async function changeLink({ input, context, name, write }: LinkChange): Promise<CommandSuccess> {
  const actor = requireActor(context, name);
  const role = await loadMembershipRole(context.database, actor);

  assertProjectPermission({ actor, role, action: 'card.update' });

  // The schema checked it already; read again here for its parts.
  const post = readDiscordPost(input.url);

  if (post === null) {
    throw new InvariantViolatedError('That is not a link to a Discord post.', {
      url: 'That is not a link to a Discord post.',
    });
  }

  const outcome = await executeCommand({
    database: context.database,
    commandName: name,
    commandId: input.commandId,
    actorId: actor.userId,
    run: async (transaction) => {
      const card = await loadWritableCard(
        { database: transaction.database, actor, role },
        input.cardId,
      );

      await write({ transaction, card, post, actorId: actor.userId });
    },
  });

  return outcome.applied ? createCommandSuccess(input.cardId) : createCommandSuccess();
}

async function linkPost({ transaction, card, post, actorId }: LinkWrite): Promise<void> {
  const linked = await transaction.database
    .insertInto('cardDiscordPost')
    .values({
      accountId: card.accountId,
      cardId: card.id,
      guildId: post.guildId,
      threadId: post.threadId,
      url: post.url,
      linkedBy: actorId,
    })
    .onConflict((conflict) => conflict.columns(['cardId', 'threadId']).doNothing())
    .returning('id')
    .executeTakeFirst();

  if (linked !== undefined) {
    appendPostEvent(transaction, { card, post, name: 'board.discordPostLinked' });
  }
}

async function unlinkPost({ transaction, card, post }: LinkWrite): Promise<void> {
  const unlinked = await transaction.database
    .deleteFrom('cardDiscordPost')
    .where('cardId', '=', card.id)
    .where('threadId', '=', post.threadId)
    .returning('id')
    .executeTakeFirst();

  if (unlinked !== undefined) {
    appendPostEvent(transaction, { card, post, name: 'board.discordPostUnlinked' });
  }
}

function appendPostEvent(
  transaction: CommandTransaction,
  { card, post, name }: { card: WritableCard; post: DiscordPost; name: string },
): void {
  transaction.appendEvent({
    accountId: card.accountId,
    aggregateType: 'card',
    aggregateId: card.id,
    name,
    payload: { projectId: card.projectId, url: post.url },
  });
}
