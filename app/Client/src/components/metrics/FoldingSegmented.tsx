import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { joinClassNames } from '../../lib/join-class-names.js';
import { resize } from '../ui/index.js';
import styles from './MetricDialog.module.css';
import { Segmented, type SegmentedOption } from './Segmented.js';

/** How long an opened switch waits, left alone, before it folds again. */
const FOLDS_AFTER_MS = 3000;

/** Where a key goes once the switch has turned: into it, or back to the folded part. */
type FocusAfter = 'picked' | 'folded' | null;

/**
 * A switch that rests folded to the part picked, and opens to all of them when
 * pressed: the range in the tab's heading, read all the time and changed now
 * and then, so it takes the room of one part rather than eight.
 *
 * Picking a part folds it again at once, and so does Escape. Left alone, it
 * folds after a few seconds: counted again from when the pointer leaves it,
 * and not while a key is moving through it. It unrolls and rolls back up
 * rather than jumping between the two.
 */
export function FoldingSegmented<TId extends string>({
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
  const box = useRef<HTMLSpanElement>(null);
  const pointedAt = useRef(false);
  const fold = useFold(box, pointedAt);
  const picked = options.find((option) => option.id === value) ?? options[0];

  return (
    <span
      ref={box}
      className={styles.fold}
      onPointerEnter={() => {
        pointedAt.current = true;
      }}
      onPointerLeave={() => {
        pointedAt.current = false;
        fold.waitAgain();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && fold.isOpen) fold.turn(false);
      }}
    >
      {fold.isOpen ? (
        <Segmented
          label={label}
          options={options}
          value={value}
          onChange={(next) => {
            onChange(next);
            fold.turn(false);
          }}
        />
      ) : (
        <span className={styles.segmented}>
          <button
            type="button"
            className={joinClassNames(styles.segment, styles.segmentFolded)}
            aria-expanded={false}
            title={`${label}: ${picked?.title ?? ''}. Press to change`}
            onClick={(event) => {
              // Pressed with a key: the key goes on into the switch.
              fold.turn(true, event.detail === 0 ? 'picked' : null);
            }}
          >
            {picked?.label}
          </button>
        </span>
      )}
    </span>
  );
}

/**
 * Whether the switch is open, what turns it, and the wait before it folds by
 * itself: its width carried across each turn, and a key that was in it kept
 * in it.
 */
function useFold(
  box: React.RefObject<HTMLSpanElement | null>,
  pointedAt: React.RefObject<boolean>,
): {
  readonly isOpen: boolean;
  readonly turn: (open: boolean, focus?: FocusAfter) => void;
  readonly waitAgain: () => void;
} {
  const [isOpen, setIsOpen] = useState(false);
  /** Bumped to start the wait again, from now. */
  const [quietSince, setQuietSince] = useState(0);
  const widthBefore = useRef<number | null>(null);
  const focusAfter = useRef<FocusAfter>(null);

  const turn = useCallback(
    (open: boolean, focus: FocusAfter = null): void => {
      const element = box.current;

      widthBefore.current = element?.getBoundingClientRect().width ?? null;
      // Folded with a key in it, the key goes back to the folded part rather than off the page.
      focusAfter.current =
        !open && element?.contains(document.activeElement) === true ? 'folded' : focus;
      setIsOpen(open);
    },
    [box],
  );

  useLayoutEffect(() => {
    const element = box.current;
    const fromPx = widthBefore.current;
    const focus = focusAfter.current;

    widthBefore.current = null;
    focusAfter.current = null;

    if (element === null) return;
    if (fromPx !== null) resize(element, fromPx);
    if (focus !== null) {
      element
        .querySelector<HTMLElement>(focus === 'picked' ? '[aria-pressed="true"]' : 'button')
        ?.focus();
    }
  }, [box, isOpen]);

  useEffect(() => {
    if (!isOpen) return undefined;

    let timer = 0;
    const wait = (): void => {
      timer = window.setTimeout(() => {
        const keyInside = box.current?.querySelector(':focus-visible') ?? null;
        const isHeld = pointedAt.current || keyInside !== null;

        if (isHeld) wait();
        else turn(false);
      }, FOLDS_AFTER_MS);
    };

    wait();

    return () => {
      window.clearTimeout(timer);
    };
  }, [box, isOpen, pointedAt, quietSince, turn]);

  return {
    isOpen,
    turn,
    waitAgain: () => {
      if (isOpen) setQuietSince((count) => count + 1);
    },
  };
}
