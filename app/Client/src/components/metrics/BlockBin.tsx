import type { LayoutBlock, MetricSummary } from '@lpm/shared';

import { TrashIcon } from '../ui/index.js';
import styles from './MetricsScreen.module.css';
import { useStopTracking, useTakeOffTab, type Removal } from './use-remove-block.js';

/** What a block on the tab holds: a measure, or a block laying the measures out. */
export type Piece =
  | { readonly kind: 'metric'; readonly metric: MetricSummary }
  | { readonly kind: 'layout'; readonly block: LayoutBlock };

/**
 * The bin on a block's corner while the tab is being changed: takes it off the
 * tab, once asked, as the bin in its panel does. A measure goes to the bin with
 * its history; a divider, heading, note or goal is a few words, and goes.
 *
 * Over the block's corner rather than in it, so it covers none of what the
 * block shows, and quiet until it is pointed at: a tab being arranged has one
 * on every block.
 */
export function BlockBin({ piece, name }: { piece: Piece; name: string }): React.JSX.Element {
  return piece.kind === 'metric' ? (
    <MetricBin metric={piece.metric} name={name} />
  ) : (
    <LayoutBin block={piece.block} name={name} />
  );
}

function MetricBin({ metric, name }: { metric: MetricSummary; name: string }): React.JSX.Element {
  return <Bin removal={useStopTracking(metric)} label={`Stop tracking ${name}`} />;
}

function LayoutBin({ block, name }: { block: LayoutBlock; name: string }): React.JSX.Element {
  return <Bin removal={useTakeOffTab(block)} label={`Remove ${name}`} />;
}

function Bin({ removal, label }: { removal: Removal; label: string }): React.JSX.Element {
  return (
    <button
      type="button"
      className={styles.bin}
      aria-label={label}
      title={label}
      disabled={removal.isPending}
      onClick={removal.start}
    >
      <TrashIcon size={12} />
    </button>
  );
}
