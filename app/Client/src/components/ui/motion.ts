import { animate as tweenNumber } from 'motion';
import { animate } from 'motion/mini';
import { MotionConfig } from 'motion/react';
import { createElement, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { DATE_LOCALE } from '../../lib/display-locale.js';
import { motionDurationMs, motionEasing } from '../../tokens/motion-tokens.js';

/**
 * Everything in the app that appears, disappears or changes size moves through
 * here.
 *
 * One place for three things that used to be decided per stylesheet: how long
 * a movement takes, the curve it takes it along, and whether somebody has asked
 * for less movement. Components name what is moving — a dialog, a menu, a
 * section unfolding — and this decides how. Nothing else imports the animation
 * library but the vendored charts, which tween through it themselves; the lint
 * config holds that line.
 *
 * Motion's small `animate`, which hands each tween straight to the browser's own
 * animations. The larger one keeps a record of every value it has set and
 * writes it back a frame later, which put a transform back on a panel after it
 * had been handed back to its stylesheet — and it refuses to tween between two
 * plain numbers written as strings, which is how every value here arrives when
 * it is read off the page.
 */

/**
 * What is moving, named for what it is rather than for how it moves.
 *
 * - `dialog`: a small modal, a question or a form, growing into place.
 * - `panel`: a card or an asset opened over the screen, rising into place.
 * - `swap`: a panel's contents giving way to another's, when one asset opens a
 *   linked one in its place.
 * - `fade`: a message arriving and leaving, deliberately without moving — a
 *   box whose edges are somewhere else for the first frames is a dismiss button
 *   somebody is aiming at and missing.
 * - `menu`: a list dropping open from the control that opened it.
 * - `reveal`: a section unfolding to its own height and folding away again.
 */
export type Movement = 'dialog' | 'panel' | 'swap' | 'fade' | 'menu' | 'reveal';

type Styles = Readonly<Record<string, string>>;

/** Anything a stylesheet draws: a box, or a shape inside a drawing. */
type Movable = HTMLElement | SVGElement;

/** Where a movement starts from when it arrives, and ends when it leaves. */
const HIDDEN: Readonly<Record<Exclude<Movement, 'reveal'>, Styles>> = {
  dialog: { opacity: '0', transform: 'translateY(0px) scale(0.97)', '--backdrop-shown': '0' },
  panel: { opacity: '0', transform: 'translateY(16px) scale(0.99)', '--backdrop-shown': '0' },
  swap: { opacity: '0', transform: 'translateX(12px)' },
  fade: { opacity: '0' },
  menu: { opacity: '0', transform: 'translateY(0px) scale(0.96)' },
};

/** Where every movement comes to rest: the element as its stylesheet draws it. */
const SHOWN: Readonly<Record<Exclude<Movement, 'reveal'>, Styles>> = {
  dialog: { opacity: '1', transform: 'translateY(0px) scale(1)', '--backdrop-shown': '1' },
  panel: { opacity: '1', transform: 'translateY(0px) scale(1)', '--backdrop-shown': '1' },
  swap: { opacity: '1', transform: 'translateX(0px)' },
  fade: { opacity: '1' },
  menu: { opacity: '1', transform: 'translateY(0px) scale(1)' },
};

/**
 * The tween each element is in the middle of, if any.
 *
 * Starting a new one stops the old one where it stands and carries on from
 * there, which is what lets a panel be closed while it is still opening — it
 * turns round from wherever it had got to rather than jumping to open first.
 */
const running = new WeakMap<Movable, ReturnType<typeof animate>>();

/**
 * Whether somebody has asked for less movement.
 *
 * Asked every time rather than once, so changing the setting takes effect on
 * the next thing that moves rather than on the next page load. With it on,
 * nothing tweens at all: things arrive and leave in a single frame, as they
 * did before any of this existed.
 */
export function prefersLessMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * What is inside held to the same setting, for tweens this file does not run.
 *
 * The vendored charts animate through the library's own components rather than
 * through the functions here, and those read `MotionConfig` rather than
 * `prefersLessMotion`. `user` is the same question asked their way, so a chart
 * cannot be the one thing on the screen that still springs into place for
 * somebody who asked for less movement.
 */
export function heldToReducedMotion(children: React.ReactNode): React.ReactElement {
  return createElement(MotionConfig, { reducedMotion: 'user' }, children);
}

/**
 * Moves an element into place from wherever it is now.
 *
 * From hidden if nothing was moving it, or from the middle of whatever it was
 * doing if something was — a menu opened again while it was still closing
 * comes back from where it had got to.
 */
export function arrive(element: HTMLElement, movement: Movement): void {
  const interrupted = halt(element);

  if (prefersLessMotion()) {
    settle(element);

    return;
  }

  const [hidden, shown] = endsOf(element, movement);
  const from = interrupted ? whereItIs(element, hidden) : hidden;

  // Written straight away rather than left to the tween's first frame, which
  // is a frame after this one: in between, the element would be drawn where it
  // is going and then snap back to set off.
  applyStyles(element, from);
  clipWhileItMoves(element, movement);

  start(element, { from, to: shown, way: 'arrive' }, () => {
    settle(element);
  });
}

/**
 * Moves an element out of sight, then hands over to whatever takes it away.
 *
 * `then` is where it leaves the page: the dialog closes, the section unmounts.
 * It runs once the tween has finished, and not at all if something else starts
 * moving the element first — a menu opened again halfway through closing is a
 * menu that stays.
 */
export function leave(element: HTMLElement, movement: Movement, then: () => void): void {
  halt(element);

  if (prefersLessMotion()) {
    then();

    return;
  }

  const [hidden, shown] = endsOf(element, movement);

  clipWhileItMoves(element, movement);
  start(element, { from: whereItIs(element, shown), to: hidden, way: 'leave' }, then);
}

/**
 * Stops whatever is moving the element, leaving it where it stands.
 *
 * True if something was. Called before every new tween, and by anything that
 * is about to take the element away without one.
 */
export function halt(element: Movable): boolean {
  const controls = running.get(element);

  if (controls === undefined) {
    return false;
  }

  running.delete(element);
  controls.stop();

  return true;
}

/**
 * Moves an element from the size it was drawn at to the size it is now.
 *
 * For something whose size is its contents' or its stylesheet's to decide,
 * like the sidebar narrowing to its icons or a panel showing a shorter tab:
 * whatever changes, changes, and this carries it across the difference rather
 * than letting it jump. `fromPx` is measured just before the change, which is
 * the only moment the old size can still be read.
 */
export function resize(
  element: HTMLElement,
  fromPx: number,
  dimension: 'width' | 'height' = 'width',
): void {
  halt(element);
  element.style.removeProperty(dimension);

  const toPx = element.getBoundingClientRect()[dimension];

  if (prefersLessMotion() || fromPx === toPx) {
    settle(element);

    return;
  }

  const from = { [dimension]: `${String(fromPx)}px` };

  applyStyles(element, from);
  start(element, { from, to: { [dimension]: `${String(toPx)}px` }, way: 'arrive' }, () => {
    settle(element);
  });
}

/**
 * A section that unfolds is clipped while it does, or its contents spill past
 * a box that is still only part of their height.
 */
function clipWhileItMoves(element: HTMLElement, movement: Movement): void {
  if (movement === 'reveal') {
    element.style.overflow = 'hidden';
  }
}

/** One tween: both of its ends, and whether the thing is coming or going. */
interface Tween {
  readonly from: Styles;
  readonly to: Styles;
  readonly way: 'arrive' | 'leave';
}

function start(element: HTMLElement, { from, to, way }: Tween, then: () => void): void {
  /*
   * Both ends spelled out, never just the destination.
   *
   * Given only where to go, the library starts from the last value it set
   * itself — which for a section is the height it had when it last finished
   * unfolding, however much has been added to it since.
   */
  const keyframes = Object.fromEntries(
    Object.entries(to).map(([property, value]) => [property, [from[property] ?? value, value]]),
  );

  const controls = animate(element, keyframes, {
    duration: motionDurationMs[way] / 1000,
    ease: [...motionEasing[way]],
  });

  running.set(element, controls);

  void controls.finished.then(() => {
    // Something else started moving it in the meantime, and that is in charge
    // of where it ends up now.
    if (running.get(element) !== controls) {
      return;
    }

    running.delete(element);
    then();
  });
}

/**
 * The element as it is drawn right now, for each property a tween is about to
 * move.
 *
 * Read from the page rather than assumed, so a tween that takes over halfway
 * through another sets off from where that one stopped. `otherwise` is for a
 * property the page has no value for, such as a custom property no stylesheet
 * has declared on this element.
 */
function whereItIs(element: HTMLElement, otherwise: Styles): Styles {
  const drawn = window.getComputedStyle(element);

  return Object.fromEntries(
    Object.entries(otherwise).map(([property, fallback]) => {
      const value = drawn.getPropertyValue(property).trim();

      return [property, value === '' ? fallback : value];
    }),
  );
}

/**
 * The two ends of a movement, as styles.
 *
 * A section unfolds to the height of what is in it, which is only known once
 * it is in the page — so `reveal` measures, and the others are fixed.
 */
function endsOf(element: HTMLElement, movement: Movement): readonly [Styles, Styles] {
  if (movement === 'reveal') {
    return [
      { height: '0px', opacity: '0' },
      { height: `${String(element.scrollHeight)}px`, opacity: '1' },
    ];
  }

  return [HIDDEN[movement], SHOWN[movement]];
}

/**
 * Hands the element back to its stylesheet.
 *
 * A tween leaves its last frame written on the element. Left there, a section
 * would stay the height it was when it finished unfolding, whatever was added
 * to it afterwards, and a panel would carry a transform that turns it into the
 * containing block for everything fixed inside it — the drag overlay among
 * them.
 */
function settle(element: Movable, properties: readonly string[] = WRITTEN): void {
  for (const property of properties) {
    element.style.removeProperty(property);
  }
}

/**
 * Every property a dialog, panel, menu or section's movement writes, so
 * settling one clears what another left.
 *
 * Only theirs. A part of a screen moving in, or a marker sliding, clears just
 * what its own steps wrote: a dot is placed with `left` written by React, and
 * clearing every property anything might move took the dot off the end of its
 * line and put it at the start.
 */
const WRITTEN = [
  'opacity',
  'transform',
  'height',
  'width',
  'overflow',
  '--backdrop-shown',
] as const;

function applyStyles(element: Movable, styles: Styles): void {
  for (const [property, value] of Object.entries(styles)) {
    element.style.setProperty(property, value);
  }
}

/**
 * Whether something is on the page, kept on it for as long as it takes to leave.
 *
 * `{isShown && <Thing />}` takes a thing away in the same frame it was told to
 * go, with nothing left to tween. This keeps it mounted until it has finished
 * leaving, and moves it in when it comes back.
 *
 * Nothing moves on the first render: a section that starts open is simply
 * open, rather than unfolding at somebody who has only just arrived.
 */
export function usePresence<T extends HTMLElement>(
  isShown: boolean,
  movement: Movement,
): { readonly isPresent: boolean; readonly ref: React.RefObject<T | null> } {
  const [isPresent, setIsPresent] = useState(isShown);
  const ref = useRef<T>(null);
  const isFirstRender = useRef(true);

  // Mounted in the same render that asks for it, so the arrival below has an
  // element to move rather than waiting a render for one.
  if (isShown && !isPresent) {
    setIsPresent(true);
  }

  useLayoutEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;

      return;
    }

    const element = ref.current;

    if (element === null) {
      setIsPresent(isShown);

      return;
    }

    if (isShown) {
      arrive(element, movement);
    } else {
      leave(element, movement, () => {
        setIsPresent(false);
      });
    }
  }, [isShown, movement]);

  return { isPresent, ref };
}

