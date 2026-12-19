import {
  createCardTypeCommand,
  createCommandSuccess,
  makeCardTypeDefaultCommand,
  moveCardTypeCommand,
  retireCardTypeCommand,
  updateCardTypeCommand,
  type CommandSuccess,
} from '@lpm/shared';

import { defineCommandHandler } from '../../../cqrs/command-registry.js';
import { executeCommand, type CommandTransaction } from '../../../cqrs/execute-command.js';
import { isUniqueViolation } from '../../../cqrs/unique-violation.js';
import {
  requireActor,
  type RequestActor,
  type RequestContext,
} from '../../../cqrs/request-context.js';
import {
  CardTypeTakenError,
  DefaultCardTypeError,
  RetiredCardTypeError,
  type CardTypeIdentity,
  type MembershipRole,
} from '../../../domain/index.js';
import { assertProjectPermission, loadMembershipRole } from '../../projects/project-access.js';
import { loadWritableCardType, type WritableCardType } from '../card-types/card-type-access.js';
import { placeAfterLastCardType, placeCardType } from '../card-types/card-type-positions.js';
import { loadWritableProject, type CardAccessRequest } from '../cards/card-access.js';

/**
 * Making, renaming, ordering, retiring and choosing the default of a project's
 * card types. Deleting one is `delete-card-type.ts`, which has cards to move.
 *
 * All of them ask `project.manageCardTypes` rather than `card.update`: a type is
 * what every card in the project can be, and somebody trusted to edit a card is
 * not thereby trusted to decide that.
 */

/** Which unique index says which of a type's names is already taken. */
const TAKEN_BY_CONSTRAINT: Readonly<Record<string, CardTypeIdentity>> = {
  card_type_name_unique_in_project: 'name',
  card_type_prefix_unique_in_project: 'prefix',
  card_type_label_unique_in_project: 'githubLabel',
};

/** Who is shaping the types, once they have been allowed to. */
export interface Authorised {
  readonly actor: RequestActor;
  readonly role: MembershipRole;
}

/**
 * Every type command in this file needs the same two answers before it can do
 * anything. `delete-card-type.ts` asks them itself, so that the permission it
 * answers to is written in the file the handler is in.
 */
async function authoriseCardTypes(
  context: RequestContext,
  commandName: string,
): Promise<Authorised> {
  const actor = requireActor(context, commandName);
  const role = await loadMembershipRole(context.database, actor);

  assertProjectPermission({ actor, role, action: 'project.manageCardTypes' });

  return { actor, role };
}

export function accessFor(transaction: CommandTransaction, who: Authorised): CardAccessRequest {
  return { database: transaction.database, actor: who.actor, role: who.role };
}

type TypeNames = Partial<Record<CardTypeIdentity, string | null>>;

/** A clash on the name, the prefix or the label, said as which one it was. */
function refusingWhatIsTaken<TResult>(
  names: TypeNames,
  write: () => Promise<TResult>,
): Promise<TResult> {
  return write().catch((error: unknown) => {
    for (const [constraint, identity] of Object.entries(TAKEN_BY_CONSTRAINT)) {
      if (isUniqueViolation(error, constraint)) {
        throw new CardTypeTakenError(identity, names[identity] ?? '');
      }
    }

    throw error;
  });
}

export function recordCardTypeEvent(
  transaction: CommandTransaction,
  type: Pick<WritableCardType, 'accountId' | 'projectId' | 'cardTypeId'>,
  event: { readonly name: string; readonly payload?: Record<string, unknown> },
): void {
  transaction.appendEvent({
    accountId: type.accountId,
    aggregateType: 'cardType',
    aggregateId: type.cardTypeId,
    name: event.name,
    // The project is what tells every open board and task list to read again.
    payload: { projectId: type.projectId, cardTypeId: type.cardTypeId, ...event.payload },
  });
}

interface CreateCardTypeInput {
  commandId: string;
  projectId: string;
  name: string;
  prefix: string;
  color: string;
  githubLabel?: string | null;
}

