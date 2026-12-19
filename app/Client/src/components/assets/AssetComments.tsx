import type { AssetDetailView } from '@lpm/shared';

import { describeFailure } from '../../api/failure-messages.js';
import { useCommentOnAsset } from '../../logic/assets/use-assets.js';
import activityStyles from '../board/card-detail/CardActivity.module.css';
import { Conversation } from '../board/card-detail/Conversation.js';
import { AssetCard } from './AssetBlocks.js';
import tabStyles from './AssetTabs.module.css';

export interface AssetCommentsProps {
  readonly asset: AssetDetailView;
  readonly onOpenCard?: ((cardId: string) => void) | undefined;
  readonly onOpenAsset?: ((assetId: string) => void) | undefined;
}

/**
 * What people have said about the asset.
 *
 * Feedback on art belongs on the art: "the shoulder spikes read too busy from
 * the back" is about the Tank, not about a card made to hold the conversation.
 * Live whether or not the panel is being edited, as a card's is — a comment
 * appends rather than changes, and having something to say is what reading an
 * asset leads to.
 *
 * Its own permission, `asset.comment`, and none on a project that is archived.
 */
export function AssetComments({
  asset,
  onOpenCard,
  onOpenAsset,
}: AssetCommentsProps): React.JSX.Element {
  const comment = useCommentOnAsset(asset.id);

  return (
    <AssetCard label="Comments">
      <h3 className={tabStyles.blockHeading}>Comments</h3>

      <Conversation
        comments={asset.comments}
        projectId={asset.project.id}
        canWrite={asset.canComment && !asset.project.archived}
        busy={comment.isPending}
        onPost={(body) => {
          comment.mutate({ assetId: asset.id, body });
        }}
        onOpenCard={onOpenCard}
        onOpenAsset={onOpenAsset}
      />

      {comment.isError && (
        <p className={activityStyles.problem} role="alert">
          {describeFailure(comment.error)}
        </p>
      )}
    </AssetCard>
  );
}