/**
 * Moves an element in again each time what it shows is replaced.
 *
 * For a panel that opens a linked asset in its own place: the frame stays, and
 * what is in it gives way to the next thing. Not on the first value, which
 * arrives with the panel itself.
 */
export function useArrivesWith(
  ref: React.RefObject<HTMLElement | null>,
  showing: string | undefined,
  movement: Movement,
): void {
  const shown = useRef(showing);

  useLayoutEffect(() => {
    const element = ref.current;

    if (showing === undefined || showing === shown.current) {
      return;
    }

    const isFirst = shown.current === undefined;

    shown.current = showing;

    if (!isFirst && element !== null) {
      arrive(element, movement);
    }
  }, [ref, showing, movement]);
}

/**
 * An element whose width follows a value, tweened across each change.
 *
 * Call `beforeChange` just before changing the value — in the click handler —
 * so the width it is leaving can be read while it is still drawn.
 */
export function useWidthFollows<T extends HTMLElement>(
  value: unknown,
): { readonly ref: React.RefObject<T | null>; readonly beforeChange: () => void } {
  const ref = useRef<T>(null);
  const widthBefore = useRef<number | null>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    const fromPx = widthBefore.current;

    widthBefore.current = null;

    if (element !== null && fromPx !== null) {
      resize(element, fromPx);
    }
  }, [value]);

  return {
    ref,
    beforeChange: () => {
      widthBefore.current = ref.current?.getBoundingClientRect().width ?? null;
    },
  };
}

