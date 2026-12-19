import { describeFailure } from '../../../api/failure-messages.js';
import type { DescriptionSaver } from '../../markdown/index.js';
import { useUpdateCard } from '../use-cards.js';

/**
 * Saves a card's description and nothing else, for the description clicked
 * open in read mode.
 *
 * Its own mutation rather than the Edit form's, so a problem saving the one
 * sentence shows under that sentence, and the form behind it never learns
 * that anything was half-done.
 */
export function useCardDescription(cardId: string, projectSlug: string): DescriptionSaver {
  const updateCard = useUpdateCard(projectSlug);

  return {
    busy: updateCard.isPending,
    problem: updateCard.isError ? describeFailure(updateCard.error) : null,
    save: (description, onSaved) => {
      updateCard.mutate({ cardId, description }, { onSuccess: onSaved });
    },
    forget: () => {
      updateCard.reset();
    },
  };
}
