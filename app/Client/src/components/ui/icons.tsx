import type { CardPriority } from '@lpm/shared';

/**
 * The marks more than one screen draws.
 *
 * Inline SVG on the same terms as `nav-icons.tsx` and `doc-icons.tsx`: a
 * handful of shapes, they never change independently of the code using them,
 * and a font would be a network request and a flash of missing glyphs for a few
 * strokes. They live here rather than beside one screen because more than one
 * screen needs them, and a second copy is how two bins become different bins.
 */

/**
 * A bin. What every control that takes something away is marked with.
 *
 * Always a bin, never a cross. A cross means dismiss, close, or put this panel
 * away — and a control marked with one that instead destroys something is
 * indistinguishable from one that does not, at exactly the moment somebody is
 * about to lose work. The colour says it is dangerous; the mark says what kind
 * of dangerous.
 *
 * Sized by the caller rather than by CSS. It is drawn at sixteen beside a
 * document's title and at twelve inside a chip, and a mark scaled by a
 * stylesheet keeps the stroke weight of the size it was drawn for — which is
 * how one of a set of icons ends up heavier than the rest.
 *
 * The two ribs are what stop it reading as a cup at these sizes.
 *
 * Drawn from 2.5 to 13.5 rather than from 3.2 to 14.2, so the ink is centred on
 * the box rather than sitting seven tenths below it. A bin is top-heavy — a lid
 * across the top and a body tapering under it — so centring the box leaves the
 * mark low, which shows up the moment it sits in a row beside a checkbox.
 */
/**
 * What every mark here is drawn with.
 *
 * One box, one stroke weight and one set of caps, which is what makes a row of
 * them read as one set rather than as three icons that ended up together.
 */
function shared(size: number) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.4,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    focusable: false,
  } as const;
}

export function TrashIcon({ size = 16 }: { size?: number }): React.JSX.Element {
  return (
    <svg {...shared(size)}>
      <path d="M2.5 3.8h11" />
      <path d="M6.2 3.8V2.5h3.6v1.3" />
      <path d="M4 3.8l.6 8.6a1.2 1.2 0 0 0 1.2 1.1h4.4a1.2 1.2 0 0 0 1.2-1.1L12 3.8" />
      <path d="M6.6 6.7v4.2" />
      <path d="M9.4 6.7v4.2" />
    </svg>
  );
}

/**
 * A plus. What every control that makes a new thing is marked with.
 *
 * Two strokes crossing at the centre of the box, so the mark is centred by its
 * own geometry — see the note on the bin about why that is worth stating.
 */
export function PlusIcon({ size = 16 }: { size?: number }): React.JSX.Element {
  return (
    <svg {...shared(size)}>
      <path d="M8 3.2v9.6" />
      <path d="M3.2 8h9.6" />
    </svg>
  );
}

/**
 * A pencil. What every control that changes a thing in place is marked with.
 *
 * Drawn corner to corner, tip at the bottom left, so it fills the box on the
 * diagonal and reads at twelve pixels — a smaller pencil parallel to an edge is
 * a smudge at this size. The short stroke across it is the ferrule, which is
 * what stops it reading as an arrow.
 *
 * Ink runs 2.4 to 13.6 both ways, so it is centred on the box like the others.
 */
export function PencilIcon({ size = 16 }: { size?: number }): React.JSX.Element {
  return (
    <svg {...shared(size)}>
      <path d="M11.1 2.4a1.8 1.8 0 0 1 2.5 2.5L5.7 12.8l-3.3.8.8-3.3z" />
      <path d="M9.9 3.6 12.4 6.1" />
    </svg>
  );
}

/**
 * A disk. What a control that keeps something for later is marked with.
 *
 * Not one of the three the mark rule enforces. The square with its shutter cut
 * out of the top edge and a label across the bottom, which is what "save" has
 * looked like long after anybody saw the thing it was drawn from. Ink runs 2.4
 * to 13.6, centred on its box like the others.
 */