/**
 * An element whose height follows a value, tweened across each change.
 *
 * For a panel whose contents decide how tall it is, and change all at once:
 * a different tab, or the same one being edited. The element is the caller's,
 * because it is usually the dialog around whatever is changing.
 *
 * Call what this returns just before changing the value — in the click
 * handler — so the height it is leaving can be read while it is still drawn.
 */
export function useHeightFollows<T extends HTMLElement>(
  ref: React.RefObject<T | null>,
  value: unknown,
): () => void {
  const heightBefore = useRef<number | null>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    const fromPx = heightBefore.current;

    heightBefore.current = null;

    if (element !== null && fromPx !== null) {
      resize(element, fromPx, 'height');
    }
  }, [ref, value]);

  return () => {
    heightBefore.current = ref.current?.getBoundingClientRect().height ?? null;
  };
}

/*
 * Entrances: a screen arriving as a whole, block by block and part by part.
 *
 * A block names its parts with `data-enter` — the number that counts up, the
 * line that draws itself, the bar that fills — and this decides when each
 * goes and how. The block lands first, and its parts follow in the order the
 * eye reads them: the number, the line, the change beside the number, then
 * the small things under it.
 */

/**
 * A part of a block that arrives after the block itself, named for what it is.
 *
 * - `picture`: a picture settling into its frame from a little closer.
 * - `count`: a number counting up to what it reads.
 * - `line`: a line drawing itself from its left end.
 * - `dot`: the dot at a line's end, popping in as the line reaches it.
 * - `ring`: a ring spreading out from that dot and fading.
 * - `pill`: a change beside its number, snapping into place once it has counted.
 * - `rise`: one of a row of small things, each a little after the last.
 * - `grow`: a bar filling from its start.
 * - `span`: a line across, running out from its middle to both ends.
 * - `drop`: a line down, running from its top.
 * - `slide`: words sliding in from where they are read from.
 * - `fade`: something quiet arriving without moving.
 * - `sheen`: a band of light passing once across a block as it lands.
 */
export type EntrancePart =
  | 'picture'
  | 'count'
  | 'line'
  | 'dot'
  | 'ring'
  | 'pill'
  | 'rise'
  | 'grow'
  | 'span'
  | 'drop'
  | 'slide'
  | 'fade'
  | 'sheen';

type DurationName = keyof typeof motionDurationMs;
type EasingName = keyof typeof motionEasing;

/** How one part moves: every step it passes through, and when. */
interface Choreography {
  /**
   * Each property's steps, first to last. The first is how it is drawn while
   * it waits its turn, so nothing is seen before it sets off.
   */
  readonly steps: Readonly<Record<string, readonly string[]>>;
  /** Where each step falls, from 0 to 1, when there are more than two. */
  readonly times?: readonly number[];
  readonly duration: DurationName;
  readonly ease: EasingName;
  /** How long after its block sets off, in milliseconds. */
  readonly after: number;
  /** How many times more it plays once it has played: `Infinity` for as long as it is on the page. */
  readonly repeat?: number;
  /** Each time it plays again, back the way it came rather than from the start. */
  readonly repeatType?: 'reverse';
  /** Kept where it ends rather than handed back to its stylesheet: a picture held leaning in. */
  readonly holds?: boolean;
}

const STEP = motionDurationMs.stagger;

/** The block itself: rising into place, sharpening as it comes. */
const LANDING: Choreography = {
  steps: {
    opacity: ['0', '1'],
    transform: ['translateY(22px) scale(0.96)', 'translateY(0px) scale(1)'],
    filter: ['blur(6px)', 'blur(0px)'],
  },
  duration: 'land',
  ease: 'land',
  after: 0,
};

/** When a block's number starts counting, after the block sets off. */
const COUNT_AFTER = STEP * 3;

/** How far apart the small things in a row rise. */
const RISE_STEP = STEP * 1.5;