/** Adds a type to a project, last in its order and in use. */
export const createCardTypeHandler = defineCommandHandler({
  definition: createCardTypeCommand,

  async execute(input: CreateCardTypeInput, context): Promise<CommandSuccess> {
    const who = await authoriseCardTypes(context, createCardTypeCommand.name);

    const outcome = await executeCommand({
      database: context.database,
      commandName: createCardTypeCommand.name,
      commandId: input.commandId,
      actorId: who.actor.userId,
      run: (transaction) => createCardType(transaction, who, input),
    });

    return outcome.applied
      ? createCommandSuccess(outcome.result.cardTypeId)
      : createCommandSuccess();
  },
});

async function createCardType(
  transaction: CommandTransaction,
  who: Authorised,
  input: CreateCardTypeInput,
): Promise<{ cardTypeId: string }> {
  const project = await loadWritableProject(accessFor(transaction, who), input.projectId);
  const githubLabel = input.githubLabel ?? null;
  const position = await placeAfterLastCardType(transaction.database, project.projectId);

  const type = await refusingWhatIsTaken(input, () =>
    transaction.database
      .insertInto('cardType')
      .values({
        accountId: project.accountId,
        projectId: project.projectId,
        name: input.name,
        prefix: input.prefix,
        color: input.color,
        githubLabel,
        position,
      })
      .returning('id')
      .executeTakeFirstOrThrow(),
  );

  recordCardTypeEvent(
    transaction,
    { accountId: project.accountId, projectId: project.projectId, cardTypeId: type.id },
    {
      name: 'board.cardTypeCreated',
      payload: { name: input.name, prefix: input.prefix, githubLabel },
    },
  );

  return { cardTypeId: type.id };
}

interface UpdateCardTypeInput {
  commandId: string;
  cardTypeId: string;
  name?: string;
  prefix?: string;
  color?: string;
  githubLabel?: string | null;
}

const EDITABLE_FIELDS = ['name', 'prefix', 'color', 'githubLabel'] as const;

type CardTypePatch = Partial<Pick<UpdateCardTypeInput, (typeof EDITABLE_FIELDS)[number]>>;

/**
 * Renames, recolours or re-prefixes a type, or changes the label it answers to.
 *
 * Nothing is re-keyed. A new prefix is only what the next card of this type is
 * keyed with; the cards already keyed keep what somebody put in a commit.
 */
export const updateCardTypeHandler = defineCommandHandler({
  definition: updateCardTypeCommand,

  async execute(input: UpdateCardTypeInput, context): Promise<CommandSuccess> {
    const who = await authoriseCardTypes(context, updateCardTypeCommand.name);

    const outcome = await executeCommand({
      database: context.database,
      commandName: updateCardTypeCommand.name,
      commandId: input.commandId,
      actorId: who.actor.userId,
      run: (transaction) => updateCardType(transaction, who, input),
    });

    return outcome.applied ? createCommandSuccess(input.cardTypeId) : createCommandSuccess();
  },
});

async function updateCardType(
  transaction: CommandTransaction,
  who: Authorised,
  input: UpdateCardTypeInput,
): Promise<void> {
  const type = await loadWritableCardType(accessFor(transaction, who), input.cardTypeId);
  // Only what was sent: a rename says nothing about the label.
  const patch: CardTypePatch = Object.fromEntries(
    EDITABLE_FIELDS.filter((field) => input[field] !== undefined).map((field) => [
      field,
      input[field],
    ]),
  );
  const changedFields = Object.keys(patch);

  if (changedFields.length === 0) {
    return;
  }

  await refusingWhatIsTaken(patch, () =>
    transaction.database
      .updateTable('cardType')
      .set(patch)
      .where('id', '=', type.cardTypeId)
      .execute(),
  );

  recordCardTypeEvent(transaction, type, {
    name: 'board.cardTypeUpdated',
    payload: { changedFields },
  });
}

interface MoveCardTypeInput {
  commandId: string;
  cardTypeId: string;
  beforeCardTypeId?: string | null;
  afterCardTypeId?: string | null;
}

