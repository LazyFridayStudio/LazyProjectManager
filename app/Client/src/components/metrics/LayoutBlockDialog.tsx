import { describeLayoutBlockKind, type LayoutBlock, type MetricSummary } from '@lpm/shared';
import { useState } from 'react';

import { describeFailure } from '../../api/failure-messages.js';
import { useEditLayoutBlock } from '../../logic/metrics/use-metrics.js';
import { Button, ButtonIcon, TrashIcon, useDisplay, useModalDialog } from '../ui/index.js';
import {
  goalOf,
  GoalFields,
  hasWords,
  LayoutTextField,
  type GoalDraft,
} from './LayoutBlockFields.js';
import { LayoutMark } from './LayoutIcon.js';
import styles from './MetricsScreen.module.css';
import { useTakeOffTab } from './use-remove-block.js';

export interface LayoutBlockDialogProps {
  readonly block: LayoutBlock;
  /** The blocks a goal can aim at. */
  readonly metrics: readonly MetricSummary[];
  readonly onDone: () => void;
}

/**
 * Changes what a divider, heading, note or goal says, and what a goal aims at,
 * or takes it off the tab. A vertical divider says nothing, so it is only taken
 * off.
 *
 * Its size and its place are not here: those are changed on the tab itself, by
 * dragging it and stretching it, as every other block's are.
 */
export function LayoutBlockDialog({
  block,
  metrics,
  onDone,
}: LayoutBlockDialogProps): React.JSX.Element {
  const dialog = useModalDialog(onDone);
  const edit = useEditLayoutBlock();
  const { showError } = useDisplay();
  const [text, setText] = useState(block.text);
  const [draft, setDraft] = useState<GoalDraft | null>(
    block.goal === null ? null : { ...block.goal, target: String(block.goal.target) },
  );
  const kind = describeLayoutBlockKind(block.kind);
  const goal = draft === null ? null : goalOf(draft);
  const isReady =
    (block.kind !== 'heading' || text.trim() !== '') && (draft === null || goal !== null);

  return (
    <dialog {...dialog.dialogProps} className={styles.dialog} aria-label={kind}>
      <div className={styles.dialogBody}>
        <div className={styles.dialogTop}>
          <h2 className={styles.dialogHeading}>
            <LayoutMark kind={block.kind} /> {kind}
          </h2>
          <RemoveLayoutBlock block={block} onRemoved={dialog.close} />
        </div>

        {!hasWords(block.kind) && (
          <>
            <p className={styles.dialogNote}>
              Drag it to another column edge, or lengthen it from its foot.
            </p>
            <div className={styles.dialogActions}>
              <Button onClick={dialog.close}>Close</Button>
            </div>
          </>
        )}

        {hasWords(block.kind) && (
          <form
            className={styles.dialogForm}
            onSubmit={(event) => {
              event.preventDefault();
              edit.mutate(
                { blockId: block.id, text, ...(goal === null ? {} : { goal }) },
                {
                  onSuccess: dialog.close,
                  onError: (error) => {
                    showError(describeFailure(error));
                  },
                },
              );
            }}
          >
            {draft !== null && <GoalFields metrics={metrics} draft={draft} onChange={setDraft} />}
            <LayoutTextField kind={block.kind} value={text} onChange={setText} />

            <div className={styles.dialogActions}>
              <Button tone="stop" onClick={dialog.close}>
                Cancel
              </Button>
              <Button tone="go" type="submit" busy={edit.isPending} disabled={!isReady}>
                Save
              </Button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}

/** Takes the block off the tab, once asked whether to. Not binned: it is a few words. */
function RemoveLayoutBlock({
  block,
  onRemoved,
}: {
  block: LayoutBlock;
  onRemoved: () => void;
}): React.JSX.Element {
  const removal = useTakeOffTab(block, onRemoved);

  return (
    <Button
      tone="stop"
      aria-label="Remove"
      title="Remove"
      busy={removal.isPending}
      onClick={removal.start}
    >
      <ButtonIcon>
        <TrashIcon size={14} />
      </ButtonIcon>
    </Button>
  );
}
