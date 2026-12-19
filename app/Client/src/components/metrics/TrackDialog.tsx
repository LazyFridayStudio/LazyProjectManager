import { MOST_ITEMS_TRACKED_AT_ONCE, splitPastedItems } from '@lpm/shared';
import { useId, useState } from 'react';

import { describeFailure, readFieldProblems } from '../../api/failure-messages.js';
import { useTrackMetrics } from '../../logic/metrics/use-metrics.js';
import { Button, useDisplay, useModalDialog } from '../ui/index.js';
import styles from './MetricsScreen.module.css';

export interface TrackDialogProps {
  readonly projectId: string;
  readonly onDone: () => void;
}

/**
 * Starts tracking Workshop items, as many at once as are pasted.
 *
 * A box rather than a field, because the people this is for have a shelf of
 * mods, not one: a page of links copied out of a browser, one per line or
 * separated by commas, is the whole of what it asks. Each link is read on the
 * server against Steam before anything is kept, so an id Steam does not know
 * is refused by name instead of becoming a tile that never fills in.
 */
export function TrackDialog({ projectId, onDone }: TrackDialogProps): React.JSX.Element {
  const dialog = useModalDialog(onDone);
  const track = useTrackMetrics();
  const { showError, showInfo } = useDisplay();
  const [pasted, setPasted] = useState('');
  const boxId = useId();
  const problemsId = `${boxId}-problems`;

  const items = splitPastedItems(pasted);
  const tooMany = items.length > MOST_ITEMS_TRACKED_AT_ONCE;
  const problems = problemsAboutItems(readFieldProblems(track.error));

  const save = (): void => {
    track.mutate(
      { projectId, items },
      {
        onSuccess: () => {
          showInfo(items.length === 1 ? 'Tracking it.' : `Tracking ${String(items.length)} items.`);
          dialog.close();
        },
        onError: (error) => {
          // Problems about the links are drawn under the box; anything else is
          // said once, where every other failure in the product is said.
          if (problemsAboutItems(readFieldProblems(error)).length === 0) {
            showError(describeFailure(error));
          }
        },
      },
    );
  };

  return (
    <dialog {...dialog.dialogProps} className={styles.dialog} aria-label="Track Workshop items">
      <form
        className={styles.dialogBody}
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <h2 className={styles.dialogHeading}>Track Workshop items</h2>

        <div className={styles.pasteField}>
          <label className={styles.pasteLabel} htmlFor={boxId}>
            Links or ids
          </label>
          <textarea
            id={boxId}
            className={styles.pasteBox}
            value={pasted}
            placeholder={
              'https://steamcommunity.com/sharedfiles/filedetails/?id=3542385915\n3542385915'
            }
            aria-invalid={problems.length > 0 ? true : undefined}
            aria-describedby={problemsId}
            onChange={(event) => {
              setPasted(event.target.value);
            }}
          />
          <div id={problemsId}>
            {problems.length > 0 ? (
              <ul className={styles.pasteProblems} role="alert">
                {problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            ) : (
              <span className={styles.pasteHint}>
                {tooMany
                  ? `${String(items.length)} pasted — ${String(MOST_ITEMS_TRACKED_AT_ONCE)} at a time.`
                  : 'One per line, or separated by commas. Each one is checked with Steam before it is kept, and readings start straight away.'}
              </span>
            )}
          </div>
        </div>

        <div className={styles.dialogActions}>
          <Button tone="stop" onClick={dialog.close}>
            Cancel
          </Button>
          <Button
            tone="go"
            type="submit"
            busy={track.isPending}
            busyLabel="Asking Steam…"
            disabled={items.length === 0 || tooMany}
          >
            {items.length > 1 ? `Track ${String(items.length)}` : 'Track'}
          </Button>
        </div>
      </form>
    </dialog>
  );
}

/**
 * What the server said about the pasted links, one line each.
 *
 * A link it could not read comes back under its place in the list, and one
 * Steam would not show comes back under the list as a whole. Both are about
 * what was pasted, and both are drawn under the box; the messages name the
 * link they are about, so where it was in the list is not repeated.
 */
function problemsAboutItems(problems: Readonly<Record<string, string>>): string[] {
  return [
    ...new Set(
      Object.entries(problems)
        .filter(([field]) => field === 'items' || field.startsWith('items.'))
        .map(([, message]) => message),
    ),
  ];
}
