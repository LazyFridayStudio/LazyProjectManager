import { joinClassNames } from '../../lib/join-class-names.js';
import { heldToReducedMotion } from '../ui/motion.js';
import styles from './Charts.module.css';

/**
 * What every bklit chart sits inside.
 *
 * Two things the vendored charts cannot supply for themselves. Their colours:
 * `.root` declares the `--chart-*` names they paint with, in this app's tokens.
 * And their manners: every tween in them asks the browser whether somebody
 * wants less movement — the same question `components/ui/motion.ts` asks for
 * the rest of the app — so a chart cannot be the one thing on the screen that
 * still springs into place.
 */
export function ChartRoot({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return heldToReducedMotion(
    <div className={joinClassNames(styles.root, className)}>{children}</div>,
  );
}
