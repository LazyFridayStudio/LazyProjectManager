import type { CardComment } from '@lpm/shared';

import { Avatar } from '../../ui/index.js';
import { formatTimeAgo } from '../../../logic/projects/format-project-values.js';
import styles from './CardActivity.module.css';
import { CommentBody } from './CommentBody.js';
import { CommentComposer } from './CommentComposer.js';

export interface ConversationProps {
  /** Everything said, oldest first, as the server reads it. */
  readonly comments: readonly CardComment[];
  /** The project it is in, which is who `@` offers and where `#` looks. */
  readonly projectId: string;
  /** Whether a remark can be left: allowed to comment, on a project still running. */
  readonly canWrite: boolean;
  readonly busy: boolean;
  readonly onPost: (body: string) => void;
  /** Opens a card named in a remark. Absent where there is nowhere to open one. */
  readonly onOpenCard?: ((cardId: string) => void) | undefined;
  /** Opens an asset named in a remark. Absent where there is nowhere to open one. */
  readonly onOpenAsset?: ((assetId: string) => void) | undefined;
}

/**
 * A conversation, on a card or on an asset, and the box to add to it.
 *
 * One component for both, because a comment is the same thing whichever it is
 * about — the same marks, the same picker, the same people — and an asset's
 * conversation drawn even slightly unlike a card's would be a difference
 * nobody chose. The heading and the frame around it are the panel's.
 */
export function Conversation({
  comments,
  projectId,
  canWrite,
  busy,
  onPost,
  onOpenCard,
  onOpenAsset,
}: ConversationProps): React.JSX.Element {
  return (
    <>
      {/* Said rather than left blank: an empty heading reads as a thing that
          failed to load. */}
      {comments.length === 0 && (
        <p className={styles.empty}>
          {canWrite ? 'Nothing said yet. Be the first.' : 'Nothing said yet.'}
        </p>
      )}

      <div className={styles.comments}>
        {comments.map((comment) => {
          const who = comment.author?.displayName ?? 'Somebody who has left';

          return (
            <article key={comment.id} className={styles.comment}>
              <Avatar
                url={comment.author?.avatarUrl}
                // The letters the account stores, when there is somebody to ask.
                // Derived from the name only for a comment whose author has been
                // removed, which is the one case there is nothing to read.
                initials={comment.author?.initials ?? initialsOf(who)}
                className={styles.avatar}
              />
              <div className={styles.commentSaid}>
                <span className={styles.commentWho}>
                  {who} · {formatTimeAgo(comment.createdAt)}
                </span>
                <CommentBody
                  body={comment.body}
                  onOpenCard={onOpenCard}
                  onOpenAsset={onOpenAsset}
                />
              </div>
            </article>
          );
        })}

        {canWrite && <CommentComposer projectId={projectId} busy={busy} onPost={onPost} />}
      </div>
    </>
  );
}

/** `M. Kaur` becomes `MK`: at 24px square the name does not fit, and it is on
 * the line beside it anyway. */
function initialsOf(name: string): string {
  const letters = name
    .split(/\s+/)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, '').charAt(0))
    .filter((letter) => letter !== '');

  return (letters[0] ?? '') + (letters.length > 1 ? (letters.at(-1) ?? '') : '');
}
