/**
 * What a click on a description that can be changed in place should do.
 *
 * - `edit`: open it for editing — a click on the words themselves.
 * - `follow`: nothing of ours; the browser follows the link that was pressed.
 * - `open`: a picture with no link around it, which opens on its own.
 * - `nothing`: somebody selecting text to copy it, who did not ask to edit.
 */
export type DescriptionPress =
  | { readonly kind: 'edit' }
  | { readonly kind: 'follow' }
  | { readonly kind: 'open'; readonly url: string }
  | { readonly kind: 'nothing' };

export interface PressOnDescription {
  /** What the click landed on. */
  readonly target: EventTarget | null;
  /** The description, which is as far up as the click is looked at. */
  readonly within: Element;
  /** Whatever text is selected on the page when the click arrives. */
  readonly selected: string;
}

/**
 * Anything inside a description that already does something when pressed.
 *
 * A link above all, which is the one the issue names — but the sanitiser lets
 * `details` and media through too, and opening a disclosure or pausing a clip
 * is not asking to rewrite the paragraph around it.
 */
const PRESSABLE = 'a[href], button, summary, label, audio, video';

/**
 * Reads a click on the description.
 *
 * A link or a picture is followed rather than edited, because that is what
 * somebody clicking one means; a description that ate every link in it would
 * be one nobody could read the references of without arming an editor. Text
 * being selected is left alone, for the same reason: dragging across a sentence
 * to copy it ends in a click, and that click is not a request.
 */
export function readDescriptionPress(press: PressOnDescription): DescriptionPress {
  const { target, within, selected } = press;

  if (!(target instanceof Element) || !within.contains(target)) {
    return { kind: 'nothing' };
  }

  const pressable = target.closest(PRESSABLE);

  if (pressable !== null && within.contains(pressable)) {
    return { kind: 'follow' };
  }

  const picture = target.closest('img');

  if (picture !== null && within.contains(picture)) {
    const url = picture.getAttribute('src') ?? '';

    return url === '' ? { kind: 'nothing' } : { kind: 'open', url };
  }

  if (selected.trim() !== '') {
    return { kind: 'nothing' };
  }

  return { kind: 'edit' };
}
