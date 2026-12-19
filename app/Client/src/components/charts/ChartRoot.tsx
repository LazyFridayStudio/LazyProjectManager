import { MotionConfig } from 'motion/react';

import { joinClassNames } from '../../lib/join-class-names.js';
import styles from './Charts.module.css';

/**
 * What every bklit chart sits inside.
 *
 * Two things the vendored charts cannot supply for themselves. Their colours:
 * `.root` declares the `--chart-*` names they paint with, in this app's tokens.
 * And their manners: `MotionConfig` makes every tween in them ask the browser
 * whether somebody wants less movement — the same question
 * `components/ui/motion.ts` asks for the rest of the app — so a chart cannot
 * be the one thing on the screen that still springs into place.
 */
export function ChartRoot({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <MotionConfig reducedMotion="user">
      <div className={joinClassNames(styles.root, className)}>{children}</div>
    </MotionConfig>
  );
}