const CHOREOGRAPHY: Readonly<Record<Exclude<EntrancePart, 'count'>, Choreography>> = {
  picture: {
    steps: { opacity: ['0', '1'], transform: ['scale(1.16)', 'scale(1)'] },
    duration: 'draw',
    ease: 'land',
    after: STEP,
  },
  line: {
    // Out past its edges at the end, so the stroke's own width is never cut off.
    steps: { 'clip-path': ['inset(-12px 100% -12px -12px)', 'inset(-12px -12px -12px -12px)'] },
    duration: 'draw',
    ease: 'draw',
    after: STEP * 4,
  },
  dot: {
    steps: { opacity: ['0', '1'], scale: ['0', '1'] },
    duration: 'pop',
    ease: 'pop',
    after: STEP * 4 + motionDurationMs.draw * 0.85,
  },
  ring: {
    steps: { opacity: ['0', '0.7', '0'], scale: ['1', '1', '3.6'] },
    times: [0, 0.05, 1],
    duration: 'draw',
    ease: 'land',
    after: STEP * 4 + motionDurationMs.draw,
  },
  pill: {
    steps: { opacity: ['0', '1'], transform: ['scale(0.5)', 'scale(1)'] },
    duration: 'pop',
    ease: 'pop',
    after: COUNT_AFTER + motionDurationMs.count * 0.7,
  },
  rise: {
    steps: { opacity: ['0', '1'], transform: ['translateY(10px)', 'translateY(0px)'] },
    duration: 'land',
    ease: 'land',
    after: STEP * 7,
  },
  grow: {
    steps: { 'clip-path': ['inset(0 100% 0 0 round 999px)', 'inset(0 0% 0 0 round 999px)'] },
    duration: 'draw',
    ease: 'draw',
    after: STEP * 8,
  },
  span: {
    steps: { 'clip-path': ['inset(-4px 50% -4px 50%)', 'inset(-4px 0% -4px 0%)'] },
    duration: 'draw',
    ease: 'draw',
    after: STEP,
  },
  drop: {
    steps: { 'clip-path': ['inset(0 -4px 100% -4px)', 'inset(0 -4px 0% -4px)'] },
    duration: 'draw',
    ease: 'draw',
    after: STEP,
  },
  slide: {
    steps: { opacity: ['0', '1'], transform: ['translateX(-16px)', 'translateX(0px)'] },
    duration: 'land',
    ease: 'land',
    after: STEP * 2,
  },
  fade: {
    steps: { opacity: ['0', '1'] },
    duration: 'land',
    ease: 'land',
    after: STEP * 5,
  },
  sheen: {
    steps: {
      opacity: ['0', '1', '1', '0'],
      transform: ['translateX(-100%)', 'translateX(-60%)', 'translateX(60%)', 'translateX(100%)'],
    },
    times: [0, 0.2, 0.8, 1],
    duration: 'draw',
    ease: 'draw',
    after: STEP * 5,
  },
};

const PART_NAMES = new Set<string>([...Object.keys(CHOREOGRAPHY), 'count']);

function partOf(element: Element): EntrancePart | null {
  const name = (element as Movable).dataset.enter;

  return name !== undefined && PART_NAMES.has(name) ? (name as EntrancePart) : null;
}

/** What a part's steps write, and so all its settling takes off again. */
function propertiesOf(choreography: Choreography): string[] {
  return Object.keys(choreography.steps);
}

/** How each property is drawn before a part sets off: its first step. */
function firstSteps(choreography: Choreography): Styles {
  return Object.fromEntries(
    Object.entries(choreography.steps).map(([property, steps]) => [property, steps[0] ?? '']),
  );
}

/**
 * Each property's steps, named as the browser's animations name them.
 *
 * A stylesheet writes `clip-path` and an animation `clipPath`; given the first,
 * the browser drops the property without a word, and the part sits clipped
 * away until its tween ends and it is handed back.
 */
function asKeyframes(steps: Choreography['steps']): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(steps).map(([property, values]) => [
      property.startsWith('--')
        ? property
        : property.replace(/-([a-z])/gu, (_, letter: string) => letter.toUpperCase()),
      [...values],
    ]),
  );
}

/** Moves a part through its steps, starting `delayMs` from now, and hands it back to its stylesheet. */
function play(element: Movable, choreography: Choreography, delayMs: number): void {
  halt(element);
  // Written now rather than left to the first frame, which is a frame late.
  applyStyles(element, firstSteps(choreography));

  const controls = animate(element, asKeyframes(choreography.steps), {
    duration: motionDurationMs[choreography.duration] / 1000,
    delay: Math.max(0, delayMs) / 1000,
    ease: [...motionEasing[choreography.ease]],
    ...(choreography.times === undefined ? {} : { times: [...choreography.times] }),
    ...(choreography.repeat === undefined ? {} : { repeat: choreography.repeat }),
    ...(choreography.repeatType === undefined ? {} : { repeatType: choreography.repeatType }),
  });

  running.set(element, controls);

  void controls.finished.then(() => {
    if (running.get(element) !== controls) {
      return;
    }

    running.delete(element);

    if (choreography.holds !== true) {
      settle(element, propertiesOf(choreography));
    }
  });
}

/** One part of a block and when it goes, counted from when its block does. */
interface Cue {
  readonly element: Movable;
  readonly part: EntrancePart;
  readonly after: number;
}

/**
 * When each of a block's parts goes.
 *
 * A row of small things rises one after another, and whatever is inside one of
 * them — a figure's line inside its tile — goes that much later as well, so it
 * arrives with its own tile rather than ahead of it.
 */
function cuesOf(parts: readonly Movable[], within: Element): Cue[] {
  const risers = parts.filter((element) => partOf(element) === 'rise');

  return parts.flatMap((element) => {
    const part = partOf(element);

    if (part === null) {
      return [];
    }

    const rise = element.closest('[data-enter="rise"]');
    const turn = rise === null || !within.contains(rise) ? -1 : risers.indexOf(rise as Movable);
    const risesAt = turn < 0 ? 0 : CHOREOGRAPHY.rise.after + turn * RISE_STEP;
    const own = part === 'count' ? COUNT_AFTER : CHOREOGRAPHY[part].after;

    return [{ element, part, after: part === 'rise' ? risesAt : risesAt + own }];
  });
}

