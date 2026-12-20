// @vitest-environment jsdom
//
// A screen's blocks arriving: in what order their parts go, what each is drawn
// as while it waits, how a number counts, how the blocks live once they have
// landed, and that none of it happens for somebody who has asked for less
// movement. Both of the animation library's
// tweens are replaced, as in motion.test.ts: what is under test is what this
// app asks them for, not whether they can draw it.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { motionDurationMs } from '../../tokens/motion-tokens.js';

interface Played {
  readonly element: Element;
  readonly keyframes: Record<string, readonly string[]>;
  readonly options: {
    readonly delay: number;
    readonly duration: number;
    readonly repeat?: number;
    readonly repeatType?: string;
  };
  readonly finish: () => Promise<void>;
}

interface Counted {
  readonly from: number;
  readonly to: number;
  readonly options: {
    readonly delay: number;
    readonly onUpdate: (value: number) => void;
    readonly onComplete: () => void;
  };
}

const played: Played[] = [];
const counted: Counted[] = [];

vi.mock('motion/mini', () => ({
  animate: (element: Element, keyframes: Played['keyframes'], options: Played['options']) => {
    let finish = (): void => undefined;
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });

    played.push({
      element,
      keyframes,
      options,
      finish: async () => {
        finish();
        await finished;
      },
    });

    return { stop: vi.fn(), finished };
  },
}));

vi.mock('motion', () => ({
  animate: (from: number, to: number, options: Counted['options']) => {
    counted.push({ from, to, options });

    return { stop: vi.fn() };
  },
}));

const { countsFrom, createStage, enter, readNumber, redraw, waitToEnter } =
  await import('./motion.js');

function asksForLessMotion(asks: boolean): void {
  window.matchMedia = ((query: string) => ({
    matches: asks && query === '(prefers-reduced-motion: reduce)',
  })) as typeof window.matchMedia;
}

/** A block on the page, drawn from its markup. */
function block(markup: string): HTMLElement {
  const root = document.createElement('div');

  root.innerHTML = markup;
  document.body.append(root);

  return root;
}

function part(root: HTMLElement, selector: string): HTMLElement {
  const found = root.querySelector<HTMLElement>(selector);

  if (found === null) {
    throw new Error(`Nothing matches ${selector}.`);
  }

  return found;
}

function playOf(element: Element): Played {
  const found = played.findLast((each) => each.element === element);

  if (found === undefined) {
    throw new Error('That part never moved.');
  }

  return found;
}

beforeEach(() => {
  played.length = 0;
  counted.length = 0;
});

afterEach(() => {
  document.body.replaceChildren();
});

describe('GIVEN a number as a tile writes it', () => {
  describe('WHEN it is grouped in thousands', () => {
    it('THEN it is read as the number it is', () => {
      expect(readNumber('837,746')?.value).toBe(837_746);
    });

    it('THEN the figures in between are grouped the same way', () => {
      expect(readNumber('837,746')?.write(100_000)).toBe('100,000');
    });
  });

  describe('WHEN it is shortened, with a mark after it', () => {
    it('THEN the figures in between keep its decimals and its mark', () => {
      const reading = readNumber('15.3K');

      expect(reading?.value).toBe(15.3);
      expect(reading?.write(10)).toBe('10.0K');
    });
  });

  describe('WHEN it is a share', () => {
    it('THEN the figures in between are shares too', () => {
      expect(readNumber('42%')?.write(17.4)).toBe('17%');
    });
  });

  describe('WHEN it is not a number at all', () => {
    it('THEN there is nothing to count', () => {
      expect(readNumber('—')).toBeNull();
      expect(readNumber('Met')).toBeNull();
      expect(readNumber('')).toBeNull();
    });
  });
});

