'use client';

import { type MotionValue, motion, useSpring } from 'motion/react';
import { memo, type RefObject, useLayoutEffect, useMemo, useRef } from 'react';
import { cn } from '../../lib/utils.js';
import utility from '../../utilities.module.css';

const TICKER_ITEM_HEIGHT = 24;
const TICKER_SPRING = { stiffness: 400, damping: 35 };
/** Full scroll stacks are skipped above this count — single label + instant updates. */
const COMPACT_TICKER_THRESHOLD = 60;

/**
 * Widths of a stack's `[data-ticker-item]` children, re-measured when the
 * items or loaded fonts change. Drives `width` toward the active item so the
 * pill hugs the current label instead of the longest one.
 */
function useActiveItemWidth(
  stackRef: RefObject<HTMLElement | null>,
  items: readonly unknown[],
  activeIndex: number,
  width: MotionValue<number>,
) {
  const widthsRef = useRef<number[]>([]);
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;

  // biome-ignore lint/correctness/useExhaustiveDependencies: items change the rendered stack, so re-measure
  useLayoutEffect(() => {
    let cancelled = false;
    const measure = (snap: boolean) => {
      const stack = stackRef.current;
      if (cancelled || !stack) {
        return;
      }
      widthsRef.current = Array.from(
        stack.querySelectorAll<HTMLElement>('[data-ticker-item]'),
        (node) => node.getBoundingClientRect().width,
      );
      const next = widthsRef.current[activeIndexRef.current];
      if (next === undefined) {
        return;
      }
      // First measure snaps so the pill never grows in from zero.
      if (snap) {
        width.jump(next);
      } else {
        width.set(next);
      }
    };
    measure(widthsRef.current.length === 0);
    void document.fonts?.ready.then(() => measure(false));
    return () => {
      cancelled = true;
    };
  }, [stackRef, items, width]);

  const target = widthsRef.current[activeIndex];
  if (target !== undefined) {
    width.set(target);
  }
}

export interface DateTickerProps {
  currentIndex: number;
  labels: string[];
  visible: boolean;
}

const DateTickerCompact = memo(function DateTickerCompact({
  currentIndex,
  labels,
}: Omit<DateTickerProps, 'visible'>) {
  const label = labels[currentIndex] ?? labels[0] ?? '';
  const labelItems = useMemo(() => [label], [label]);
  const stackRef = useRef<HTMLDivElement>(null);
  const width = useSpring(0, TICKER_SPRING);
  useActiveItemWidth(stackRef, labelItems, 0, width);

  return (
    <div
      className={cn(
        utility['overflow-hidden'],
        utility['rounded-full'],
        utility['bg-pill'],
        utility['px-4'],
        utility['py-1'],
        utility['text-pill'],
        utility['shadow-lg'],
      )}
    >
      <motion.div className={cn(utility.relative, utility['h-6'])} style={{ width }}>
        <motion.div
          className={cn(
            utility.absolute,
            utility['top-0'],
            utility['left-1_2'],
            utility.flex,
            utility['h-6'],
            utility['items-center'],
          )}
          ref={stackRef}
          style={{ x: '-50%' }}
        >
          <span
            className={cn(utility['whitespace-nowrap'], utility['font-medium'], utility['text-sm'])}
            data-ticker-item
          >
            {label}
          </span>
        </motion.div>
      </motion.div>
    </div>
  );
});