/** A block's own parts: inside it, and not inside another block within it. */
function partsOf(root: Element): Movable[] {
  return [...root.querySelectorAll<Movable>('[data-enter]')].filter(
    (element) => element.closest('[data-entrance]') === root,
  );
}

/** Whether the block itself moves as well as its parts, or only its parts. */
export interface EntranceOptions {
  readonly self?: boolean;
}

/**
 * Draws a block as it is before it arrives: out of sight, its numbers at where
 * they will count from. For a block that waits for its turn, such as one not
 * yet scrolled to.
 */
export function waitToEnter(root: HTMLElement, options: EntranceOptions = {}): void {
  if (prefersLessMotion()) {
    return;
  }

  root.dataset.entrance = '';

  if (options.self !== false) {
    applyStyles(root, firstSteps(LANDING));
  }

  for (const { element, part } of cuesOf(partsOf(root), root)) {
    if (part === 'count') {
      holdCount(element);
    } else {
      applyStyles(element, firstSteps(CHOREOGRAPHY[part]));
    }
  }
}

/** Brings a block and its parts in, starting `delayMs` from now. */
export function enter(root: HTMLElement, delayMs = 0, options: EntranceOptions = {}): void {
  root.dataset.entrance = '';

  const cues = cuesOf(partsOf(root), root);

  if (prefersLessMotion()) {
    settle(root, propertiesOf(LANDING));

    for (const { element, part } of cues) {
      if (part === 'count') finishCount(element);
      else settle(element, propertiesOf(CHOREOGRAPHY[part]));
    }

    return;
  }

  if (options.self !== false) {
    play(root, LANDING, delayMs);
  }

  for (const { element, part, after } of cues) {
    if (part === 'count') {
      countUp(element, delayMs + after);
    } else {
      play(element, CHOREOGRAPHY[part], delayMs + after);
    }
  }
}

/**
 * Plays a part again, and the parts inside it, from the start: a line drawn
 * again over a new range, a change snapping in again with a new figure.
 */
export function redraw(root: Movable): void {
  if (prefersLessMotion()) {
    return;
  }

  const parts = [root, ...root.querySelectorAll<Movable>('[data-enter]')].filter(
    (element) => partOf(element) !== null && partOf(element) !== 'count',
  );
  const cues = parts.map((element) => {
    const part = partOf(element) as Exclude<EntrancePart, 'count'>;

    return { element, choreography: CHOREOGRAPHY[part] };
  });
  const first = Math.min(...cues.map(({ choreography }) => choreography.after));

  for (const { element, choreography } of cues) {
    play(element, choreography, choreography.after - first);
  }
}

/** Plays an element's part again each time `key` changes: not on the first, which arrives with its block. */
export function useRedraws(ref: React.RefObject<Movable | null>, key: string | undefined): void {
  const shown = useRef(key);

  useLayoutEffect(() => {
    const element = ref.current;
    const before = shown.current;

    shown.current = key;

    if (element !== null && key !== undefined && before !== undefined && before !== key) {
      redraw(element);
    }
  }, [ref, key]);
}

/**
 * A block and its parts arriving once, as soon as it is on the page: an
 * opened panel's figures, a screen's heading.
 */
export function useEnters(
  ref: React.RefObject<HTMLElement | null>,
  options: EntranceOptions = {},
): void {
  const { self } = options;

  useLayoutEffect(() => {
    const element = ref.current;

    if (element !== null) {
      enter(element, 0, self === undefined ? {} : { self });
    }
  }, [ref, self]);
}

/*
 * Numbers counting.
 *
 * The number is the text React wrote, and stays React's: this only writes the
 * figures in between into the same text node, and gives up the moment React
 * writes something else there. It reads the format off the text itself — its
 * grouping, its decimals, a `K` or a `%` after it — so `837,746` counts as
 * whole numbers with commas and `15.3K` in tenths of a thousand.
 */

/** A number as written, and how to write another the same way. */
interface Written {
  readonly value: number;
  readonly write: (value: number) => string;
}

const GROUP = new Intl.NumberFormat(DATE_LOCALE).formatToParts(12_345.6);
const GROUP_MARK = GROUP.find((part) => part.type === 'group')?.value ?? ',';
const DECIMAL_MARK = GROUP.find((part) => part.type === 'decimal')?.value ?? '.';

/**
 * Reads the number in a piece of text, or null for text that is not one: `—`,
 * `Met`, an empty pill.
 */
export function readNumber(text: string): Written | null {
  const escape = (mark: string): string => mark.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const pattern = new RegExp(
    `^(\\D*?)(\\d[\\d${escape(GROUP_MARK)}]*(?:${escape(DECIMAL_MARK)}\\d+)?)(\\D*)$`,
    'u',
  );
  const match = pattern.exec(text);

  if (match === null) {
    return null;
  }

  const [, before = '', digits = '', after = ''] = match;
  const [whole = '', fraction = ''] = digits.split(DECIMAL_MARK);
  const value = Number(`${whole.replaceAll(GROUP_MARK, '')}.${fraction === '' ? '0' : fraction}`);
  const format = new Intl.NumberFormat(DATE_LOCALE, {
    minimumFractionDigits: fraction.length,
    maximumFractionDigits: fraction.length,
    useGrouping: whole.includes(GROUP_MARK),
  });

  return { value, write: (each) => `${before}${format.format(each)}${after}` };
}

/**
 * Where a number counts up from: the smallest with as many digits, so it is
 * as wide from the first frame and nothing beside it is pushed along as it
 * counts. A number under ten counts from nought.
 */
