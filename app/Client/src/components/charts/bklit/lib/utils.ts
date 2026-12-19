/**
 * bklit's class-name joiner, without the Tailwind behind it.
 *
 * Upstream this is `twMerge(clsx(inputs))`. The app has no Tailwind, so there
 * are no conflicting utilities for `twMerge` to resolve — the utilities bklit
 * uses are declared once in `../utilities.module.css` — and nothing here passes
 * clsx's object or array forms.
 */
export function cn(...inputs: readonly (string | false | null | undefined)[]): string {
  return inputs
    .filter((input): input is string => typeof input === 'string' && input !== '')
    .join(' ');
}
