import { DomainError } from '../errors/index.js';

/**
 * The metric is not one of a project this person reaches.
 *
 * Not found rather than forbidden, as for a card: an item tracked on somebody
 * else's project looks exactly like one that is not tracked at all.
 */
export class MetricNotFoundError extends DomainError {
  constructor() {
    super('NOT_FOUND', 'That metric is not tracked here.');
  }
}

/**
 * The block is not on a Metrics tab this person reaches: a divider, heading,
 * note or goal on somebody else's project, or one taken off already.
 */
export class LayoutBlockNotFoundError extends DomainError {
  constructor() {
    super('NOT_FOUND', 'That block is not on this tab.');
  }
}

/**
 * Steam would not answer, or would not show what was asked for.
 *
 * Refused on the field it was about, in words whoever pasted it can act on: an
 * id Steam does not know, a key it did not accept, or Steam not answering at
 * all — which is worth trying again rather than worth fixing.
 */
export class SteamRefusedError extends DomainError {
  constructor(message: string, field: string) {
    super('INVARIANT_VIOLATED', message, { [field]: message });
  }
}
