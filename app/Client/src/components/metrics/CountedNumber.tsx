import { useRef } from 'react';

import { useRecounts } from '../ui/index.js';

/**
 * A number that counts up to what it reads as its block arrives, and ticks
 * over from what it read whenever that changes.
 *
 * The text is the number as it is to be read, `837,746` or `15.3K` or `42%`;
 * the counting is written in the same format. Nothing else goes inside it, so
 * the text is the only thing in it.
 */
export function CountedNumber({
  text,
  className,
}: {
  text: string;
  className?: string | undefined;
}): React.JSX.Element {
  const ref = useRef<HTMLSpanElement>(null);

  useRecounts(ref, text);

  return (
    <span ref={ref} className={className} data-enter="count">
      {text}
    </span>
  );
}