export function countsFrom(value: number): number {
  const digits = Math.floor(Math.log10(Math.max(1, Math.abs(value)))) + 1;

  return value < 10 ? 0 : 10 ** (digits - 1);
}

interface Counting {
  /** What the number reads, once it has counted. */
  readonly final: string;
  /** What was last written while counting, to tell React's writing from ours. */
  written: string;
  stop?: () => void;
}

const counting = new WeakMap<Element, Counting>();

function textOf(element: Element): Text | null {
  const node = element.firstChild;

  return node !== null && node.nodeType === Node.TEXT_NODE ? (node as Text) : null;
}

/** What a number will read once it has counted: React's text, unless it was ours. */
function finalOf(element: Element, node: Text): string {
  const now = node.nodeValue ?? '';
  const kept = counting.get(element);

  return kept?.written === now ? kept.final : now;
}

/** Writes a number at where it will count from, and keeps what it really reads. */
function holdCount(element: Element): void {
  const node = textOf(element);

  if (node === null) {
    return;
  }

  const final = finalOf(element, node);
  const reading = readNumber(final);

  if (reading === null) {
    return;
  }

  counting.get(element)?.stop?.();

  const written = reading.write(countsFrom(reading.value));

  node.nodeValue = written;
  counting.set(element, { final, written });
}

function finishCount(element: Element): void {
  const node = textOf(element);

  if (node === null) {
    return;
  }

  const final = finalOf(element, node);

  counting.get(element)?.stop?.();
  counting.delete(element);
  node.nodeValue = final;
}

/** Counts from one value to what the element reads. */
function countBetween(
  element: Element,
  counted: { readonly from: number; readonly delayMs: number; readonly duration: DurationName },
): void {
  const node = textOf(element);

  if (node === null) {
    return;
  }

  const final = finalOf(element, node);
  const reading = readNumber(final);

  counting.get(element)?.stop?.();

  if (reading === null || reading.value === counted.from) {
    counting.delete(element);
    node.nodeValue = final;

    return;
  }

  const state: Counting = { final, written: reading.write(counted.from) };
  /** Whether React has written there since, which ends the count where it is. */
  const isOurs = (): boolean => node.nodeValue === state.written;

  node.nodeValue = state.written;
  counting.set(element, state);

  const controls = tweenNumber(counted.from, reading.value, {
    duration: motionDurationMs[counted.duration] / 1000,
    delay: counted.delayMs / 1000,
    ease: [...motionEasing.land],
    onUpdate: (value) => {
      if (!isOurs()) return;

      state.written = reading.write(value);
      node.nodeValue = state.written;
    },
    onComplete: () => {
      if (isOurs()) node.nodeValue = final;
      if (counting.get(element) === state) counting.delete(element);
    },
  });

  state.stop = () => {
    controls.stop();
  };
}

function countUp(element: Element, delayMs: number): void {
  const node = textOf(element);
  const reading = node === null ? null : readNumber(finalOf(element, node));

  if (reading !== null) {
    countBetween(element, { from: countsFrom(reading.value), delayMs, duration: 'count' });
  }
}

/**
 * Counts a number from what it read to what it reads now: a figure the tab was
 * just told is different, ticking over to it.
 */
export function recount(element: HTMLElement, fromText: string): void {
  const from = readNumber(fromText);

  if (prefersLessMotion() || from === null) {
    return;
  }

  countBetween(element, { from: from.value, delayMs: 0, duration: 'land' });
}

/** A number that counts from what it read to what it reads, each time that changes. */
export function useRecounts(ref: React.RefObject<HTMLElement | null>, text: string): void {
  const shown = useRef(text);

  useLayoutEffect(() => {
    const before = shown.current;

    shown.current = text;

    if (ref.current !== null && before !== text) {
      recount(ref.current, before);
    }
  }, [ref, text]);
}

/*
 * Sliding.
 */

/**
 * Moves a marker from where it was to where it is drawn now, across and to its
 * new width: the picked part of a switch sliding under the part picked next.
 */
export function glide(element: HTMLElement, from: { left: number; width: number }): void {
  halt(element);

  const to = { left: element.offsetLeft, width: element.offsetWidth };

  if (prefersLessMotion() || (from.left === to.left && from.width === to.width)) {
    settle(element, SLID);

    return;
  }

  const fromStyles = { left: `${String(from.left)}px`, width: `${String(from.width)}px` };

  applyStyles(element, fromStyles);
  start(
    element,
    {
      from: fromStyles,
      to: { left: `${String(to.left)}px`, width: `${String(to.width)}px` },
      way: 'arrive',
    },
    () => {
      settle(element, SLID);
    },
  );
}

/** What a marker's sliding writes. */
const SLID = ['left', 'width'] as const;

/*
 * Life: a screen that has arrived keeps moving a little.
 *
 * Once its blocks have landed, now and then a light runs along one block's
 * line and its dot rings as the light reaches it, its change ticks over, a
 * goal's bar shines, or a divider's dashes light up one after another. One
 * block at a time, somewhere on the screen, each a good few seconds apart:
 * enough to say the figures are live, never enough to be something to watch.
 * A live dot breathes its glow in and out the whole time, and a block under
 * the pointer answers it, its light running at once and its picture leaning in.
 */

/**
 * What lives in a block once it has arrived, as its `data-idle` names it.
 *
 * - `glint`: a light running along a line, from its start to today.
 * - `ring`: a ring spreading from today's dot as the light reaches it.
 * - `tick`: a change swelling a little and settling, as if it had just ticked.
 * - `shine`: a light passing along a filled bar.
 * - `run`: a light running along a divider's dashes.
 * - `fall`: the same, down a vertical divider.
 * - `breathe`: a live dot's glow, in and out for as long as it is on the screen.
 * - `zoom`: a picture leaning in while the pointer is over its block.
 */
