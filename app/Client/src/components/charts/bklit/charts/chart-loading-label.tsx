'use client';

import { motion } from 'motion/react';
import { cn } from '../lib/utils.js';
import { ShimmeringText } from '../components/shimmering-text.js';
import {
  LINE_LOADING_PULSE_EASE,
  LOADING_LABEL_EXIT_S,
  LOADING_LABEL_EXIT_Y_PX,
} from './line-loading-timing.js';
import utility from '../utilities.module.css';

export interface ChartLoadingLabelProps {
  /** Label shown centered over the chart. */
  text?: string;
  className?: string;
  /** Animate down, fade, and blur during loading → ready handoff. */
  exiting?: boolean;
}

export function ChartLoadingLabel({
  text = 'Loading',
  className,
  exiting = false,
}: ChartLoadingLabelProps) {
  if (!text.trim()) {
    return null;
  }

  return (
    <motion.div
      animate={{
        y: exiting ? LOADING_LABEL_EXIT_Y_PX : 0,
        opacity: exiting ? 0 : 1,
        filter: exiting ? 'blur(2px)' : 'blur(0px)',
      }}
      aria-live="polite"
      className={cn(
        utility['pointer-events-none'],
        utility.absolute,
        utility['inset-0'],
        utility.flex,
        utility['items-center'],
        utility['justify-center'],
        className,
      )}
      initial={false}
      role="status"
      transition={{
        duration: LOADING_LABEL_EXIT_S,
        ease: [...LINE_LOADING_PULSE_EASE],
      }}
    >
      <ShimmeringText
        className={cn(
          utility['font-medium'],
          utility['text-sm'],
          utility['tracking-wide'],
          utility['shimmer-base'],
          utility['shimmer-highlight'],
        )}
        text={text}
      />
    </motion.div>
  );
}

export default ChartLoadingLabel;
