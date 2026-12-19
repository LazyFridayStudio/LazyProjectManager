import { describeFailure } from '../../api/failure-messages.js';
import type { DescriptionSaver } from '../markdown/index.js';
import { useUpdateAsset } from './use-assets.js';

/**
 * Saves an asset's description and nothing else, for the description clicked
 * open in read mode.
 *
 * Only the description is sent. Sending the whole form would write back every
 * field as this panel last saw it, which is exactly the silent overwrite of
 * somebody else's change that editing in place must not be.
 */
export function useAssetDescription(projectSlug: string, assetId: string): DescriptionSaver {
  const updateAsset = useUpdateAsset(projectSlug, assetId);

  return {
    busy: updateAsset.isPending,
    problem: updateAsset.isError ? describeFailure(updateAsset.error) : null,
    save: (description, onSaved) => {
      updateAsset.mutate({ assetId, description }, { onSuccess: onSaved });
    },
    forget: () => {
      updateAsset.reset();
    },
  };
}