const DateTickerInner = memo(function DateTickerInner({
  currentIndex,
  labels,
}: Omit<DateTickerProps, 'visible'>) {
  // Parse labels into month and day parts
  const parsedLabels = useMemo(() => {
    return labels.map((label, index) => {
      const parts = label.split(' ');
      const month = parts[0] || '';
      const day = parts[1] || '';
      return { month, day, full: label, key: `${label}::${index}` };
    });
  }, [labels]);

  // Month segments: one entry per consecutive run (Jan → Feb → …), keyed by start index
  const monthSegments = useMemo(() => {
    const segments: { month: string; key: string; startIndex: number }[] = [];

    parsedLabels.forEach((label, index) => {
      const prev = segments.at(-1);
      if (!prev || prev.month !== label.month) {
        segments.push({
          month: label.month,
          key: `${label.month}-${index}`,
          startIndex: index,
        });
      }
    });

    return segments;
  }, [parsedLabels]);

  // Index into monthSegments for the current data point
  const currentMonthIndex = useMemo(() => {
    if (currentIndex < 0 || currentIndex >= parsedLabels.length) {
      return 0;
    }
    for (let i = monthSegments.length - 1; i >= 0; i--) {
      const segment = monthSegments[i];
      if (segment && segment.startIndex <= currentIndex) {
        return i;
      }
    }
    return 0;
  }, [currentIndex, parsedLabels.length, monthSegments]);

  // Track previous month index
  const prevMonthIndexRef = useRef(-1);

  // Animated Y offsets
  const dayY = useSpring(0, TICKER_SPRING);
  const monthY = useSpring(0, TICKER_SPRING);

  // Each stack's width follows its active item, so the pill resizes per label.
  const monthStackRef = useRef<HTMLDivElement>(null);
  const dayStackRef = useRef<HTMLDivElement>(null);
  const monthWidth = useSpring(0, TICKER_SPRING);
  const dayWidth = useSpring(0, TICKER_SPRING);
  useActiveItemWidth(monthStackRef, monthSegments, currentMonthIndex, monthWidth);
  useActiveItemWidth(dayStackRef, parsedLabels, currentIndex, dayWidth);

  dayY.set(-currentIndex * TICKER_ITEM_HEIGHT);

  if (currentMonthIndex >= 0) {
    const isFirstRender = prevMonthIndexRef.current === -1;
    const monthChanged = prevMonthIndexRef.current !== currentMonthIndex;
    if (isFirstRender || monthChanged) {
      monthY.set(-currentMonthIndex * TICKER_ITEM_HEIGHT);
      prevMonthIndexRef.current = currentMonthIndex;
    }
  }

  return (
    <div
      className={cn(
        utility['overflow-hidden'],
        utility['rounded-full'],
        utility['bg-pill'],
        utility['px-4'],
        utility['py-1'],
        utility['text-pill'],
        utility['shadow-lg'],
      )}
    >
      <div className={cn(utility.relative, utility['h-6'], utility['overflow-hidden'])}>
        <div
          className={cn(
            utility.flex,
            utility['items-center'],
            utility['justify-center'],
            utility['gap-1'],
          )}
        >
          {/* Month stack */}
          <motion.div
            className={cn(utility.relative, utility['h-6'], utility['overflow-hidden'])}
            style={{ width: monthWidth }}
          >
            <motion.div
              className={cn(
                utility.absolute,
                utility['top-0'],
                utility['left-1_2'],
                utility.flex,
                utility['flex-col'],
                utility['items-center'],
              )}
              ref={monthStackRef}
              style={{ x: '-50%', y: monthY }}
            >
              {monthSegments.map((segment) => (
                <div
                  className={cn(
                    utility.flex,
                    utility['h-6'],
                    utility['shrink-0'],
                    utility['items-center'],
                    utility['justify-center'],
                  )}
                  data-ticker-item
                  key={segment.key}
                >
                  <span
                    className={cn(
                      utility['whitespace-nowrap'],
                      utility['font-medium'],
                      utility['text-sm'],
                    )}
                  >
                    {segment.month}
                  </span>
                </div>
              ))}
            </motion.div>
          </motion.div>

          {/* Day stack */}
          <motion.div
            className={cn(utility.relative, utility['h-6'], utility['overflow-hidden'])}
            style={{ width: dayWidth }}
          >
            <motion.div
              className={cn(
                utility.absolute,
                utility['top-0'],
                utility['left-1_2'],
                utility.flex,
                utility['flex-col'],
                utility['items-center'],
              )}
              ref={dayStackRef}
              style={{ x: '-50%', y: dayY }}
            >
              {parsedLabels.map((label) => (
                <div
                  className={cn(
                    utility.flex,
                    utility['h-6'],
                    utility['shrink-0'],
                    utility['items-center'],
                    utility['justify-center'],
                  )}
                  data-ticker-item
                  key={label.key}
                >
                  <span
                    className={cn(
                      utility['whitespace-nowrap'],
                      utility['font-medium'],
                      utility['text-sm'],
                    )}
                  >
                    {label.day}
                  </span>
                </div>
              ))}
            </motion.div>
          </motion.div>
        </div>
      </div>
    </div>
  );
});

export function DateTicker({ currentIndex, labels, visible }: DateTickerProps) {
  if (!visible || labels.length === 0) {
    return null;
  }

  if (labels.length > COMPACT_TICKER_THRESHOLD) {
    return <DateTickerCompact currentIndex={currentIndex} labels={labels} />;
  }

  return <DateTickerInner currentIndex={currentIndex} labels={labels} />;
}

DateTicker.displayName = 'DateTicker';

export default DateTicker;
