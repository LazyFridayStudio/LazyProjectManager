import { commentOnAssetCommand, createCommandSuccess, type CommandSuccess } from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand } from '../../../cqrs/execute-command.js';
import { requireActor } from '../../../cqrs/request-context.js';
import { recordMentions } from '../../board/commands/record-mentions.js';
import { assertProjectPermission, loadMembershipRole } from '../../projects/project-access.js';
import { loadWritableAsset } from '../asset-access.js';

/**
 * Says something on an asset, the way `board.comment` says it on a card.
 *
 * The same table, the same marks and the same mentions: a comment does not
 * care which thing it is about, and somebody named on an asset is told exactly
 * as they would be on a card — and only if they reach the project it is in.
 *
 * Behind `asset.comment` rather than `asset.update`. Saying "the silhouette
 * reads as a chair" is not rewriting the asset, and a reviewer allowed the one
 * is not thereby allowed the other.
 */
export const commentOnAssetHandler = defineCommandHandler({
  definition: commentOnAssetCommand,

  async execute(
    input: { commandId: string; assetId: string; body: string },
    context,
  ): Promise<CommandSuccess> {
    const actor = requireActor(context, commentOnAssetCommand.name);
    const role = await loadMembershipRole(context.database, actor);

    assertProjectPermission({ actor, role, action: 'asset.comment' });

    const outcome = await executeCommand({
      database: context.database,
      commandName: commentOnAssetCommand.name,
      commandId: input.commandId,
      actorId: actor.userId,
      run: async (transaction) => {
        const asset = await loadWritableAsset({ transaction, actor, role }, input.assetId);

        const comment = await transaction.database
          .insertInto('comment')
          .values({ assetId: asset.id, authorId: actor.userId, body: input.body })
          .returning('id')
          .executeTakeFirstOrThrow();

        const named = await recordMentions({
          database: transaction.database,
          commentId: comment.id,
          projectId: asset.projectId,
          accountId: asset.accountId,
          body: input.body,
          authorId: actor.userId,
        });

        // No body in the payload, for the reason a card's comment has none: the
        // outbox is read far more widely than the asset.
        transaction.appendEvent({
          accountId: asset.accountId,
          aggregateType: 'asset',
          aggregateId: asset.id,
          name: 'assets.commented',
          payload: { projectId: asset.projectId, commentId: comment.id, mentioned: named.length },
        });

        return comment.id;
      },
    });

    return outcome.applied ? createCommandSuccess(outcome.result) : createCommandSuccess();
  },
});
