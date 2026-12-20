'use client';

import { memo, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../lib/utils.js';
import { useChartStable } from './chart-context.js';
import { intFmt } from './chart-formatters.js';
import utility from '../utilities.module.css';

export interface YAxisProps {
  /**
   * How many values to aim for. The same number given to `Grid`'s
   * `numTicksRows` puts a value beside every grid line. Default: 4.
   */
  numTicks?: number;
  /**
   * Every value's label at once, so a formatter can tell when a short form
   * would say two different values the same way. Default: grouped digits.
   */
  formatValues?: (values: number[]) => string[];
}

/** Grouped digits: `35,200`. */
function formatEach(values: number[]): string[] {
  return values.map(intFmt);
}

/**
 * The values up the left of a line chart, one beside each horizontal grid
 * line, in the left margin.
 *
 * Not part of the bklit kit as vendored; written here in its manner, as a
 * layer over the plot rather than inside its SVG, as `XAxis` is.
 */
export function YAxis(props: YAxisProps) {
  const { containerRef } = useChartStable();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const container = containerRef.current;
  if (!(mounted && container)) {
    return null;
  }

  return <YAxisInner {...props} container={container} />;
}

const YAxisInner = memo(function YAxisInner({
  numTicks = 4,
  formatValues = formatEach,
  container,
}: YAxisProps & { container: HTMLDivElement }) {
  const { yScale, margin, innerHeight } = useChartStable();
  const scale = yScale as typeof yScale & { ticks?: (count: number) => number[] };
  const values = (scale.ticks?.(numTicks) ?? []).filter((value) => {
    const y = yScale(value);
    return y != null && Number.isFinite(y) && y >= -1 && y <= innerHeight + 1;
  });
  const labels = formatValues(values);

  return createPortal(
    <div className={cn(utility['pointer-events-none'], utility.absolute, utility['inset-0'])}>
      {values.map((value, index) => (
        <div
          className={utility.absolute}
          key={value}
          style={{
            left: 0,
            width: Math.max(0, margin.left - 8),
            top: margin.top + (yScale(value) ?? 0),
            transform: 'translateY(-50%)',
            textAlign: 'right',
          }}
        >
          <span
            className={cn(
              utility['whitespace-nowrap'],
              utility['text-chart-label'],
              utility['text-xs'],
            )}
          >
            {labels[index] ?? intFmt(value)}
          </span>
        </div>
      ))}
    </div>,
    container,
  );
});

YAxis.displayName = 'YAxis';

export default YAxis;
