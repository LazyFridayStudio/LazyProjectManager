import type { AssetDetailView } from '@lpm/shared';

import { describeFailure } from '../../api/failure-messages.js';
import { useDisplay } from '../../components/ui/index.js';
import { asList, countOf } from '../../lib/counted-list.js';
import { useDeleteAsset } from './use-assets.js';

/**
 * Asks before an asset goes, then takes it out of the library.
 *
 * An asset looks like a tile with a name on it, and almost everything that
 * would go with it — the reference sheet, the working files, the stages
 * somebody ticked off — is behind a panel. So the question says what is on it
 * rather than asking about a name alone, the way deleting a card does.
 */
export function useAskToDeleteAsset(
  projectSlug: string,
  onDeleted: () => void,
): (asset: AssetDetailView) => void {
  const display = useDisplay();
  const remove = useDeleteAsset(projectSlug);

  return (asset: AssetDetailView): void => {
    void (async () => {
      const said = await display.askToConfirm({
        question: `Delete ${asset.name}?`,
        consequence: whatGoesWithIt(asset),
      });

      if (!said) return;

      const deleted = await remove.mutateAsync({ assetId: asset.id }).then(
        () => true,
        (error: unknown) => {
          display.showError(describeFailure(asError(error)));

          return false;
        },
      );

      if (!deleted) return;

      /*
       * The panel is showing an asset that no longer exists, so it closes
       * rather than sitting there with an Edit button on it.
       *
       * Awaited here rather than handed to `mutate` as `onSuccess`, because
       * that callback is dropped if the form that asked has unmounted by the
       * time the delete answers — and it often has: the realtime event for
       * the delete refetches the open panel, finds nothing there, and takes
       * the form away first. The panel was then left open over the gap.
       */
      onDeleted();
    })();
  };
}

/**
 * What somebody is agreeing to, in the order it matters.
 *
 * What is on the asset first, because that is the part out of sight. Then the
 * cards and assets it was linked to, which do *not* go — somebody deleting the
 * watchtower needs to know the work on it stays on the board, and somebody
 * deleting a boss that the helm it drops stays in the library. The week last:
 * it is what makes the answer easy to give.
 */
function whatGoesWithIt(asset: AssetDetailView): string {
  const held = [
    countOf(asset.references.length, 'reference image', 'reference images'),
    countOf(asset.files.length, 'working file', 'working files'),
    countOf(asset.tabs.length, 'tab', 'tabs'),
    countOf(asset.tags.length, 'tag', 'tags'),
    countOf(asset.comments.length, 'comment', 'comments'),
  ].filter((part) => part !== null);

  const goes = held.length === 0 ? 'Nothing else is on it.' : `It takes ${asList(held)} with it.`;

  return `${goes}${whatStays(asset.cards.length)}${whichAssetsStay(asset.linkedAssets.length)} It waits a week in the bin, and can be put back until then.`;
}

/** The cards that were about it, which stay where they are. */
function whatStays(linked: number): string {
  if (linked === 0) {
    return '';
  }

  if (linked === 1) {
    return ' The card linked to it stays on the board.';
  }

  return ` The ${String(linked)} cards linked to it stay on the board.`;
}

/** The other assets it went with, which stay where they are filed. */
function whichAssetsStay(linked: number): string {
  if (linked === 0) {
    return '';
  }

  if (linked === 1) {
    return ' The asset linked to it stays in the library.';
  }

  return ` The ${String(linked)} assets linked to it stay in the library.`;
}

/** What a rejected command arrives as, which TanStack types no tighter than `unknown`. */
function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}