describe('GIVEN a number about to count up', () => {
  describe('WHEN it has several digits', () => {
    it('THEN it counts from the smallest with as many, so it is as wide from the start', () => {
      expect(countsFrom(837_746)).toBe(100_000);
      expect(countsFrom(10)).toBe(10);
    });
  });

  describe('WHEN it is under ten', () => {
    it('THEN it counts from nought', () => {
      expect(countsFrom(7)).toBe(0);
      expect(countsFrom(0)).toBe(0);
    });
  });
});

describe('GIVEN somebody who has asked for less movement', () => {
  beforeEach(() => {
    asksForLessMotion(true);
  });

  describe('WHEN a block waits for its turn and then arrives', () => {
    it('THEN it is simply there, drawn as its stylesheet says, with its number in full', () => {
      const root = block('<span data-enter="count">837,746</span><svg data-enter="line"></svg>');

      waitToEnter(root);
      enter(root);

      expect(played).toEqual([]);
      expect(counted).toEqual([]);
      expect(root.getAttribute('style') ?? '').toBe('');
      expect(part(root, '[data-enter="line"]').getAttribute('style') ?? '').toBe('');
      expect(part(root, '[data-enter="count"]').textContent).toBe('837,746');
    });
  });

  describe('WHEN a line is drawn over a new range', () => {
    it('THEN it is simply redrawn, with nothing played', () => {
      const root = block('<svg data-enter="line"></svg>');

      redraw(part(root, 'svg'));

      expect(played).toEqual([]);
    });
  });
});

describe('GIVEN a block that has not had its turn yet', () => {
  beforeEach(() => {
    asksForLessMotion(false);
  });

  describe('WHEN it waits', () => {
    it('THEN nothing of it is seen, so it never shows and then vanishes to come in', () => {
      const root = block('<span data-enter="fade">Note</span>');

      waitToEnter(root);

      expect(root.style.opacity).toBe('0');
      expect(part(root, '[data-enter="fade"]').style.opacity).toBe('0');
    });

    it('THEN its number reads where it will count from', () => {
      const root = block('<span data-enter="count">837,746</span>');

      waitToEnter(root);

      expect(part(root, '[data-enter="count"]').textContent).toBe('100,000');
    });
  });

  describe('WHEN it comes in', () => {
    it('THEN its number counts up to what it really reads', () => {
      const root = block('<span data-enter="count">837,746</span>');

      waitToEnter(root);
      enter(root);

      expect(counted.at(-1)).toMatchObject({ from: 100_000, to: 837_746 });
    });

    it('THEN its line is clipped away by a property the browser animates', () => {
      const root = block('<svg data-enter="line"></svg>');

      enter(root);

      expect(Object.keys(playOf(part(root, 'svg')).keyframes)).toEqual(['clipPath']);
    });

    it('THEN a part placed by its own style keeps its place once it has popped in', async () => {
      const root = block('<span data-enter="dot" style="left: 87%; top: 20%"></span>');
      const dot = part(root, '[data-enter="dot"]');

      enter(root);
      await playOf(dot).finish();

      expect(dot.style.left).toBe('87%');
      expect(dot.style.top).toBe('20%');
      expect(dot.style.opacity).toBe('');
    });

    it('THEN its parts are handed back to the stylesheet once they are in place', async () => {
      const root = block('<span data-enter="slide">Big items</span>');
      const words = part(root, '[data-enter="slide"]');

      enter(root);
      await playOf(words).finish();

      expect(words.getAttribute('style') ?? '').toBe('');
    });
  });

  describe('WHEN it has a row of small things, each with a line inside', () => {
    it('THEN each rises after the one before, and its line goes with it rather than ahead', () => {
      const root = block(
        '<div data-enter="rise"><svg data-enter="line"></svg></div>' +
          '<div data-enter="rise"><svg data-enter="line"></svg></div>',
      );
      const [first, second] = root.querySelectorAll('[data-enter="rise"]');
      const [firstLine, secondLine] = root.querySelectorAll('svg');

      enter(root);

      if (first === undefined || second === undefined) throw new Error('No row.');
      if (firstLine === undefined || secondLine === undefined) throw new Error('No lines.');

      expect(playOf(second).options.delay).toBeGreaterThan(playOf(first).options.delay);
      expect(playOf(firstLine).options.delay).toBeGreaterThan(playOf(first).options.delay);
      expect(playOf(secondLine).options.delay).toBeGreaterThan(playOf(firstLine).options.delay);
    });
  });

  describe('WHEN a block sits inside another block', () => {
    it('THEN its parts wait for their own block, not the one around it', () => {
      const outer = block('<div data-entrance><span data-enter="fade">Inner</span></div>');
      const inner = part(outer, '[data-enter="fade"]');

      enter(outer);

      expect(played.some((each) => each.element === inner)).toBe(false);
    });
  });
});

