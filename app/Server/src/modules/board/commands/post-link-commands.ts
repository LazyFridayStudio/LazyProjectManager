import {
  createCommandSuccess,
  linkPostCommand,
  readPostLink,
  unlinkPostCommand,
  type CommandSuccess,
  type PostLink,
} from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand, type CommandTransaction } from '../../../cqrs/execute-command.js';
import { requireActor, type RequestContext } from '../../../cqrs/request-context.js';
import { InvariantViolatedError } from '../../../domain/index.js';
import { assertProjectPermission, loadMembershipRole } from '../../projects/project-access.js';
import { loadWritableCard, type WritableCard } from '../cards/card-access.js';

interface PostInput {
  commandId: string;
  cardId: string;
  url: string;
}

/**
 * Says a card answers a post: a Discord forum post or a Slack thread.
 *
 * `card.update`: which post a card answers is part of what the card says, the
 * way its description is. A post already linked stays linked once, and saying
 * so again records nothing, so an agent that is not sure can simply send it.
 */
export const linkPostHandler = defineCommandHandler({
  definition: linkPostCommand,

  async execute(input: PostInput, context): Promise<CommandSuccess> {
    return changeLink({ input, context, name: linkPostCommand.name, write: linkPost });
  },
});

/**
 * Says a card no longer answers a post.
 *
 * A post that was never linked is already unlinked, so that is not refused
 * either: what was asked for is true.
 */
export const unlinkPostHandler = defineCommandHandler({
  definition: unlinkPostCommand,

  async execute(input: PostInput, context): Promise<CommandSuccess> {
    return changeLink({ input, context, name: unlinkPostCommand.name, write: unlinkPost });
  },
});

interface LinkWrite {
  readonly transaction: CommandTransaction;
  readonly card: WritableCard;
  readonly post: PostLink;
  readonly actorId: string;
}

interface LinkChange {
  readonly input: PostInput;
  readonly context: RequestContext;
  readonly name: string;
  readonly write: (change: LinkWrite) => Promise<void>;
}

async function changeLink({ input, context, name, write }: LinkChange): Promise<CommandSuccess> {
  const actor = requireActor(context, name);
  const role = await loadMembershipRole(context.database, actor);

  assertProjectPermission({ actor, role, action: 'card.update' });

  // The schema checked it already; read again here for its parts.
  const post = readPostLink(input.url);

  if (post === null) {
    throw new InvariantViolatedError('That is not a link to a post.', {
      url: 'That is not a link to a post.',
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
    .insertInto('cardPost')
    .values({
      accountId: card.accountId,
      cardId: card.id,
      platform: post.platform,
      space: post.space,
      channelId: post.channelId,
      threadId: post.threadId,
      url: post.url,
      linkedBy: actorId,
    })
    .onConflict((conflict) => conflict.columns(['cardId', 'url']).doNothing())
    .returning('id')
    .executeTakeFirst();

  if (linked !== undefined) {
    appendPostEvent(transaction, { card, post, name: 'board.postLinked' });
  }
}

async function unlinkPost({ transaction, card, post }: LinkWrite): Promise<void> {
  const unlinked = await transaction.database
    .deleteFrom('cardPost')
    .where('cardId', '=', card.id)
    .where('url', '=', post.url)
    .returning('id')
    .executeTakeFirst();

  if (unlinked !== undefined) {
    appendPostEvent(transaction, { card, post, name: 'board.postUnlinked' });
  }
}

function appendPostEvent(
  transaction: CommandTransaction,
  { card, post, name }: { card: WritableCard; post: PostLink; name: string },
): void {
  transaction.appendEvent({
    accountId: card.accountId,
    aggregateType: 'card',
    aggregateId: card.id,
    name,
    payload: { projectId: card.projectId, url: post.url, platform: post.platform },
  });
}