export function SaveIcon({ size = 16 }: { size?: number }): React.JSX.Element {
  return (
    <svg {...shared(size)}>
      <path d="M3.4 2.4h7.6l2.6 2.6v7.6a1 1 0 0 1-1 1H3.4a1 1 0 0 1-1-1V3.4a1 1 0 0 1 1-1z" />
      <path d="M5.2 2.4v3.4h5V2.4" />
      <path d="M4.8 13.6V9.6h6.4v4" />
    </svg>
  );
}

/**
 * A cross. What a control that closes a panel is marked with.
 *
 * Not one of the three the mark rule enforces: closing makes nothing and takes
 * nothing away. Two strokes crossing at the centre, ink 3.6 to 12.4 both ways,
 * so it is centred on its own box like the others and a touch smaller than the
 * plus — a cross drawn to the same reach reads heavier, because its strokes are
 * the diagonal of the box.
 */
export function CloseIcon({ size = 16 }: { size?: number }): React.JSX.Element {
  return (
    <svg {...shared(size)}>
      <path d="M3.6 3.6 12.4 12.4" />
      <path d="M12.4 3.6 3.6 12.4" />
    </svg>
  );
}

/**
 * An arrow into a tray. What a control that hands somebody a file is marked
 * with.
 *
 * Not one of the three the mark rule enforces — a download makes nothing,
 * changes nothing and takes nothing away. It is here because it is drawn on
 * more than one screen's worth of rows and belongs to the same set: one box,
 * one stroke weight, one set of caps.
 *
 * Ink runs 2.4 to 13.6, so it is centred on its own box like the others.
 */
export function DownloadIcon({ size = 16 }: { size?: number }): React.JSX.Element {
  return (
    <svg {...shared(size)}>
      <path d="M8 2.4v7.4" />
      <path d="M4.8 7 8 10.2 11.2 7" />
      <path d="M2.8 11.4v1.2a1 1 0 0 0 1 1h8.4a1 1 0 0 0 1-1v-1.2" />
    </svg>
  );
}

/**
 * A circling arrow. What a control that fetches something again is marked
 * with.
 *
 * Not one of the three the mark rule enforces — it makes, changes and takes
 * away nothing. Most of a circle, clockwise, with its head at the top right,
 * where the eye expects the turn to come round. Ink runs 3 to 13 across and
 * 2.3 to 13.4 down, so it sits centred on its box like the others.
 */
export function RefreshIcon({ size = 16 }: { size?: number }): React.JSX.Element {
  return (
    <svg {...shared(size)}>
      <path d="M13 8.4A5 5 0 1 1 11.54 4.86" />
      <path d="M11.54 2.26v2.6h-2.6" />
    </svg>
  );
}

/**
 * A pushpin. What a control that keeps a choice on one thing, whatever the
 * rest are set to, is marked with.
 *
 * Not one of the three the mark rule enforces. Upright, head across the top,
 * the body widening to its collar and the needle under it, so it reads at
 * twelve pixels where a pin on the slant is a smudge. Ink runs 2.4 to 13.6
 * down, centred on its box like the others.
 */
export function PinIcon({ size = 16 }: { size?: number }): React.JSX.Element {
  return (
    <svg {...shared(size)}>
      <path d="M5.4 2.4h5.2" />
      <path d="M6.4 2.4v3.8L4.2 9.2h7.6L9.6 6.2V2.4" />
      <path d="M8 9.2v4.4" />
    </svg>
  );
}

/**
 * A tick. What a card that is done is marked with.
 *
 * Not one of the three the mark rule enforces: it is a state, not a control.
 * Short stroke down and a long one up, ink 3 to 13 across and 4.2 to 11.8 down,
 * so it sits centred on its box like the others.
 */
