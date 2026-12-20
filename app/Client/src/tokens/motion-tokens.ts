/**
 * How long things take to move, and the curve they move along.
 *
 * One set for the whole app. Before this, every stylesheet that wanted a fade
 * chose its own — 90ms here, 120ms there, `ease` on one and `ease-out` on the
 * next — which is a dozen slightly different fades and no way to change them
 * together. The motion helper in `components/ui/motion.ts` reads these for
 * everything that tweens, and the stylesheets read the same numbers as custom
 * properties for what is still pure CSS: a hover revealing a control.
 */

export const motionDurationMs = {
  /**
   * Something arriving: a dialog opening, a section unfolding, a message.
   *
   * Long enough to see where it came from, short enough that nobody waits on
   * it. Past about a quarter of a second a panel opening starts to feel like a
   * panel loading.
   */
  arrive: 200,
  /**
   * Something going away. Shorter than arriving, because once somebody has
   * dismissed a thing they are already looking at what is under it.
   */
  leave: 140,
  /** A hover or a drop mark answering the pointer, which must not lag behind it. */
  hint: 100,
  /**
   * A block landing on a screen that has just opened, such as a tile on the
   * Metrics tab.
   *
   * Longer than a dialog arriving, because nobody is waiting on any one block:
   * the screen is there from the first frame, and each block coming to rest is
   * what makes it read as arriving rather than as loading.
   */
  land: 520,
  /** A line drawing itself, a bar filling, a divider running out to its ends. */
  draw: 900,
  /** A figure counting up to what it reads. */
  count: 1100,
  /** Something small snapping into place once what it belongs to has: a change, a dot. */
  pop: 380,
  /**
   * Between one block of a wave and the next. Short, so a screen of thirty
   * blocks is all in place in well under a second.
   */
  stagger: 40,
  /**
   * A light running along a line, a bar or a divider once a screen has
   * arrived, to say what it shows is live. Slow enough to follow with the eye,
   * and gone before anybody wonders what it was.
   */
  glint: 1500,
  /**
   * Half a breath of a live dot's glow: in over this long, and out again over
   * the same. Slower than anything that moves somewhere, so it reads as alive
   * rather than as asking to be looked at.
   */
  breathe: 1700,
  /** A picture leaning in under the pointer: slow, so it reads as depth rather than as a click. */
  drift: 2400,
} as const;

/** Cubic béziers, as the four numbers both CSS and the motion helper take. */
export type CubicBezier = readonly [number, number, number, number];

export const motionEasing = {
  /** Fast out of the gate and settling gently: a thing coming to rest in place. */
  arrive: [0.2, 0, 0, 1],
  /** Slow to start and gone quickly: a thing picking up speed as it leaves. */
  leave: [0.4, 0, 1, 1],
  /** Out fast and a long, soft settle: a block landing, a figure counting. */
  land: [0.16, 1, 0.3, 1],
  /** An even hand through the middle: a line being drawn, a bar filling. */
  draw: [0.45, 0, 0.15, 1],
  /** A touch past where it rests and back: a small thing snapping into place. */
  pop: [0.34, 1.56, 0.64, 1],
  /** As slow into each end as out of it: a breath, not a movement. */
  breathe: [0.37, 0, 0.63, 1],
} as const satisfies Record<string, CubicBezier>;

/** A curve as CSS writes it. */
export function cubicBezierToCss(curve: CubicBezier): string {
  return `cubic-bezier(${curve.join(', ')})`;
}
