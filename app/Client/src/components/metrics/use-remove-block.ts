import { describeLayoutBlockKind, type LayoutBlock, type MetricSummary } from '@lpm/shared';

import { describeFailure } from '../../api/failure-messages.js';
import { useRemoveLayoutBlock, useRemoveMetric } from '../../logic/metrics/use-metrics.js';
import { useDisplay } from '../ui/index.js';

/** Taking a block off the tab: what asks first and then does it, and whether it is under way. */
export interface Removal {
  readonly start: () => void;
  readonly isPending: boolean;
}

/**
 * Stops tracking a measure, once asked. The question says the readings go with
 * it and wait in the bin: the history is the one part nobody can get back.
 *
 * The same from the bin in its panel and the bin on its block, so the two
 * cannot come to ask different questions.
 */
export function useStopTracking(metric: MetricSummary, onRemoved?: () => void): Removal {
  const remove = useRemoveMetric();
  const display = useDisplay();
  const name = metric.scope === null ? metric.title : `${metric.title} (${metric.scope})`;

  return {
    isPending: remove.isPending,
    start: () => {
      void (async () => {
        const said = await display.askToConfirm({
          question: `Stop tracking ${name}?`,
          consequence: 'It goes to the bin with its history, for a week.',
          confirmLabel: 'Stop tracking',
        });

        if (!said) return;

        remove.mutate(
          { metricId: metric.id },
          {
            onSuccess: () => {
              onRemoved?.();
            },
            onError: (error) => {
              display.showError(describeFailure(error));
            },
          },
        );
      })();
    },
  };
}

/**
 * Takes a divider, heading, note or goal off the tab, once asked. Not binned:
 * it is a few words.
 */
export function useTakeOffTab(block: LayoutBlock, onRemoved?: () => void): Removal {
  const remove = useRemoveLayoutBlock();
  const display = useDisplay();
  const kind = describeLayoutBlockKind(block.kind).toLowerCase();

  return {
    isPending: remove.isPending,
    start: () => {
      void (async () => {
        const said = await display.askToConfirm({
          question: `Remove this ${kind}?`,
          consequence: 'It comes off the tab for everybody.',
          confirmLabel: 'Remove',
        });

        if (!said) return;

        remove.mutate(
          { blockId: block.id },
          {
            onSuccess: () => {
              onRemoved?.();
            },
            onError: (error) => {
              display.showError(describeFailure(error));
            },
          },
        );
      })();
    },
  };
}
