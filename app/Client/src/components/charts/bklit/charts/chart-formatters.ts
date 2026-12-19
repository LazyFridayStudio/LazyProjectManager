import { DATE_LOCALE } from '../../../../lib/display-locale.js';

// The app's date locale rather than bklit's `en-US`, so an axis reads `24 Aug`
// like every other date on the screen.
export const shortDateFmt = new Intl.DateTimeFormat(DATE_LOCALE, {
  month: 'short',
  day: 'numeric',
});

export const weekdayDateFmt = new Intl.DateTimeFormat(DATE_LOCALE, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

export const hmsTimeFmt = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const intFormatter = new Intl.NumberFormat('en-US');
export const intFmt = (value: number): string => intFormatter.format(value);