export function CheckIcon({ size = 16 }: { size?: number }): React.JSX.Element {
  return (
    <svg {...shared(size)}>
      <path d="M3 8.4 6.4 11.8 13 4.2" />
    </svg>
  );
}

/**
 * How urgent a card is, drawn so it can be told at a glance.
 *
 * Up for the urgent ones — twice for highest — level for medium, and down for
 * low: the shape says it before the colour does, so a reader who cannot tell
 * the colours apart still can. Every shape is centred on its box.
 */
const PRIORITY_STROKES: Readonly<Record<CardPriority, readonly string[]>> = {
  highest: ['M3.6 8.2 8 3.8l4.4 4.4', 'M3.6 12.4 8 8l4.4 4.4'],
  high: ['M3.6 10.2 8 5.8l4.4 4.4'],
  medium: ['M3.4 6.2h9.2', 'M3.4 9.8h9.2'],
  low: ['M3.6 5.8 8 10.2l4.4-4.4'],
};

export function PriorityIcon({
  priority,
  size = 16,
}: {
  readonly priority: CardPriority;
  readonly size?: number;
}): React.JSX.Element {
  return (
    <svg {...shared(size)}>
      {PRIORITY_STROKES[priority].map((stroke) => (
        <path key={stroke} d={stroke} />
      ))}
    </svg>
  );
}

/**
 * How wide the triangle is drawn across the box, in the box's own units.
 *
 * It fills the box rather than sitting inside it. The mark this replaces was
 * the characters ▾ and ▸, both named SMALL TRIANGLE, and drawn on a canvas at
 * sixteen pixels they measure 7×5 and 6×5 — a third of the room a font gives
 * them. That is why four screens each reserved a different width for the same
 * arrow and none of them changed how large it looked: the size was the font's
 * to decide, not theirs.
 */
const CHEVRON_ACROSS = 16;

/** From the flat edge to the point, leaving it wider than it is deep. */
const CHEVRON_DEEP = 10;

/** What is left of the square either side of the triangle, to centre it. */
const CHEVRON_INSET = (CHEVRON_ACROSS - CHEVRON_DEEP) / 2;

const POINTING_DOWN = `M0 ${String(CHEVRON_INSET)} H${String(CHEVRON_ACROSS)} L${String(CHEVRON_ACROSS / 2)} ${String(CHEVRON_INSET + CHEVRON_DEEP)} Z`;

const POINTING_RIGHT = `M${String(CHEVRON_INSET)} 0 L${String(CHEVRON_INSET + CHEVRON_DEEP)} ${String(CHEVRON_ACROSS / 2)} L${String(CHEVRON_INSET)} ${String(CHEVRON_ACROSS)} Z`;

/**
 * Whether the thing this sits on is open: down when it is, along when it is not.
 *
 * Filled, and so the one mark here that does not go through `shared`. The rest
 * are actions — a bin, a plus, a pencil — and a stroked outline is what tells
 * somebody they are things to press. This is not an action but a state, it is
 * drawn as small as ten pixels in a legend chip, and a 1.4px outline round a
 * ten-pixel triangle is a smudge with a hole in it. A solid disclosure triangle
 * is also what every list somebody has ever opened uses.
 *
 * Square whatever the size, so turning it does not shift what follows it along.
 * The characters got that for free from a monospace face; a drawn mark has to
 * be given it.
 *
 * Sized by the caller, like every mark here, and given a class rather than a
 * colour: the four screens that draw one want four different colours and the
 * same arrow.
 */
export function ChevronIcon({
  isOpen,
  size = 16,
  className,
}: {
  readonly isOpen: boolean;
  readonly size?: number;
  readonly className?: string;
}): React.JSX.Element {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox={`0 0 ${String(CHEVRON_ACROSS)} ${String(CHEVRON_ACROSS)}`}
      fill="currentColor"
      aria-hidden
      focusable={false}
    >
      <path d={isOpen ? POINTING_DOWN : POINTING_RIGHT} />
    </svg>
  );
}
