import { metricHistoryQuery, type MetricHistoryView } from '@lpm/shared';

import { defineQueryHandler } from '../../../cqrs/query-registry.js';
import { authoriseWithinProject } from '../../projects/project-access.js';
import { findMetric } from '../metric-access.js';
import { readFigures } from '../stored-figures.js';

/**
 * Every reading one item has, oldest first, for the panel it opens into.
 *
 * Unpaged: a reading a day is three hundred and sixty-five rows a year, and the
 * chart that draws them wants every one.
 */
export const metricHistoryHandler = defineQueryHandler({
  definition: metricHistoryQuery,

  async execute(params: { metricId: string }, context): Promise<MetricHistoryView> {
    const place = await findMetric(context, metricHistoryQuery.name, params.metricId);

    await authoriseWithinProject({
      context,
      handlerName: metricHistoryQuery.name,
      projectId: place.projectId,
      action: 'metric.view',
    });

    const rows = await context.database
      .selectFrom('metricReading')
      .select(['day', 'figures'])
      .where('metricId', '=', place.metricId)
      .orderBy('day')
      .execute();

    return {
      metricId: place.metricId,
      readings: rows.map((row) => ({ day: row.day, figures: readFigures(row.figures) })),
    };
  },
});
