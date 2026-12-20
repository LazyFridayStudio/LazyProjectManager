import type { MetricSummary } from '@lpm/shared';

/**
 * What the Metrics tab says in the corner of the screen about blocks whose
 * last reading failed — Steam not answering, an item taken down, a board
 * archived — rather than in the blocks, where it would push the figures about.
 *
 * Each failure is said once: `said` holds the ones already said, by block and
 * moment, and takes the new ones. A tab asked again every five minutes, or
 * opened again, does not say the same failure twice, and a block that fails
 * again later is said again. Blocks that failed for the same reason are said
 * together, so Steam being down for every item is one notice rather than one
 * an item.
 */
export function failuresToSay(metrics: readonly MetricSummary[], said: Set<string>): string[] {
  const byReason = new Map<string, MetricSummary[]>();

  for (const metric of metrics) {
    const failure = metric.lastFailure;

    if (failure === null) {
      continue;
    }

    const key = `${metric.id}@${failure.at}`;

    if (said.has(key)) {
      continue;
    }

    said.add(key);
    byReason.set(failure.reason, [...(byReason.get(failure.reason) ?? []), metric]);
  }

  return [...byReason].map(([reason, failed]) => {
    const [only] = failed;

    return failed.length === 1 && only !== undefined
      ? `${nameOf(only)}: ${reason}`
      : `${String(failed.length)} blocks: ${reason}`;
  });
}

function nameOf(metric: MetricSummary): string {
  return metric.scope === null ? metric.title : `${metric.title} (${metric.scope})`;
}
