import { DomainError } from '../errors/index.js';

/**
 * The webhook, or the rule, is not one of a project this person reaches.
 *
 * Not found rather than forbidden, as for a card: a webhook on somebody else's
 * project looks exactly like one that does not exist.
 */
export class WebhookNotFoundError extends DomainError {
  constructor(what: 'webhook' | 'rule' = 'webhook') {
    super(
      'NOT_FOUND',
      what === 'webhook' ? 'That webhook does not exist.' : 'That rule does not exist.',
    );
  }
}

/** Another webhook on the project already answers to that name. */
export class WebhookNameTakenError extends DomainError {
  constructor(name: string) {
    super('CONFLICT', `This project already has a webhook called ${name}.`, {
      name: 'Already taken.',
    });
  }
}

/**
 * A platform would not take a webhook, or a test sent through one.
 *
 * Refused on the field it was about, in the platform's own words where it gave
 * any, so whoever pasted the address knows what to fix.
 */
export class WebhookRefusedError extends DomainError {
  constructor(message: string, field = 'url') {
    super('INVARIANT_VIOLATED', message, { [field]: message });
  }
}