export type IdlePart = 'glint' | 'ring' | 'tick' | 'shine' | 'run' | 'fall' | 'breathe' | 'zoom';

/** What plays when a block's turn comes, or the pointer comes over it. */
type PulsePart = Exclude<IdlePart, 'breathe' | 'zoom'>;

/** A light passing along a part through a soft window, from beyond its start to beyond its end. */
function sweep(axis: 'across' | 'down'): Choreography {
  const along = ['-40%', '-13%', '113%', '140%'];

  return {
    steps: {
      opacity: ['0', '1', '1', '0'],
      'mask-position': along.map((place) => (axis === 'across' ? `${place} 0%` : `0% ${place}`)),
    },
    times: [0, 0.15, 0.85, 1],
    duration: 'glint',
    ease: 'draw',
    after: 0,
  };
}

/** When the light has all but reached the end of its line. */
const GLINT_ARRIVES = motionDurationMs.glint * 0.8;

const PULSE: Readonly<Record<PulsePart, Choreography>> = {
  glint: sweep('across'),
  shine: sweep('across'),
  run: sweep('across'),
  fall: sweep('down'),
  ring: { ...CHOREOGRAPHY.ring, after: GLINT_ARRIVES },
  tick: {
    steps: { scale: ['1', '1.12', '1'] },
    times: [0, 0.35, 1],
    duration: 'pop',
    ease: 'arrive',
    after: GLINT_ARRIVES,
  },
};

/** A live dot's glow: in, and back out the way it came, for as long as it is there. */
const BREATH: Choreography = {
  steps: { opacity: ['0.1', '0.6'], scale: ['0.7', '1.25'] },
  duration: 'breathe',
  ease: 'breathe',
  after: 0,
  repeat: Number.POSITIVE_INFINITY,
  repeatType: 'reverse',
};

/** How far a picture leans in under the pointer. */
const LEANS_TO = '1.08';

const PULSE_PARTS = new Set<string>(Object.keys(PULSE));

function isPulsePart(name: string | undefined): name is PulsePart {
  return name !== undefined && PULSE_PARTS.has(name);
}

function partsNamed(block: Element, part: IdlePart): Movable[] {
  return [...block.querySelectorAll<Movable>(`[data-idle="${part}"]`)];
}

/** Whether a block has anything to play when its turn comes: a note or a heading has not. */
function canPulse(block: Element): boolean {
  return [...block.querySelectorAll<Movable>('[data-idle]')].some((element) =>
    isPulsePart(element.dataset.idle),
  );
}

/** Plays a block's light, ring and tick, each when it falls. */
function pulse(block: Element): void {
  for (const element of block.querySelectorAll<Movable>('[data-idle]')) {
    const part = element.dataset.idle;

    if (isPulsePart(part)) {
      play(element, PULSE[part], PULSE[part].after);
    }
  }
}

/** Starts each live dot of a block breathing that is not already, each from a moment of its own. */
function breatheIn(block: Element): void {
  for (const element of partsNamed(block, 'breathe')) {
    if (!running.has(element)) {
      play(element, BREATH, Math.random() * motionDurationMs.breathe * 2);
    }
  }
}

/** Leans a block's picture in, held there, or back out from wherever it has got to. */
function lean(block: Element, inward: boolean): void {
  for (const element of partsNamed(block, 'zoom')) {
    halt(element);

    const drawn = window.getComputedStyle(element).getPropertyValue('scale').trim();
    const from = drawn === '' || drawn === 'none' ? '1' : drawn;

    play(
      element,
      inward
        ? {
            steps: { scale: [from, LEANS_TO] },
            duration: 'drift',
            ease: 'land',
            after: 0,
            holds: true,
          }
        : { steps: { scale: [from, '1'] }, duration: 'land', ease: 'arrive', after: 0 },
      0,
    );
  }
}

/** From when a block sets off until it has finished arriving and may start living. */
const SETTLED_MS = 2600;

/** However lively the screen, a block rests at least this long between its turns. */
const RESTS_MS = 6000;

/** About how often each block in view has its turn: the gap between turns is this shared among them. */
const EACH_BLOCK_EVERY_MS = 9000;

/** The gap between two turns, whatever is in view: never a flurry, never a lull. */
const GAP_MS = { shortest: 700, longest: 2400 } as const;

/** A block the pointer comes back over this soon after its light ran does not run it again. */
const HOVER_AGAIN_MS = 1200;

/** How long until the next block's turn, a little irregular so it never reads as a metronome. */
function gapFor(inView: number): number {
  const even = Math.min(
    GAP_MS.longest,
    Math.max(GAP_MS.shortest, EACH_BLOCK_EVERY_MS / Math.max(1, inView)),
  );

  return even * (0.75 + Math.random() * 0.5);
}

/** What the stage knows of one block's life. */
interface Life {
  /** When it set off, or Infinity until it has been seen. */
  enteredAt: number;
  pulsedAt: number;
  hovered: boolean;
}

/** The blocks of one screen living once they have landed. */
interface Lives {
  /** Keeps a block alive once it lands. Answers what stops it. */
  readonly add: (block: HTMLElement) => () => void;
  /** Says when a block sets off: `delayMs` from now. */
  readonly landing: (block: HTMLElement, delayMs: number) => void;
  readonly stop: () => void;
}

function hasLanded(life: Life | undefined, now: number): life is Life {
  return life !== undefined && now - life.enteredAt > SETTLED_MS;
}

/**
 * One beat of a screen's life: every landed block in view breathing, and one
 * of those whose turn is due, chosen at random, playing its light.
 */