describe('GIVEN a line already drawn', () => {
  beforeEach(() => {
    asksForLessMotion(false);
  });

  describe('WHEN it is drawn again over a new range', () => {
    it('THEN it starts at once, and the dot at its end pops after it', () => {
      const root = block('<span data-enter="line"><span data-enter="dot"></span></span>');
      const line = part(root, '[data-enter="line"]');

      redraw(line);

      expect(playOf(line).options.delay).toBe(0);
      expect(playOf(part(root, '[data-enter="dot"]')).options.delay).toBeGreaterThan(0);
    });
  });
});

/** What the page's observers are told when blocks come into view, as the browser tells them. */
interface Observer {
  readonly callback: (entries: readonly Partial<IntersectionObserverEntry>[]) => void;
  readonly observed: Set<Element>;
}

const observers: Observer[] = [];

function watchesLikeABrowser(): void {
  observers.length = 0;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      readonly observed = new Set<Element>();

      constructor(readonly callback: Observer['callback']) {
        observers.push(this);
      }

      observe = (element: Element): void => {
        this.observed.add(element);
      };

      unobserve = (element: Element): void => {
        this.observed.delete(element);
      };

      disconnect = (): void => {
        this.observed.clear();
      };
    },
  );
}

/** Blocks coming into view, told to every observer watching them. */
function comeIntoView(
  entries: readonly (Partial<IntersectionObserverEntry> & { target: Element })[],
): void {
  for (const observer of [...observers]) {
    const theirs = entries.filter((entry) => observer.observed.has(entry.target));

    if (theirs.length > 0) observer.callback(theirs);
  }
}

function seenAt(
  left: number,
  top: number,
  markup = '<span>Block</span>',
): Partial<IntersectionObserverEntry> & { target: HTMLElement } {
  return {
    target: block(markup),
    isIntersecting: true,
    boundingClientRect: { left, top } as DOMRectReadOnly,
  };
}

