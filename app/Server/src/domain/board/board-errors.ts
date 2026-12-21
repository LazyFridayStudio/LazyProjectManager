import { DomainError } from '../errors/index.js';

/**
 * The board asked for is not one of this project's, or is not in use any more.
 *
 * Not found rather than forbidden, as for a card: a board on somebody else's
 * project looks exactly like one that does not exist.
 */
export class BoardNotFoundError extends DomainError {
  constructor() {
    super('NOT_FOUND', 'That board does not exist.');
  }
}

/** Another board in the project already answers to that name. */
export class BoardNameTakenError extends DomainError {
  constructor(name: string) {
    super('CONFLICT', `This project already has a board called ${name}.`, {
      name: 'Already taken.',
    });
  }
}

/**
 * Removing the only board a project has.
 *
 * A project with no board is a Tasks screen with nothing to draw and nowhere to
 * put a card, so the last one stays. It can be renamed into whatever comes next.
 */
export class LastBoardError extends DomainError {
  constructor() {
    super('INVARIANT_VIOLATED', 'A project keeps at least one board. Rename this one instead.');
  }
}

/**
 * Leaving a board with no Done list.
 *
 * Nothing on it could ever be done, no webhook would ever hear a card finish,
 * and an issue closed on the forge would have nowhere to land. So the last one
 * stays: another list is made Done first, and then this one can change or go.
 */
export class LastDoneListError extends DomainError {
  constructor() {
    super(
      'INVARIANT_VIOLATED',
      'A board keeps at least one list whose cards are done. Switch that on for another list first.',
      { finishesCards: 'This is the only list on the board whose cards are done.' },
    );
  }
}

/** A board with no lists has nowhere to put a card that is sent to it. */
export class BoardHasNoListsError extends DomainError {
  constructor(boardName: string) {
    super('INVARIANT_VIOLATED', `${boardName} has no lists to put cards on. Add one first.`);
  }
}
