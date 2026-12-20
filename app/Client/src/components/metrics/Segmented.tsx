import { useLayoutEffect, useRef } from 'react';

import { joinClassNames } from '../../lib/join-class-names.js';
import { glide } from '../ui/index.js';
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
 * The picked part is marked plain grey, so the figures keep the colour on the
 * panel, and the mark slides along to the part picked next rather than
 * jumping there, so the eye follows the choice.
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
  const group = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLSpanElement>(null);

  usePickedMark(group, mark, value);

  return (
    <div ref={group} className={styles.segmented} role="group" aria-label={label}>
      <span ref={mark} className={styles.segmentMark} aria-hidden />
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

/**
 * Keeps the mark under the picked part: put there as the switch is drawn and
 * whenever it is resized, and slid there when the pick changes.
 */
function usePickedMark(
  group: React.RefObject<HTMLDivElement | null>,
  mark: React.RefObject<HTMLSpanElement | null>,
  value: string,
): void {
  const wasAt = useRef<{ left: number; width: number } | null>(null);

  useLayoutEffect(() => {
    const box = group.current;
    const marker = mark.current;

    if (box === null || marker === null) {
      return undefined;
    }

    const place = (): { left: number; width: number } | null => {
      const picked = box.querySelector<HTMLElement>('[aria-pressed="true"]');

      const spot = picked === null ? null : { left: picked.offsetLeft, width: picked.offsetWidth };

      putMark(marker, spot);

      return spot;
    };

    const from = wasAt.current;
    const spot = place();

    if (from !== null && spot !== null) {
      glide(marker, from);
    }

    wasAt.current = spot;

    const observer = new ResizeObserver(() => {
      wasAt.current = place();
    });

    observer.observe(box);

    return () => {
      observer.disconnect();
    };
  }, [group, mark, value]);
}

/** Writes where the mark is drawn, or takes it away when nothing is picked. */
function putMark(marker: HTMLElement, spot: { left: number; width: number } | null): void {
  const where = {
    '--mark-left': spot === null ? '' : `${String(spot.left)}px`,
    '--mark-width': spot === null ? '' : `${String(spot.width)}px`,
  };

  for (const [name, value] of Object.entries(where)) {
    if (value === '') marker.style.removeProperty(name);
    else marker.style.setProperty(name, value);
  }
}