/** Moves a type to another place in the order every picker offers them in. */
export const moveCardTypeHandler = defineCommandHandler({
  definition: moveCardTypeCommand,

  async execute(input: MoveCardTypeInput, context): Promise<CommandSuccess> {
    const who = await authoriseCardTypes(context, moveCardTypeCommand.name);

    const outcome = await executeCommand({
      database: context.database,
      commandName: moveCardTypeCommand.name,
      commandId: input.commandId,
      actorId: who.actor.userId,
      run: async (transaction) => {
        const type = await loadWritableCardType(accessFor(transaction, who), input.cardTypeId);
        const position = await placeCardType({
          transaction: transaction.database,
          projectId: type.projectId,
          cardTypeId: type.cardTypeId,
          beforeCardTypeId: input.beforeCardTypeId,
          afterCardTypeId: input.afterCardTypeId,
        });

        await transaction.database
          .updateTable('cardType')
          .set({ position })
          .where('id', '=', type.cardTypeId)
          .execute();

        recordCardTypeEvent(transaction, type, { name: 'board.cardTypeMoved' });
      },
    });

    return outcome.applied ? createCommandSuccess(input.cardTypeId) : createCommandSuccess();
  },
});

interface RetireCardTypeInput {
  commandId: string;
  cardTypeId: string;
  retired: boolean;
}

/**
 * Retires a type, or puts one back in use.
 *
 * Nothing about a card changes either way: a retired type is only no longer
 * offered, and no issue arrives as one.
 */
export const retireCardTypeHandler = defineCommandHandler({
  definition: retireCardTypeCommand,

  async execute(input: RetireCardTypeInput, context): Promise<CommandSuccess> {
    const who = await authoriseCardTypes(context, retireCardTypeCommand.name);

    const outcome = await executeCommand({
      database: context.database,
      commandName: retireCardTypeCommand.name,
      commandId: input.commandId,
      actorId: who.actor.userId,
      run: (transaction) => retireCardType(transaction, who, input),
    });

    return outcome.applied ? createCommandSuccess(input.cardTypeId) : createCommandSuccess();
  },
});

async function retireCardType(
  transaction: CommandTransaction,
  who: Authorised,
  input: RetireCardTypeInput,
): Promise<void> {
  const type = await loadWritableCardType(accessFor(transaction, who), input.cardTypeId);

  if (input.retired === (type.retiredAt !== null)) {
    return;
  }

  if (input.retired && type.isDefault) {
    throw new DefaultCardTypeError();
  }

  await transaction.database
    .updateTable('cardType')
    .set({ retiredAt: input.retired ? new Date() : null })
    .where('id', '=', type.cardTypeId)
    .execute();

  recordCardTypeEvent(transaction, type, {
    name: input.retired ? 'board.cardTypeRetired' : 'board.cardTypeReturned',
  });
}

interface MakeCardTypeDefaultInput {
  commandId: string;
  cardTypeId: string;
}

/**
 * Makes a type the one a new card, and an issue with no label anybody
 * recognises, becomes.
 *
 * The old default is cleared first: one default a project is a unique index,
 * and two in the same statement would trip it.
 */
export const makeCardTypeDefaultHandler = defineCommandHandler({
  definition: makeCardTypeDefaultCommand,

  async execute(input: MakeCardTypeDefaultInput, context): Promise<CommandSuccess> {
    const who = await authoriseCardTypes(context, makeCardTypeDefaultCommand.name);

    const outcome = await executeCommand({
      database: context.database,
      commandName: makeCardTypeDefaultCommand.name,
      commandId: input.commandId,
      actorId: who.actor.userId,
      run: (transaction) => makeDefault(transaction, who, input.cardTypeId),
    });

    return outcome.applied ? createCommandSuccess(input.cardTypeId) : createCommandSuccess();
  },
});

async function makeDefault(
  transaction: CommandTransaction,
  who: Authorised,
  cardTypeId: string,
): Promise<void> {
  const type = await loadWritableCardType(accessFor(transaction, who), cardTypeId);

  if (type.isDefault) {
    return;
  }

  if (type.retiredAt !== null) {
    throw new RetiredCardTypeError(type.name);
  }

  await transaction.database
    .updateTable('cardType')
    .set({ isDefault: false })
    .where('projectId', '=', type.projectId)
    .where('isDefault', '=', true)
    .execute();

  await transaction.database
    .updateTable('cardType')
    .set({ isDefault: true })
    .where('id', '=', type.cardTypeId)
    .execute();

  recordCardTypeEvent(transaction, type, { name: 'board.cardTypeMadeDefault' });
}
