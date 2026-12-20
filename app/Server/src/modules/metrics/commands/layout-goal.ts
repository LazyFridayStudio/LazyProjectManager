import type { DatabaseTransaction } from '@lpm/database';
import type { Goal } from '@lpm/shared';

import { MetricNotFoundError } from '../../../domain/index.js';

/**
 * Refuses a goal aimed at a block that is not on this project's tab: another
 * project's, another install's, or one taken off since the goal was written.
 *
 * Not found rather than forbidden, as {@link MetricNotFoundError} always is.
 */
export async function assertGoalIsOurs(
  database: DatabaseTransaction,
  request: { readonly goal: Goal; readonly projectId: string },
): Promise<void> {
  const metric = await database
    .selectFrom('metric')
    .select('id')
    .where('id', '=', request.goal.metricId)
    .where('projectId', '=', request.projectId)
    .executeTakeFirst();

  if (metric === undefined) {
    throw new MetricNotFoundError();
  }
}
