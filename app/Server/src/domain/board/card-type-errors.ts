import { DomainError } from '../errors/index.js';

/**
 * The type asked for is not one of this project's.
 *
 * Not found rather than forbidden, as for a board: a type on somebody else's
 * project looks exactly like one that does not exist.
 */
export class CardTypeNotFoundError extends DomainError {
  constructor() {
    super('NOT_FOUND', 'That card type does not exist.');
  }
}

/** Which of a type's three names somebody else in the project already has. */
export type CardTypeIdentity = 'name' | 'prefix' | 'githubLabel';

const TAKEN_MESSAGES: Readonly<Record<CardTypeIdentity, (value: string) => string>> = {
  name: (value) => `This project already has a card type called ${value}.`,
  prefix: (value) => `Another card type already gives its keys ${value}.`,
  githubLabel: (value) => `Another card type already answers to the ${value} label.`,
};

/**
 * Another of the project's types already answers to that name, prefix or label.
 *
 * Each has to be its own: two types called Story is a picker nobody can choose
 * from, a shared prefix is a key that no longer says what it is, and a shared
 * label is an issue that could become either.
 */
export class CardTypeTakenError extends DomainError {
  constructor(identity: CardTypeIdentity, value: string) {
    super('CONFLICT', TAKEN_MESSAGES[identity](value), { [identity]: 'Already taken.' });
  }
}

/**
 * Deleting a type cards still are, without saying what they become.
 *
 * Retiring it is the way to stop it being used without touching a card; this
 * is for a type that should not exist at all.
 */
export class CardTypeInUseError extends DomainError {
  constructor(typeName: string, cardCount: number) {
    super(
      'INVARIANT_VIOLATED',
      `${String(cardCount)} ${cardCount === 1 ? 'card is' : 'cards are'} ${typeName}. Say which type they become, or retire it instead.`,
      { moveCardsToCardTypeId: 'Choose a type for the cards.' },
    );
  }
}

/**
 * Retiring or deleting the default type.
 *
 * Something has to be what a new card is when nobody says, and what an issue
 * with no label anybody recognises arrives as.
 */
export class DefaultCardTypeError extends DomainError {
  constructor() {
    super(
      'INVARIANT_VIOLATED',
      'This is the default card type. Make another type the default first.',
    );
  }
}

/**
 * Giving a card, or the project's default, a type that is no longer offered.
 *
 * `field` is whichever of the form's fields named it.
 */
export class RetiredCardTypeError extends DomainError {
  constructor(typeName: string, field = 'cardTypeId') {
    super('INVARIANT_VIOLATED', `${typeName} is retired. Put it back in use first.`, {
      [field]: 'That type is retired.',
    });
  }
}
