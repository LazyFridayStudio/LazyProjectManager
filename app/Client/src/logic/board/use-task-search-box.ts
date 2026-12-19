import { useEffect, useRef, useState } from 'react';

import { readTaskSearch } from './task-search.js';

/**
 * How long the box waits for somebody to stop typing before it searches.
 *
 * The search runs on the server, and without this it would be one request per
 * keystroke. The quarter of a second the asset library waits, for its reason:
 * long enough that typing "crane" is one request, short enough that nobody
 * waits for it.
 */
const SETTLE_AFTER_MS = 250;

export interface TaskSearchBox {
  /** What is in the box, which runs ahead of what has been searched for. */
  readonly typed: string;
  readonly onType: (text: string) => void;
}

/**
 * The Tasks search box: what is typed, and the address it settles into.
 *
 * Two values rather than one, because the box changes on every keystroke and
 * the address only once somebody pauses. The address is the one that counts —
 * it is what a reload or a pasted link opens — so when it changes without the
 * box, by Back or by a link followed, the box follows it.
 *
 * `asked` is the search in the address; `onSettle` puts one there.
 */
export function useTaskSearchBox(asked: string, onSettle: (search: string) => void): TaskSearchBox {
  const [typed, setTyped] = useState(asked);
  // What this box last put in the address, so the address arriving with it is
  // not mistaken for somebody else changing it and does not overwrite what has
  // been typed since.
  const sent = useRef(asked);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (asked === sent.current) {
      return;
    }

    window.clearTimeout(timer.current);
    sent.current = asked;
    setTyped(asked);
  }, [asked]);

  // A pause cut short by leaving the screen is not a search to make: it would
  // put the board back in the address after somebody had pressed All tasks.
  useEffect(() => {
    return () => {
      window.clearTimeout(timer.current);
    };
  }, []);

  const settle = (text: string): void => {
    const search = readTaskSearch(text);

    if (search === sent.current) {
      return;
    }

    sent.current = search;
    onSettle(search);
  };

  return {
    typed,
    onType: (text: string) => {
      setTyped(text);
      window.clearTimeout(timer.current);

      // Emptying the box is not a word half typed, so everything comes back at
      // once rather than a beat after the last character went.
      if (text.trim() === '') {
        settle(text);
        return;
      }

      timer.current = window.setTimeout(() => {
        settle(text);
      }, SETTLE_AFTER_MS);
    },
  };
}
