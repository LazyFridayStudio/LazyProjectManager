import type { Database } from '@lpm/database';

import { planWebhookDeliveries, type Planning } from '../modules/webhooks/index.js';
import type { DomainEventConsumer, DomainEventRecord } from './drain-domain-events.js';

/**
 * When something happens to a card, writes down what each webhook should be
 * told about it.
 *
 * Never sends anything itself, and never inside the command that changed the
 * card: the command's transaction is over before this runs, and the sending is
 * the worker's next step, which can wait out a platform and try again. See
 * `planWebhookDeliveries` for why the two are apart.
 */
export function createWebhookPlanner(database: Database, planning: Planning): DomainEventConsumer {
  return {
    name: 'webhooks',

    async handle(event: DomainEventRecord): Promise<void> {
      if (event.aggregateType !== 'card') {
        return;
      }

      await planWebhookDeliveries(database, event, planning);
    },
  };
}
