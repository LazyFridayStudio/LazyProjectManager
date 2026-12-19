/**
 * @license MIT
 * bklit charts (https://bklit.com), Copyright (c) 2026 uixmat. The full licence
 * is `components/charts/bklit/LICENSE`, beside this source.
 *
 * Here because every vendored chart imports this file, and a comment marked
 * `@license` is the one kind the production build keeps: the notice MIT asks to
 * travel with every copy then travels with the bundle as well as the source.
 */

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
