import { joinClassNames } from '../../lib/join-class-names.js';
import styles from './MetricDialog.module.css';

export interface SegmentedOption<TId extends string> {
  readonly id: TId;
  /** On the control: `30m`, `Combined`. */
  readonly label: string;
  /** Under the pointer and to a screen reader: `Last 30 minutes`. */
  readonly title: string;
}

/**
 * A choice of a few, as one control in parts rather than a row of buttons:
 * how far back an opened block looks, and whether its chart is one figure or
 * all of them.
 *
 * The picked part is plain grey, so the figures keep the colour on the panel.
 */
export function Segmented<TId extends string>({
  label,
  options,
  value,
  onChange,
}: {
  /** What the choice is, to a screen reader. */
  label: string;
  options: readonly SegmentedOption<TId>[];
  value: TId;
  onChange: (value: TId) => void;
}): React.JSX.Element {
  return (
    <div className={styles.segmented} role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          className={joinClassNames(styles.segment, option.id === value && styles.segmentPicked)}
          aria-pressed={option.id === value}
          title={option.title}
          onClick={() => {
            onChange(option.id);
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
