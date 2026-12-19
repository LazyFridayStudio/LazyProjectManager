import type { Database } from '@lpm/database';
import type { CardComment } from '@lpm/shared';

import { pictureUrl } from '../../files/index.js';

/** Which thing the conversation is about. Exactly one, as the table insists. */
export type CommentedOnWhat = { readonly cardId: string } | { readonly assetId: string };

export interface CommentsRequest {
  readonly database: Database;
  readonly about: CommentedOnWhat;
}

/**
 * The conversation on one card or one asset, oldest first.
 *
 * One reader for both, for the reason `readWorkDone` is one: a comment is the
 * same thing whichever it hangs off, and a card's panel and an asset's draw it
 * the same way. A second copy would be a second place for somebody who has left
 * to be drawn differently.
 *
 * Oldest first because a conversation is read down the page. A deleted comment
 * is left out rather than shown as a hole, as it always was on a card.
 */
export async function readComments(request: CommentsRequest): Promise<CardComment[]> {
  const { about } = request;

  const rows = await request.database
    .selectFrom('comment')
    .leftJoin('appUser as author', 'author.id', 'comment.authorId')
    .leftJoin('file as authorAvatar', 'authorAvatar.id', 'author.avatarFileId')
    .select([
      'comment.id as id',
      'comment.body as body',
      'comment.createdAt as createdAt',
      'comment.editedAt as editedAt',
      'author.id as authorId',
      'author.displayName as authorName',
      'author.initials as authorInitials',
      'author.avatarFileId as authorAvatarFileId',
      'authorAvatar.state as authorAvatarState',
    ])
    .where(
      'cardId' in about ? 'comment.cardId' : 'comment.assetId',
      '=',
      'cardId' in about ? about.cardId : about.assetId,
    )
    .where('comment.deletedAt', 'is', null)
    .orderBy('comment.createdAt')
    .execute();

  return rows.map((row) => ({
    id: row.id,
    body: row.body,
    // Null once the person has been removed; the remark stays.
    author:
      row.authorId === null || row.authorName === null || row.authorInitials === null
        ? null
        : {
            userId: row.authorId,
            displayName: row.authorName,
            initials: row.authorInitials,
            avatarUrl: pictureUrl(row.authorAvatarFileId, row.authorAvatarState),
          },
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt?.toISOString() ?? null,
  }));
}
