import type { LayoutBlockKind } from '@lpm/shared';

import styles from './FigureIcon.module.css';

/** What the Add dialog offers that is not a figure: a block that lays the tab out, or a Workshop choice. */
export type LayoutMarkKind = LayoutBlockKind | 'items' | 'overview';

const MARK_ICON_SIZE = { small: 13, normal: 16 } as const;

/**
 * The mark of something the tab can hold that is not one figure, on the same
 * tinted square a figure's mark sits on, so the Add dialog reads as one set.
 *
 * Layout blocks are tinted in the label's colour, being no figure's; the
 * Workshop choices in the subscribers' orange, which is what they count.
 */
export function LayoutMark({
  kind,
  size = 'normal',
}: {
  kind: LayoutMarkKind;
  size?: keyof typeof MARK_ICON_SIZE;
}): React.JSX.Element {
  const isWorkshop = kind === 'items' || kind === 'overview';

  return (
    <span
      className={styles.mark}
      data-size={size}
      style={
        {
          '--figure': isWorkshop ? 'var(--color-figure-orange)' : 'var(--color-label)',
        } as React.CSSProperties
      }
    >
      <LayoutIcon kind={kind} size={MARK_ICON_SIZE[size]} />
    </span>
  );
}

/** Drawn on the same terms as `FigureIcon`: one sixteen-unit box, one stroke weight, round caps. */
function LayoutIcon({ kind, size }: { kind: LayoutMarkKind; size: number }): React.JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {PATHS[kind]}
    </svg>
  );
}

const PATHS: Readonly<Record<LayoutMarkKind, React.JSX.Element>> = {
  // A dashed line across.
  divider: <path d="M1.5 8h2.5M6.75 8h2.5M12 8h2.5" />,
  // A dashed line down.
  verticalDivider: <path d="M8 1.5v2.5M8 6.75v2.5M8 12v2.5" />,
  // A capital H.
  heading: <path d="M4 3v10M12 3v10M4 8h8" />,
  // A page with lines on it.
  note: (
    <>
      <rect x="3" y="2" width="10" height="12" rx="1.5" />
      <path d="M5.5 5.5h5M5.5 8h5M5.5 10.5h3" />
    </>
  ),
  // A target.
  goal: (
    <>
      <circle cx="8" cy="8" r="5.75" />
      <circle cx="8" cy="8" r="2.75" />
      <circle cx="8" cy="8" r="0.5" fill="currentColor" />
    </>
  ),
  // Two items, one behind the other.
  items: (
    <>
      <rect x="2.5" y="5" width="8.5" height="8.5" rx="1.5" />
      <path d="M5 2.5h7a1.5 1.5 0 0 1 1.5 1.5v7" />
    </>
  ),
  // A sum.
  overview: <path d="M12 3.5H4.5L9 8l-4.5 4.5H12" />,
};
