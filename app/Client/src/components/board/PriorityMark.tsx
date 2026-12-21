import { describeCardPriority, type CardPriority } from '@lpm/shared';

import { joinClassNames } from '../../lib/join-class-names.js';
import { PriorityIcon } from '../ui/index.js';
import styles from './PriorityMark.module.css';

const TONE: Readonly<Record<CardPriority, string | undefined>> = {
  highest: styles.highest,
  high: styles.high,
  medium: styles.medium,
  low: styles.low,
};

/**
 * How urgent a card is, as a mark and a colour that can be read at a glance.
 *
 * The shape and the colour say the same thing twice, so somebody who cannot
 * tell the colours apart still reads it: red twice up for highest, orange up for
 * high, yellow level for medium, blue down for low. On a board chip the mark
 * stands alone and its name is what a hover and a screen reader get; in the
 * task list the name is written beside it.
 */
export function PriorityMark({
  priority,
  withName = false,
}: {
  readonly priority: CardPriority;
  /** Whether the name is written beside the mark rather than only said on hover. */
  readonly withName?: boolean;
}): React.JSX.Element {
  const name = `${describeCardPriority(priority)} priority`;

  return (
    <span
      className={joinClassNames(styles.mark, TONE[priority])}
      title={name}
      role="img"
      aria-label={name}
    >
      <PriorityIcon priority={priority} size={16} />
      {withName && (
        <span className={styles.name} aria-hidden>
          {describeCardPriority(priority)}
        </span>
      )}
    </span>
  );
}