describe('GIVEN a screen of blocks coming into view together', () => {
  beforeEach(() => {
    asksForLessMotion(false);
    watchesLikeABrowser();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('WHEN they are seen', () => {
    it('THEN they land from the top-left corner outwards, across and down', () => {
      const stage = createStage();
      const corner = seenAt(0, 0);
      const across = seenAt(508, 0);
      const below = seenAt(0, 508);

      for (const each of [corner, across, below]) stage.watch(each.target);
      comeIntoView([below, across, corner]);

      const delayOf = (each: { target: Element }): number => playOf(each.target).options.delay;

      expect(delayOf(corner)).toBe(0);
      expect(delayOf(across)).toBeGreaterThan(delayOf(corner));
      expect(delayOf(below)).toBeGreaterThan(delayOf(corner));
      stage.stop();
    });

    it('THEN however wide the screen, the last of them is moving within a moment', () => {
      const stage = createStage();
      const corner = seenAt(0, 0);
      const far = seenAt(20_000, 0);

      stage.watch(corner.target);
      stage.watch(far.target);
      comeIntoView([corner, far]);

      expect(playOf(far.target).options.delay).toBe(0.72);
      expect(playOf(far.target).options.duration).toBe(motionDurationMs.land / 1000);
      stage.stop();
    });
  });
});

describe('GIVEN a block on a screen that keeps its blocks living', () => {
  const DOT = '<span data-idle="breathe"></span>';

  beforeEach(() => {
    asksForLessMotion(false);
    watchesLikeABrowser();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  /** A block watched, seen, and given `forMs` to land and live. */
  function onStage(markup: string, forMs: number) {
    const stage = createStage();
    const seen = seenAt(0, 0, markup);

    stage.watch(seen.target);
    comeIntoView([seen]);
    vi.advanceTimersByTime(forMs);

    return { stage, root: seen.target };
  }

  describe('WHEN it has landed', () => {
    it('THEN its live dot breathes a glow in and out, for as long as it is there', () => {
      const { stage, root } = onStage(DOT, 4000);

      expect(playOf(part(root, 'span')).options).toMatchObject({
        repeat: Number.POSITIVE_INFINITY,
        repeatType: 'reverse',
      });
      expect(Object.keys(playOf(part(root, 'span')).keyframes).sort()).toEqual([
        'opacity',
        'scale',
      ]);
      stage.stop();
    });
  });

  describe('WHEN it is still arriving', () => {
    it('THEN its dot does not breathe yet, so nothing glows before the dot has popped in', () => {
      const { stage, root } = onStage(DOT, 1500);

      expect(played.some((each) => each.element === part(root, 'span'))).toBe(false);
      stage.stop();
    });

    it('THEN the pointer coming over it plays nothing over its arrival', () => {
      const { stage, root } = onStage(DOT, 1000);

      root.dispatchEvent(new Event('pointerenter'));

      expect(played.some((each) => each.element === part(root, 'span'))).toBe(false);
      stage.stop();
    });
  });

  describe('WHEN the pointer comes over it once it has landed', () => {
    it('THEN the glow round its dot comes up and is held there', () => {
      const { stage, root } = onStage(DOT, 4000);

      root.dispatchEvent(new Event('pointerenter'));

      expect(playOf(part(root, 'span')).keyframes.opacity?.at(-1)).toBe('1');
      expect(playOf(part(root, 'span')).options.repeat).toBeUndefined();
      stage.stop();
    });

    it('THEN its glow stays up while the pointer stays, however long that is', async () => {
      const { stage, root } = onStage(DOT, 4000);
      const dot = part(root, 'span');

      root.dispatchEvent(new Event('pointerenter'));
      await playOf(dot).finish();
      vi.advanceTimersByTime(10_000);

      expect(playOf(dot).keyframes.opacity?.at(-1)).toBe('1');
      expect(playOf(dot).options.repeat).toBeUndefined();
      stage.stop();
    });

    it('THEN as it leaves, the glow comes down and goes back to breathing', async () => {
      const { stage, root } = onStage(DOT, 4000);
      const dot = part(root, 'span');

      root.dispatchEvent(new Event('pointerenter'));
      root.dispatchEvent(new Event('pointerleave'));
      await playOf(dot).finish();

      expect(playOf(dot).options.repeat).toBe(Number.POSITIVE_INFINITY);
      stage.stop();
    });

    it('THEN its picture leans in and is held there, and leans back out when it leaves', async () => {
      const { stage, root } = onStage('<img data-idle="zoom">', 4000);
      const picture = part(root, 'img');

      root.dispatchEvent(new Event('pointerenter'));
      expect(playOf(picture).keyframes.scale).toEqual(['1', '1.08']);

      root.dispatchEvent(new Event('pointerleave'));
      expect(playOf(picture).keyframes.scale?.at(-1)).toBe('1');

      await playOf(picture).finish();
      expect(picture.style.scale).toBe('');
      stage.stop();
    });
  });

  describe('WHEN its screen closes before it has landed', () => {
    it('THEN its dot never starts breathing', () => {
      const { stage, root } = onStage(DOT, 1000);

      stage.stop();
      vi.advanceTimersByTime(20_000);

      expect(played.some((each) => each.element === part(root, 'span'))).toBe(false);
    });
  });
});
