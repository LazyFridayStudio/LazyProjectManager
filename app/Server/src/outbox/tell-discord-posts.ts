import type { Database } from '@lpm/database';

import { planDiscordDeliveries } from '../modules/discord/index.js';
import type { DomainEventConsumer, DomainEventRecord } from './drain-domain-events.js';

/**
 * When a card is finished, writes down what its Discord posts should be told.
 *
 * Never sends anything itself, and never inside the command that finished the
 * card: the command's transaction is over before this runs, and the sending is
 * the worker's next step, which can wait out Discord and try again. See
 * `planDiscordDeliveries` for why the two are apart.
 */
export function createDiscordPlanner(database: Database): DomainEventConsumer {
  return {
    name: 'discord',

    async handle(event: DomainEventRecord): Promise<void> {
      if (event.name !== 'board.cardFinished') {
        return;
      }

      await planDiscordDeliveries(database, event);
    },
  };
}
