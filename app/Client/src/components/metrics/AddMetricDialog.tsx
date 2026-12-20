import {
  BOARD_SOURCES,
  describeLayoutBlockKind,
  describeMetricSource,
  EVERY_BOARD,
  headlineFigureOf,
  isBoardSource,
  isOverviewSource,
  LAYOUT_BLOCK_KINDS,
  MOST_GRID_COLUMNS,
  MOST_ITEMS_TRACKED_AT_ONCE,
  splitPastedItems,
  type BoardSource,
  type LayoutBlockKind,
  type MetricsView,
} from '@lpm/shared';
import { useId, useState } from 'react';

import { describeFailure, readFieldProblems } from '../../api/failure-messages.js';
import {
  useAddBoardMeasure,
  useAddLayoutBlock,
  useAddWorkshopOverview,
  useTrackMetrics,
} from '../../logic/metrics/use-metrics.js';
import { Button, Select, useDisplay, useModalDialog } from '../ui/index.js';
import styles from './AddMetricDialog.module.css';
import { FigureMark } from './FigureIcon.js';
import {
  firstGoalDraft,
  goalOf,
  GoalFields,
  hasWords,
  LayoutTextField,
  type GoalDraft,
} from './LayoutBlockFields.js';
import { LayoutMark } from './LayoutIcon.js';
import shared from './MetricsScreen.module.css';

/** Everything the catalogue offers: a measure of the board, a Workshop choice, or a layout block. */
type Choice = BoardSource | 'items' | 'steamOverview' | LayoutBlockKind;

const LAYOUT_NOTES: Readonly<Record<LayoutBlockKind, string>> = {
  divider: 'A dashed line across',
  verticalDivider: 'A line between columns',
  heading: 'A section title',
  note: 'A few words',
  goal: 'A figure against a target',
};

export interface AddMetricDialogProps {
  readonly view: MetricsView;
  readonly onDone: () => void;
}

/**
 * Everything the Metrics tab can hold, as one grid to pick from: measures of
 * the board, Workshop items and their overview, and the blocks that lay the
 * tab out — dividers, headings, notes and goals.
 *
 * As many as are wanted are picked at once, and added with one press. What
 * needs saying before it can be added — the links to track, a heading's words,
 * what a goal aims at — is asked under the grid once it is picked.
 */
export function AddMetricDialog({ view, onDone }: AddMetricDialogProps): React.JSX.Element {
  const dialog = useModalDialog(onDone);
  const catalogue = useCatalogue(view, dialog.close);
  const { picked, toggle } = catalogue;
  const hasOverview = view.metrics.some((metric) => isOverviewSource(metric.source));

  return (
    <dialog {...dialog.dialogProps} className={shared.dialog} aria-label="Add to Metrics">
      <div className={shared.dialogBody}>
        <h2 className={shared.dialogHeading}>Add to Metrics</h2>

        <form
          className={shared.dialogForm}
          onSubmit={(event) => {
            event.preventDefault();
            void catalogue.save();
          }}
        >
          <Group
            legend="Board"
            aside={
              view.boards.length > 1 && (
                <Select
                  label="Which board"
                  hideLabel
                  value={catalogue.scope}
                  options={[
                    { value: EVERY_BOARD, label: 'All boards' },
                    ...view.boards.map((board) => ({ value: board.id, label: board.name })),
                  ]}
                  onChange={(event) => {
                    catalogue.setScope(event.target.value);
                  }}
                />
              )
            }
          >
            {BOARD_SOURCES.map((measure) => (
              <ChoiceTile
                key={measure}
                mark={<FigureMark figure={headlineFigureOf(measure)} size="small" />}
                name={describeMetricSource(measure)}
                isAdded={catalogue.isAdded(measure)}
                isPicked={picked.has(measure)}
                onToggle={() => {
                  toggle(measure);
                }}
              />
            ))}
          </Group>

          <Group legend="Steam Workshop">
            <ChoiceTile
              mark={<LayoutMark kind="items" size="small" />}
              name="Items"
              note="Paste links or ids"
              isPicked={picked.has('items')}
              onToggle={() => {
                toggle('items');
              }}
            />
            <ChoiceTile
              mark={<LayoutMark kind="overview" size="small" />}
              name={describeMetricSource('steamOverview')}
              note="Every item added up"
              isAdded={hasOverview}
              isPicked={picked.has('steamOverview')}
              onToggle={() => {
                toggle('steamOverview');
              }}
            />
          </Group>

          <Group legend="Layout">
            {LAYOUT_BLOCK_KINDS.map((kind) => (
              <ChoiceTile
                key={kind}
                mark={<LayoutMark kind={kind} size="small" />}
                name={describeLayoutBlockKind(kind)}
                note={LAYOUT_NOTES[kind]}
                // A goal aims at a block on the tab, so there must be one.
                unavailable={
                  kind === 'goal' && view.metrics.length === 0 ? 'Add a metric first' : undefined
                }
                isPicked={picked.has(kind)}
                onToggle={() => {
                  toggle(kind);
                }}
              />
            ))}
          </Group>

          <Details view={view} catalogue={catalogue} />

          <div className={shared.dialogActions}>
            <Button tone="stop" onClick={dialog.close}>
              Cancel
            </Button>
            <Button
              tone="go"
              type="submit"
              busy={catalogue.isSaving}
              busyLabel={picked.has('items') ? 'Asking Steam…' : 'Adding…'}
              disabled={!catalogue.isReady}
            >
              {catalogue.count > 1 ? `Add ${String(catalogue.count)}` : 'Add'}
            </Button>
          </div>
        </form>
      </div>
    </dialog>
  );
}