function liveOneBeat(
  lives: ReadonlyMap<HTMLElement, Life>,
  inView: ReadonlySet<HTMLElement>,
): void {
  const now = performance.now();

  if (document.hidden || prefersLessMotion()) {
    return;
  }

  const landed = [...inView].filter((block) => hasLanded(lives.get(block), now));
  const due = landed.filter((block) => {
    const life = lives.get(block);

    return life !== undefined && !life.hovered && now - life.pulsedAt > RESTS_MS && canPulse(block);
  });
  const chosen = due[Math.floor(Math.random() * due.length)];
  const life = chosen === undefined ? undefined : lives.get(chosen);

  landed.forEach(breatheIn);

  if (chosen !== undefined && life !== undefined) {
    life.pulsedAt = now;
    pulse(chosen);
  }
}

/**
 * What a landed block does as the pointer comes over it and leaves: its
 * picture leaning in and out, and its light running at once unless it just ran.
 */
function answersThePointer(block: HTMLElement, life: Life): (hovered: boolean) => () => void {
  return (hovered) => () => {
    const now = performance.now();

    life.hovered = hovered;

    if (prefersLessMotion() || !hasLanded(life, now)) return;

    lean(block, hovered);

    if (hovered && now - life.pulsedAt > HOVER_AGAIN_MS) {
      life.pulsedAt = now;
      pulse(block);
    }
  };
}

function createLives(): Lives {
  const lives = new Map<HTMLElement, Life>();
  const inView = new Set<HTMLElement>();
  let sight: IntersectionObserver | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const beat = (): void => {
    timer = undefined;
    liveOneBeat(lives, inView);
    keepBeating();
  };

  const keepBeating = (): void => {
    if (timer === undefined && lives.size > 0) {
      timer = setTimeout(beat, gapFor(inView.size));
    }
  };

  const looked = (entries: readonly IntersectionObserverEntry[]): void => {
    for (const entry of entries) {
      const block = entry.target as HTMLElement;

      if (entry.isIntersecting) inView.add(block);
      else inView.delete(block);
    }
  };

  return {
    add: (block) => {
      const life: Life = {
        enteredAt: Number.POSITIVE_INFINITY,
        pulsedAt: -Infinity,
        hovered: false,
      };
      const answer = answersThePointer(block, life);
      const over = answer(true);
      const out = answer(false);

      lives.set(block, life);
      sight ??= new IntersectionObserver(looked);
      sight.observe(block);
      block.addEventListener('pointerenter', over);
      block.addEventListener('pointerleave', out);
      keepBeating();

      return () => {
        lives.delete(block);
        inView.delete(block);
        sight?.unobserve(block);
        block.removeEventListener('pointerenter', over);
        block.removeEventListener('pointerleave', out);
      };
    },
    landing: (block, delayMs) => {
      const life = lives.get(block);

      if (life !== undefined) life.enteredAt = performance.now() + delayMs;
    },
    stop: () => {
      clearTimeout(timer);
      timer = undefined;
      sight?.disconnect();
      sight = null;
      lives.clear();
      inView.clear();
    },
  };
}

/*
 * A stage: blocks arriving in a wave as they come into view, and living once
 * they have.
 */

/** How many milliseconds of the wave one cell's width and the gap after it is. */
const WAVE_PX = 254;

/** However big the screen, the last block of a wave is moving by then. */
const LONGEST_WAVE_MS = 720;

/**
 * Blocks arriving in a wave, each as it first comes into view, and living once
 * they have.
 *
 * Those that come into view together go from the top-left corner of them
 * outwards, a short step apart for each cell's width across or down, so the
 * screen fills like light spreading over it rather than all at once or one
 * at a time. A block further down waits until it is scrolled to, and its row
 * arrives then.
 */
export interface Stage {
  /** Waits for a block to come into view, and brings it in when it does. Answers what stops waiting. */
  readonly watch: (element: HTMLElement) => () => void;
  readonly stop: () => void;
}

/** A stage of its own; a screen takes one through `useStage`, which stops it when the screen closes. */
export function createStage(): Stage {
  let observer: IntersectionObserver | null = null;
  const lives = createLives();

  const arrived = (entries: readonly IntersectionObserverEntry[]): void => {
    const seen = entries.filter((entry) => entry.isIntersecting);

    if (seen.length === 0) {
      return;
    }

    const left = Math.min(...seen.map((entry) => entry.boundingClientRect.left));
    const top = Math.min(...seen.map((entry) => entry.boundingClientRect.top));

    for (const entry of seen) {
      const across = entry.boundingClientRect.left - left;
      const down = entry.boundingClientRect.top - top;
      const wave = ((across + down * 0.8) / WAVE_PX) * motionDurationMs.stagger;
      const delay = Math.min(wave, LONGEST_WAVE_MS);

      observer?.unobserve(entry.target);
      enter(entry.target as HTMLElement, delay);
      lives.landing(entry.target as HTMLElement, delay);
    }
  };

  return {
    watch: (element) => {
      if (prefersLessMotion() || typeof IntersectionObserver === 'undefined') {
        return () => undefined;
      }

      observer ??= new IntersectionObserver(arrived, { rootMargin: '0px 0px -24px 0px' });
      waitToEnter(element);
      observer.observe(element);

      const stopLiving = lives.add(element);

      return () => {
        observer?.unobserve(element);
        stopLiving();
      };
    },
    stop: () => {
      observer?.disconnect();
      observer = null;
      lives.stop();
    },
  };
}

/** A stage for one screen's blocks, for as long as the screen is open. */
export function useStage(): Stage {
  const [stage] = useState(createStage);

  useEffect(
    () => () => {
      stage.stop();
    },
    [stage],
  );

  return stage;
}

/** A block that arrives on its stage when it first comes into view. */
export function useEntersInTurn(ref: React.RefObject<HTMLElement | null>, stage: Stage): void {
  useLayoutEffect(() => {
    const element = ref.current;

    return element === null ? undefined : stage.watch(element);
  }, [ref, stage]);
}
