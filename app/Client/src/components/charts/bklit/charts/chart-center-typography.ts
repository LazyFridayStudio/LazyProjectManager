import { cn } from '../lib/utils.js';
import utility from '../utilities.module.css';

/**
 * Fluid typography for pie / ring / gauge center labels.
 *
 * Uses CSS container query units (`cqw`) so values scale with the center
 * hole — not the viewport — which keeps stat text readable on small charts.
 */
export const chartCenterContainerClassName = cn(
  utility['center-container'],
  utility['size-full'],
  utility['min-w-0'],
);

/** Primary stat — ~22% of center width, clamped between text-sm and text-3xl. */
export const chartCenterValueClassName = cn(
  utility['font-bold'],
  utility['tabular-nums'],
  utility['leading-none'],
  utility['center-value-size'],
);

/** Supporting label — ~9% of center width, clamped between 10px and text-xs. */
export const chartCenterLabelClassName = cn(
  utility['max-w-full'],
  utility.truncate,
  utility['leading-tight'],
  utility['center-label-size'],
);
