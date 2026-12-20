import {
  describeMetricFigure,
  figuresOf,
  headlineFigureOf,
  MOST_LAYOUT_TEXT,
  type Goal,
  type LayoutBlockKind,
  type MetricFigure,
  type MetricSummary,
} from '@lpm/shared';
import { useId } from 'react';

import { Field, Select } from '../ui/index.js';
import styles from './LayoutBlockFields.module.css';

/** A goal as its fields hold it: the target as typed, which may not be a number yet. */
export interface GoalDraft {
  readonly metricId: string;
  readonly figure: MetricFigure;
  readonly target: string;
}

/** The goal a draft would be, or null while its target is not a whole number above nought. */
export function goalOf(draft: GoalDraft): Goal | null {
  const target = Number(draft.target.trim());

  return draft.target.trim() !== '' && Number.isInteger(target) && target > 0
    ? { metricId: draft.metricId, figure: draft.figure, target }
    : null;
}

/** A goal's fields as they start: the first block on the tab, its headline, and no target yet. */
export function firstGoalDraft(metrics: readonly MetricSummary[]): GoalDraft | null {
  const [first] = metrics;

  return first === undefined
    ? null
    : { metricId: first.id, figure: headlineFigureOf(first.source), target: '' };
}

/** A block's name in a list of blocks to pick from. */
function nameOf(metric: MetricSummary): string {
  return metric.scope === null ? metric.title : `${metric.title} (${metric.scope})`;
}

/** What each kind's words are called, and whether it must have them; null for a kind that says nothing. */
const TEXT_FIELDS: Readonly<
  Record<LayoutBlockKind, { readonly label: string; readonly hint?: string } | null>
> = {
  divider: { label: 'Divider label', hint: 'Optional. Shown at the start of the line.' },
  verticalDivider: null,
  heading: { label: 'Heading' },
  note: { label: 'Note' },
  goal: { label: 'Goal name', hint: 'Optional. Named after its figure if left blank.' },
};

/** Whether a kind of block says anything: all but a vertical divider, which is only a line. */
export function hasWords(kind: LayoutBlockKind): boolean {
  return TEXT_FIELDS[kind] !== null;
}

/** The words a layout block says: a line for most, a box for a note, and nothing for a kind that says none. */
export function LayoutTextField({
  kind,
  value,
  onChange,
}: {
  kind: LayoutBlockKind;
  value: string;
  onChange: (text: string) => void;
}): React.JSX.Element | null {
  const boxId = useId();
  const field = TEXT_FIELDS[kind];

  if (field === null) {
    return null;
  }

  const { label, hint } = field;

  if (kind !== 'note') {
    return (
      <Field
        label={label}
        hint={hint}
        value={value}
        maxLength={MOST_LAYOUT_TEXT}
        required={kind === 'heading'}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    );
  }

  return (
    <div className={styles.textField}>
      <label className={styles.textLabel} htmlFor={boxId}>
        {label}
      </label>
      <textarea
        id={boxId}
        className={styles.textBox}
        value={value}
        maxLength={MOST_LAYOUT_TEXT}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    </div>
  );
}

/**
 * What a goal aims at: which block on the tab, which of its figures, and how
 * high. Picking another block keeps the figure when that block has it too, and
 * takes its headline when it does not.
 */
export function GoalFields({
  metrics,
  draft,
  onChange,
}: {
  metrics: readonly MetricSummary[];
  draft: GoalDraft;
  onChange: (draft: GoalDraft) => void;
}): React.JSX.Element {
  const metric = metrics.find((each) => each.id === draft.metricId);
  const figures = metric === undefined ? [] : figuresOf(metric.source);

  return (
    <div className={styles.goalFields}>
      <Select
        label="Block"
        value={draft.metricId}
        options={metrics.map((each) => ({ value: each.id, label: nameOf(each) }))}
        onChange={(event) => {
          const picked = metrics.find((each) => each.id === event.target.value);

          if (picked === undefined) return;

          const keeps = figuresOf(picked.source).includes(draft.figure);

          onChange({
            ...draft,
            metricId: picked.id,
            figure: keeps ? draft.figure : headlineFigureOf(picked.source),
          });
        }}
      />
      <Select
        label="Figure"
        value={draft.figure}
        options={figures.map((figure) => ({ value: figure, label: describeMetricFigure(figure) }))}
        onChange={(event) => {
          const picked = figures.find((figure) => figure === event.target.value);

          if (picked !== undefined) onChange({ ...draft, figure: picked });
        }}
      />
      <Field
        label="Target"
        inputMode="numeric"
        value={draft.target}
        required
        onChange={(event) => {
          onChange({ ...draft, target: event.target.value.replace(/[^\d]/g, '') });
        }}
      />
    </div>
  );
}
