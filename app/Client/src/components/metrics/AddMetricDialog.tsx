import {
  BOARD_SOURCES,
  describeMetricSource,
  EVERY_BOARD,
  headlineFigureOf,
  isBoardSource,
  isOverviewSource,
  MOST_ITEMS_TRACKED_AT_ONCE,
  splitPastedItems,
  type BoardSource,
  type MetricsView,
} from '@lpm/shared';
import { useId, useState } from 'react';

import { describeFailure, readFieldProblems } from '../../api/failure-messages.js';
import { joinClassNames } from '../../lib/join-class-names.js';
import {
  useAddBoardMeasure,
  useAddWorkshopOverview,
  useTrackMetrics,
} from '../../logic/metrics/use-metrics.js';
import { Button, Select, useDisplay, useModalDialog } from '../ui/index.js';
import { FigureMark } from './FigureIcon.js';
import styles from './MetricsScreen.module.css';

const KINDS = [
  { id: 'board', label: 'Board' },
  { id: 'workshop', label: 'Steam Workshop' },
] as const;

type Kind = (typeof KINDS)[number]['id'];

export interface AddMetricDialogProps {
  readonly view: MetricsView;
  readonly onDone: () => void;
}

/**
 * Puts a block on the Metrics tab: a measure of the project's board, a
 * Workshop item read from Steam, or the overview adding the items up.
 *
 * One dialog with the two side by side, because the question somebody opens it
 * with is "what can this tab show", and the answer should be in one place.
 */
export function AddMetricDialog({ view, onDone }: AddMetricDialogProps): React.JSX.Element {
  const dialog = useModalDialog(onDone);
  const [kind, setKind] = useState<Kind>('board');

  return (
    <dialog {...dialog.dialogProps} className={styles.dialog} aria-label="Add metric">
      <div className={styles.dialogBody}>
        <div className={styles.dialogTop}>
          <h2 className={styles.dialogHeading}>Add metric</h2>
          <div className={styles.kinds} role="group" aria-label="Kind">
            {KINDS.map((each) => (
              <button
                key={each.id}
                type="button"
                className={joinClassNames(styles.kind, each.id === kind && styles.kindPicked)}
                aria-pressed={each.id === kind}
                onClick={() => {
                  setKind(each.id);
                }}
              >
                {each.label}
              </button>
            ))}
          </div>
        </div>

        {kind === 'board' ? (
          <BoardForm view={view} onCancel={dialog.close} />
        ) : (
          <WorkshopForm view={view} onCancel={dialog.close} />
        )}
      </div>
    </dialog>
  );
}

/** What a board measure is kept under: the measure, and the board or `all`. */
function placeOf(measure: string, scope: string): string {
  return `${measure}:${scope}`;
}

/**
 * Picks measures of the board, as many at once as are ticked, over every board
 * or one of them. A measure already on the tab for that board is shown ticked
 * and cannot be added twice.
 */