type Catalogue = ReturnType<typeof useCatalogue>;

/** What is picked, what each pick still needs, and adding them all. */
function useCatalogue(view: MetricsView, close: () => void) {
  const addMeasure = useAddBoardMeasure();
  const track = useTrackMetrics();
  const addOverview = useAddWorkshopOverview();
  const addLayout = useAddLayoutBlock();
  const { showError, showInfo } = useDisplay();
  const [picked, setPicked] = useState<ReadonlySet<Choice>>(new Set());
  const [scope, setScope] = useState<string>(EVERY_BOARD);
  const [pasted, setPasted] = useState('');
  const [texts, setTexts] = useState<Readonly<Partial<Record<LayoutBlockKind, string>>>>({});
  const [goal, setGoal] = useState<GoalDraft | null>(() => firstGoalDraft(view.metrics));
  const [isSaving, setIsSaving] = useState(false);

  const projectId = view.project.id;
  const added = new Set(
    view.metrics
      .filter((metric) => isBoardSource(metric.source))
      .map((metric) => `${metric.source}:${metric.boardId ?? EVERY_BOARD}`),
  );
  const isAdded = (measure: BoardSource): boolean => added.has(`${measure}:${scope}`);
  const measures = BOARD_SOURCES.filter((measure) => picked.has(measure) && !isAdded(measure));
  const items = picked.has('items') ? splitPastedItems(pasted) : [];
  const addsOverview =
    picked.has('steamOverview') && !view.metrics.some((metric) => isOverviewSource(metric.source));
  const layout = LAYOUT_BLOCK_KINDS.filter((kind) => picked.has(kind));
  const textOf = (kind: LayoutBlockKind): string => texts[kind] ?? '';
  const aim = goal === null ? null : goalOf(goal);

  const count = measures.length + items.length + (addsOverview ? 1 : 0) + layout.length;
  const isReady =
    count > 0 &&
    !(picked.has('items') && (items.length === 0 || items.length > MOST_ITEMS_TRACKED_AT_ONCE)) &&
    !(picked.has('heading') && textOf('heading').trim() === '') &&
    !(picked.has('goal') && aim === null);

  const addEach = async (): Promise<void> => {
    const boardId = scope === EVERY_BOARD ? null : scope;

    await Promise.all(
      measures.map((measure) => addMeasure.mutateAsync({ projectId, measure, boardId })),
    );

    if (items.length > 0) await track.mutateAsync({ projectId, items });

    if (addsOverview) await addOverview.mutateAsync({ projectId });

    // One after another, so they are laid on the tab in the order offered.
    for (const kind of layout) {
      await addLayout.mutateAsync({
        projectId,
        kind,
        text: textOf(kind),
        // A divider starts as wide as the grid, which keeps it as wide as the
        // screen it is first arranged on.
        ...(kind === 'divider' ? { width: MOST_GRID_COLUMNS } : {}),
        ...(kind === 'goal' && aim !== null ? { goal: aim } : {}),
      });
    }
  };

  return {
    picked,
    scope,
    setScope,
    pasted,
    setPasted,
    textOf,
    setText: (kind: LayoutBlockKind, text: string): void => {
      setTexts((before) => ({ ...before, [kind]: text }));
    },
    goal,
    setGoal,
    items,
    trackError: track.error,
    isAdded,
    count,
    isReady,
    isSaving,
    toggle: (choice: Choice): void => {
      setPicked((before) => toggled(before, choice));
    },
    save: async (): Promise<void> => {
      setIsSaving(true);

      try {
        await addEach();
        showInfo(items.length > 0 ? describeTracking(items.length) : 'Added.');
        close();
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
    },
  };
}

function toggled(set: ReadonlySet<Choice>, choice: Choice): ReadonlySet<Choice> {
  const next = new Set(set);

  if (next.has(choice)) {
    next.delete(choice);
  } else {
    next.add(choice);
  }

  return next;
}

function describeTracking(tracked: number): string {
  return tracked === 1 ? 'Tracking it.' : `Tracking ${String(tracked)} items.`;
}

/** One part of the catalogue: its name, anything that picks between its choices, and its tiles. */
function Group({
  legend,
  aside,
  children,
}: {
  legend: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <fieldset className={styles.group}>
      <legend className={styles.legend}>{legend}</legend>
      {aside !== undefined && aside !== false && <div className={styles.aside}>{aside}</div>}
      <div className={styles.choices}>{children}</div>
    </fieldset>
  );
}

/**
 * One thing the tab can hold: its mark, its name, a word on what it is, and
 * whether it is picked. One already on the tab says so and cannot be picked
 * again; one that cannot be added yet says why.
 */
function ChoiceTile({
  mark,
  name,
  note,
  isAdded = false,
  unavailable,
  isPicked,
  onToggle,
}: {
  mark: React.ReactNode;
  name: string;
  note?: string;
  isAdded?: boolean;
  unavailable?: string | undefined;
  isPicked: boolean;
  onToggle: () => void;
}): React.JSX.Element {
  const isOpen = !isAdded && unavailable === undefined;
  const said = isAdded ? 'Added' : (unavailable ?? note);

  return (
    <label className={styles.choice}>
      <span className={styles.choiceTop}>
        {mark}
        <input
          type="checkbox"
          className={styles.choiceBox}
          checked={isAdded || (isOpen && isPicked)}
          disabled={!isOpen}
          onChange={onToggle}
        />
      </span>
      <span className={styles.choiceName}>{name}</span>
      {said !== undefined && <span className={styles.choiceNote}>{said}</span>}
    </label>
  );
}

/** What the picked choices still need said: the links to track, the blocks' words, the goal's aim. */
function Details({
  view,
  catalogue,
}: {
  view: MetricsView;
  catalogue: Catalogue;
}): React.JSX.Element | null {
  const { picked, goal } = catalogue;
  const kinds = LAYOUT_BLOCK_KINDS.filter((kind) => picked.has(kind) && hasWords(kind));

  if (!picked.has('items') && kinds.length === 0) {
    return null;
  }

  return (
    <div className={styles.details}>
      {picked.has('items') && <PasteBox catalogue={catalogue} />}
      {kinds.map((kind) => (
        <div key={kind} className={styles.detail}>
          {kind === 'goal' && goal !== null && (
            <GoalFields metrics={view.metrics} draft={goal} onChange={catalogue.setGoal} />
          )}
          <LayoutTextField
            kind={kind}
            value={catalogue.textOf(kind)}
            onChange={(text) => {
              catalogue.setText(kind, text);
            }}
          />
        </div>
      ))}
    </div>
  );
}

/**
 * Where Workshop items are pasted, as many as there are: the people this is
 * for have a shelf of mods, not one. Each is read against Steam before
 * anything is kept, so an id Steam does not know is refused by name.
 */
function PasteBox({ catalogue }: { catalogue: Catalogue }): React.JSX.Element {
  const boxId = useId();
  const problemsId = `${boxId}-problems`;
  const problems = problemsAboutItems(readFieldProblems(catalogue.trackError));
  const tooMany = catalogue.items.length > MOST_ITEMS_TRACKED_AT_ONCE;

  return (
    <div className={shared.pasteField}>
      <label className={shared.pasteLabel} htmlFor={boxId}>
        Links or ids
      </label>
      <textarea
        id={boxId}
        className={shared.pasteBox}
        value={catalogue.pasted}
        placeholder={
          'https://steamcommunity.com/sharedfiles/filedetails/?id=3542385915\n3542385915'
        }
        aria-invalid={problems.length > 0 ? true : undefined}
        aria-describedby={problemsId}
        onChange={(event) => {
          catalogue.setPasted(event.target.value);
        }}
      />
      <div id={problemsId}>
        {problems.length > 0 ? (
          <ul className={shared.pasteProblems} role="alert">
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        ) : (
          <span className={shared.pasteHint}>
            {tooMany
              ? `${String(catalogue.items.length)} pasted — ${String(MOST_ITEMS_TRACKED_AT_ONCE)} at a time.`
              : 'One per line, or separated by commas.'}
          </span>
        )}
      </div>
    </div>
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
