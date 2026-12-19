import { createCommandSuccess, deleteCardTypeCommand, type CommandSuccess } from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand, type CommandTransaction } from '../../../cqrs/execute-command.js';
import { requireActor } from '../../../cqrs/request-context.js';
import {
  CardTypeInUseError,
  DefaultCardTypeError,
  InvariantViolatedError,
} from '../../../domain/index.js';
import { assertProjectPermission, loadMembershipRole } from '../../projects/project-access.js';
import { retypeBinnedCards } from '../../recovery/binned-cards.js';
import {
  loadUsableCardType,
  loadWritableCardType,
  type WritableCardType,
} from '../card-types/card-type-access.js';
import { accessFor, recordCardTypeEvent, type Authorised } from './card-type-commands.js';

interface DeleteCardTypeInput {
  commandId: string;
  cardTypeId: string;
  moveCardsToCardTypeId?: string | null;
}

/**
 * Deletes a type for good, once its cards are some other type.
 *
 * Refuses rather than strands them, as removing a board does, and refuses the
 * default outright. The cards keep their keys: `EXMP-ART-208` is still what
 * somebody wrote in a commit after Art has gone.
 *
 * Not to the bin. A type is a handful of words and a colour, and everything it
 * meant to its cards has already been said by the type they became.
 */
export const deleteCardTypeHandler = defineCommandHandler({
  definition: deleteCardTypeCommand,

  async execute(input: DeleteCardTypeInput, context): Promise<CommandSuccess> {
    const actor = requireActor(context, deleteCardTypeCommand.name);
    const role = await loadMembershipRole(context.database, actor);

    assertProjectPermission({ actor, role, action: 'project.manageCardTypes' });

    const who: Authorised = { actor, role };
    const outcome = await executeCommand({
      database: context.database,
      commandName: deleteCardTypeCommand.name,
      commandId: input.commandId,
      actorId: who.actor.userId,
      run: async (transaction) => {
        const type = await loadWritableCardType(accessFor(transaction, who), input.cardTypeId);

        await deleteCardType(transaction, type, input.moveCardsToCardTypeId ?? null);
      },
    });

    return outcome.applied ? createCommandSuccess(input.cardTypeId) : createCommandSuccess();
  },
});

async function deleteCardType(
  transaction: CommandTransaction,
  type: WritableCardType,
  moveCardsTo: string | null,
): Promise<void> {
  if (type.isDefault) {
    throw new DefaultCardTypeError();
  }

  const cardCount = await countCardsOfType(transaction, type.cardTypeId);
  const replacement = await typeTheCardsBecome(transaction, { type, moveCardsTo, cardCount });

  /*
   * `updated_at` is left alone, as handing cards to another board leaves it.
   * Nobody touched these cards, and saying they had would hand the board every
   * argument with their issues on the next sync.
   */
  await transaction.database
    .updateTable('card')
    .set({ cardTypeId: replacement })
    .where('cardTypeId', '=', type.cardTypeId)
    .execute();

  await retypeBinnedCards(transaction.database, {
    projectId: type.projectId,
    fromCardTypeId: type.cardTypeId,
    toCardTypeId: replacement,
  });

  await transaction.database.deleteFrom('cardType').where('id', '=', type.cardTypeId).execute();

  recordCardTypeEvent(transaction, type, {
    name: 'board.cardTypeDeleted',
    payload: { name: type.name, movedCards: cardCount, movedTo: moveCardsTo },
  });
}

async function countCardsOfType(
  transaction: CommandTransaction,
  cardTypeId: string,
): Promise<number> {
  const result = await transaction.database
    .selectFrom('card')
    .select(({ fn }) => fn.countAll().as('total'))
    .where('cardTypeId', '=', cardTypeId)
    .executeTakeFirstOrThrow();

  return Number(result.total);
}

interface Handing {
  readonly type: WritableCardType;
  readonly moveCardsTo: string | null;
  readonly cardCount: number;
}

/**
 * The type the cards become: the one named, which has to be another of this
 * project's in use, or — when no card is this type — the default, for the
 * cards in the bin that still are.
 */
async function typeTheCardsBecome(
  transaction: CommandTransaction,
  handing: Handing,
): Promise<string> {
  const { type, moveCardsTo, cardCount } = handing;

  if (moveCardsTo === null && cardCount > 0) {
    throw new CardTypeInUseError(type.name, cardCount);
  }

  if (moveCardsTo === type.cardTypeId) {
    throw new InvariantViolatedError('The cards cannot stay the type being deleted.', {
      moveCardsToCardTypeId: 'Choose another type.',
    });
  }

  const replacement = await loadUsableCardType(transaction.database, {
    projectId: type.projectId,
    cardTypeId: moveCardsTo,
    field: 'moveCardsToCardTypeId',
  });

  return replacement.id;
}