function BoardForm({
  view,
  onCancel,
}: {
  view: MetricsView;
  onCancel: () => void;
}): React.JSX.Element {
  const add = useAddBoardMeasure();
  const { showError, showInfo } = useDisplay();
  const [scope, setScope] = useState<string>(EVERY_BOARD);
  const [picked, setPicked] = useState<ReadonlySet<BoardSource>>(new Set());
  const [isSaving, setIsSaving] = useState(false);

  const added = new Set(
    view.metrics
      .filter((metric) => isBoardSource(metric.source))
      .map((metric) => placeOf(metric.source, metric.boardId ?? EVERY_BOARD)),
  );
  const isAdded = (measure: BoardSource): boolean => added.has(placeOf(measure, scope));
  const chosen = BOARD_SOURCES.filter((measure) => picked.has(measure) && !isAdded(measure));

  const save = async (): Promise<void> => {
    setIsSaving(true);

    try {
      await Promise.all(
        chosen.map((measure) =>
          add.mutateAsync({
            projectId: view.project.id,
            measure,
            boardId: scope === EVERY_BOARD ? null : scope,
          }),
        ),
      );
      showInfo('Added.');
      onCancel();
    } catch (error) {
      // A mutation only ever fails with an Error; this is the compiler being told so.
      showError(describeFailure(error instanceof Error ? error : new Error(String(error))));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form
      className={styles.dialogForm}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {view.boards.length > 1 && (
        <Select
          label="Board"
          value={scope}
          options={[
            { value: EVERY_BOARD, label: 'All boards' },
            ...view.boards.map((board) => ({ value: board.id, label: board.name })),
          ]}
          onChange={(event) => {
            setScope(event.target.value);
          }}
        />
      )}

      <fieldset className={styles.measures}>
        <legend className={styles.measuresLegend}>Measures</legend>
        {BOARD_SOURCES.map((measure) => (
          <Measure
            key={measure}
            measure={measure}
            isAdded={isAdded(measure)}
            isPicked={picked.has(measure)}
            onToggle={() => {
              setPicked((before) => toggled(before, measure));
            }}
          />
        ))}
      </fieldset>

      <div className={styles.dialogActions}>
        <Button tone="stop" onClick={onCancel}>
          Cancel
        </Button>
        <Button tone="go" type="submit" busy={isSaving} disabled={chosen.length === 0}>
          {chosen.length > 1 ? `Add ${String(chosen.length)} measures` : 'Add measure'}
        </Button>
      </div>
    </form>
  );
}

function toggled(set: ReadonlySet<BoardSource>, measure: BoardSource): ReadonlySet<BoardSource> {
  const next = new Set(set);

  if (next.has(measure)) {
    next.delete(measure);
  } else {
    next.add(measure);
  }

  return next;
}

/** One measure to tick: its mark, its name, and whether it is on the tab already. */
function Measure({
  measure,
  isAdded,
  isPicked,
  onToggle,
}: {
  measure: BoardSource;
  isAdded: boolean;
  isPicked: boolean;
  onToggle: () => void;
}): React.JSX.Element {
  return (
    <label className={styles.measure}>
      <FigureMark figure={headlineFigureOf(measure)} size="small" />
      <span className={styles.measureName}>{describeMetricSource(measure)}</span>
      {isAdded && <span className={styles.measureAdded}>Added</span>}
      <input
        type="checkbox"
        className={styles.measureBox}
        checked={isAdded || isPicked}
        disabled={isAdded}
        onChange={onToggle}
      />
    </label>
  );
}

/**
 * Starts tracking Workshop items, as many at once as are pasted, and adds the
 * overview that adds them all up.
 *
 * A box rather than a field, because the people this is for have a shelf of
 * mods, not one. Each link is read on the server against Steam before anything
 * is kept, so an id Steam does not know is refused by name instead of becoming
 * a tile that never fills in. The overview is a box to tick under it, as a
 * measure of the board is: there is one, and it reads nothing of its own.
 */
function WorkshopForm({
  view,
  onCancel,
}: {
  view: MetricsView;
  onCancel: () => void;
}): React.JSX.Element {
  const track = useTrackMetrics();
  const addOverview = useAddWorkshopOverview();
  const { showError, showInfo } = useDisplay();
  const [pasted, setPasted] = useState('');
  const [wantsOverview, setWantsOverview] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const boxId = useId();
  const problemsId = `${boxId}-problems`;

  const projectId = view.project.id;
  const items = splitPastedItems(pasted);
  const tooMany = items.length > MOST_ITEMS_TRACKED_AT_ONCE;
  const problems = problemsAboutItems(readFieldProblems(track.error));
  const hasOverview = view.metrics.some((metric) => isOverviewSource(metric.source));
  const addsOverview = wantsOverview && !hasOverview;

  const save = async (): Promise<void> => {
    setIsSaving(true);

    try {
      if (items.length > 0) {
        await track.mutateAsync({ projectId, items });
      }

      if (addsOverview) {
        await addOverview.mutateAsync({ projectId });
      }

      showInfo(describeAdded(items.length, addsOverview));
      onCancel();
    } catch (thrown) {
      // A mutation only ever fails with an Error; this is the compiler being told so.
      const error = thrown instanceof Error ? thrown : new Error(String(thrown));

      // Problems about the links are drawn under the box; anything else is
      // said once, where every other failure in the product is said.
      if (problemsAboutItems(readFieldProblems(error)).length === 0) {
        showError(describeFailure(error));
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form
      className={styles.dialogForm}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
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
                : 'One per line, or separated by commas.'}
            </span>
          )}
        </div>
      </div>

      <fieldset className={styles.measures}>
        <legend className={styles.measuresLegend}>Blocks</legend>
        <label className={styles.measure}>
          <FigureMark figure="subscribers" size="small" />
          <span className={styles.measureName}>{describeMetricSource('steamOverview')}</span>
          {hasOverview && <span className={styles.measureAdded}>Added</span>}
          <input
            type="checkbox"
            className={styles.measureBox}
            checked={hasOverview || wantsOverview}
            disabled={hasOverview}
            onChange={() => {
              setWantsOverview((before) => !before);
            }}
          />
        </label>
      </fieldset>

      <div className={styles.dialogActions}>
        <Button tone="stop" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          tone="go"
          type="submit"
          busy={isSaving}
          busyLabel={items.length > 0 ? 'Asking Steam…' : 'Adding…'}
          disabled={(items.length === 0 && !addsOverview) || tooMany}
        >
          {describeSubmit(items.length, addsOverview)}
        </Button>
      </div>
    </form>
  );
}

/** What the Workshop side's button says: tracking what was pasted, or adding the overview alone. */
function describeSubmit(pasted: number, addsOverview: boolean): string {
  if (pasted === 0 && addsOverview) {
    return 'Add overview';
  }

  return pasted > 1 ? `Track ${String(pasted)}` : 'Track';
}

/** What is said once the Workshop side has added what it was asked to. */
function describeAdded(tracked: number, addedOverview: boolean): string {
  if (tracked === 0) {
    return 'Added the overview.';
  }

  const tracking = tracked === 1 ? 'Tracking it' : `Tracking ${String(tracked)} items`;

  return addedOverview ? `${tracking}, and added the overview.` : `${tracking}.`;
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
