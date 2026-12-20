import { metricFiguresSchema, type MetricFigures } from '@lpm/shared';

/**
 * Figures as they were stored, read through the same schema they are sent in.
 *
 * A figure a later version wrote and this one does not know is dropped, rather
 * than refusing the whole tab over one number. Anything that is not figures at
 * all reads as none.
 */
export function readFigures(stored: unknown): MetricFigures {
  const parsed = metricFiguresSchema.safeParse(stored);

  return parsed.success ? parsed.data : {};
}
