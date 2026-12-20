import type { MetricFigure } from '@lpm/shared';

import { familyOf } from '../../logic/metrics/format-figures.js';
import styles from './FigureIcon.module.css';

const MARK_ICON_SIZE = { small: 13, normal: 16, large: 20 } as const;

/**
 * A figure's mark on a tinted square, in the hue of its family: the accent for
 * who has the item and for the board's work, the second hue for what people
 * make of an item.
 *
 * The square is what makes a column of numbers scannable at a glance — the eye
 * finds the star before it reads "Favourites" — and the hues sort them without
 * a colour per figure anybody has to learn. A board count that wants looking
 * at — anything blocked, anything late — turns the warning hue instead.
 */
export function FigureMark({
  figure,
  size = 'normal',
  alert = false,
}: {
  figure: MetricFigure;
  size?: keyof typeof MARK_ICON_SIZE;
  alert?: boolean;
}): React.JSX.Element {
  return (
    <span
      className={styles.mark}
      data-family={familyOf(figure)}
      data-size={size}
      data-alert={alert ? 'true' : undefined}
    >
      <FigureIcon figure={figure} size={MARK_ICON_SIZE[size]} />
    </span>
  );
}

/**
 * A mark for each figure a tracked item has.
 *
 * So a row of numbers can be told apart before any label is read: a star is
 * favourites, an eye is visitors, a thumb is a vote. Always beside the figure's
 * name, never instead of it — the mark is a quicker way in, not the only one.
 *
 * Drawn on the same terms as `ui/icons.tsx`: one sixteen-unit box, one stroke
 * weight, round caps, so a row of them reads as one set.
 */
export function FigureIcon({
  figure,
  size = 16,
}: {
  figure: MetricFigure;
  size?: number;
}): React.JSX.Element {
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
      focusable={false}
    >
      {MARKS[figure]}
    </svg>
  );
}

/** A person, which subscribers and lifetime subscribers both start from. */
const PERSON = (
  <>
    <circle cx="6.4" cy="5.2" r="2.3" />
    <path d="M2.4 13.2c0-2.4 1.8-4.1 4-4.1s4 1.7 4 4.1" />
  </>
);

/** A thumb up. Turned over, it is a thumb down. */
const THUMB = (
  <>
    <path d="M5 7.2v6.3H2.8V7.2z" />
    <path d="M5 7.2l2.6-4.6c.9 0 1.5.7 1.4 1.6l-.4 2.4h3.6a1.3 1.3 0 0 1 1.3 1.5l-.8 4.2a1.4 1.4 0 0 1-1.4 1.2H5" />
  </>
);

/** A page of a calendar, which a week closed and a date missed both start from. */
const CALENDAR = (
  <>
    <rect x="2.6" y="3.4" width="10.8" height="10.2" rx="1.6" />
    <path d="M2.6 6.6h10.8" />
    <path d="M5.4 2v2.6" />
    <path d="M10.6 2v2.6" />
  </>
);

const MARKS: Readonly<Record<MetricFigure, React.JSX.Element>> = {
  // A person and a plus: somebody who has it now.
  subscribers: (
    <>
      {PERSON}
      <path d="M12.6 5.2v4.2" />
      <path d="M10.5 7.3h4.2" />
    </>
  ),
  // Two people: everybody who ever has.
  lifetimeSubscribers: (
    <>
      {PERSON}
      <circle cx="11.2" cy="4.8" r="1.9" />
      <path d="M11.4 8.8c1.5.3 2.4 1.7 2.4 3.6" />
    </>
  ),
  favourites: (
    <path d="M8 2.4 9.53 6.3l4.18.25-3.24 2.65 1.06 4.05L8 11l-3.53 2.25 1.06-4.05-3.24-2.65 4.18-.25z" />
  ),
  // The star kept inside a ring: every favourite it has ever had.
  lifetimeFavourites: (
    <>
      <circle cx="8" cy="8" r="6.2" />
      <path d="M8 4.4l.88 2.39 2.54.1-1.99 1.57.69 2.45L8 9.5l-2.12 1.41.69-2.45-1.99-1.57 2.54-.1z" />
    </>
  ),
  visitors: (
    <>
      <path d="M1.8 8s2.3-4.3 6.2-4.3S14.2 8 14.2 8s-2.3 4.3-6.2 4.3S1.8 8 1.8 8z" />
      <circle cx="8" cy="8" r="1.8" />
    </>
  ),
  likes: THUMB,
  dislikes: <g transform="rotate(180 8 8)">{THUMB}</g>,
  comments: (
    <path d="M4 2.5h8a1.5 1.5 0 0 1 1.5 1.5v5.5A1.5 1.5 0 0 1 12 11H7.2l-2.7 2.4V11H4a1.5 1.5 0 0 1-1.5-1.5V4A1.5 1.5 0 0 1 4 2.5z" />
  ),
  // A medal on its ribbon.
  awards: (
    <>
      <circle cx="8" cy="10.2" r="3.3" />
      <path d="M5.9 7.6 4.4 2.4h2.6L8 5.1l1-2.7h2.6l-1.5 5.2" />
    </>
  ),
  // A ring with nothing in it yet: work still to finish.
  openCards: <circle cx="8" cy="8" r="5.8" />,
  // The same ring, ticked.
  closedCards: (
    <>
      <circle cx="8" cy="8" r="5.8" />
      <path d="M5.4 8.2 7.2 10l3.4-3.8" />
    </>
  ),
  // The ring, playing: under way.
  cardsInProgress: (
    <>
      <circle cx="8" cy="8" r="5.8" />
      <path d="M6.8 5.7v4.6L10.3 8z" />
    </>
  ),
  daysInProgress: (
    <>
      <circle cx="8" cy="8" r="5.8" />
      <path d="M8 4.8V8l2.2 1.5" />
    </>
  ),
  // A week on the calendar, ticked.
  closedThisWeek: (
    <>
      {CALENDAR}
      <path d="M5.8 10.2 7.3 11.6l2.9-2.9" />
    </>
  ),
  // No way through.
  blockedCards: (
    <>
      <path d="M5.6 2.2h4.8l3.4 3.4v4.8l-3.4 3.4H5.6l-3.4-3.4V5.6z" />
      <path d="M5.4 8h5.2" />
    </>
  ),
  // The calendar, with a warning on it.
  overdueCards: (
    <>
      {CALENDAR}
      <path d="M8 8.4v2.1" />
      <path d="M8 12.3h.01" />
    </>
  ),
};
