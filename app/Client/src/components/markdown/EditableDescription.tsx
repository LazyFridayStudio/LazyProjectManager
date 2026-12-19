import type { UploadTarget } from '@lpm/shared';
import { useEffect, useRef, useState } from 'react';

import { joinClassNames } from '../../lib/join-class-names.js';
import {
  appendBlock,
  readDescriptionPress,
  reconcileDraft,
  startDraft,
  takeBackOvertaken,
  toSavedDescription,
  writeDraft,
  type DescriptionDraft,
  type DescriptionSaver,
} from '../../logic/markdown/index.js';
import { Button, ButtonIcon, PencilIcon } from '../ui/index.js';
import { MarkdownField } from './MarkdownField.js';
import { MarkdownText } from './MarkdownText.js';
import styles from './EditableDescription.module.css';

export interface EditableDescriptionProps {
  /** What the description says now, as the server last said it. */
  readonly source: string | null;
  /**
   * Whether this person may change it here: allowed to update the thing, and
   * on a project that is not archived. Without it the description reads as
   * it always did, with nothing to press and nothing hinting that there is.
   */
  readonly canChange: boolean;
  /** Where a picture dropped into the box is attached. */
  readonly uploadTo: UploadTarget;
  readonly saver: DescriptionSaver;
  /** The box's own look, which is the panel's. */
  readonly boxClassName: string | undefined;
}

/**
 * A description that opens for editing where it is, when it is clicked.
 *
 * The one exception to a panel that opens to be read. The description is the
 * thing changed most often, and arming every field on the panel to fix one word
 * of it was the wrong door; clicking the words is what people already tried.
 * Everything else still waits for Edit.
 *
 * Saved on its own, with Save and Cancel under it, and Escape cancels — held
 * here so it does not also close the panel. If somebody else changes it while
 * it is open the box takes their version, as the full Edit form does, and keeps
 * what this person had written to one side rather than saving over them.
 */
export function EditableDescription(props: EditableDescriptionProps): React.JSX.Element {
  const { source, canChange, saver } = props;
  const [draft, setDraft] = useState<DescriptionDraft | null>(null);

  // The server's copy is the authority, and it may be somebody else's.
  useEffect(() => {
    setDraft((current) => (current === null ? null : reconcileDraft(current, source)));
  }, [source]);

  if (draft === null) {
    return (
      <ReadDescription
        source={source}
        canChange={canChange}
        onStart={() => {
          saver.forget();
          setDraft(startDraft(source));
        }}
      />
    );
  }

  return (
    <DescriptionEditor
      {...props}
      draft={draft}
      onChange={setDraft}
      onStop={() => {
        saver.forget();
        setDraft(null);
      }}
    />
  );
}

interface ReadDescriptionProps {
  readonly source: string | null;
  readonly canChange: boolean;
  readonly onStart: () => void;
}

/** The description as it reads, offering itself to be changed when it may be. */
function ReadDescription({ source, canChange, onStart }: ReadDescriptionProps): React.JSX.Element {
  const text = source ?? '';
  const isEmpty = text.trim() === '';

  if (!canChange) {
    return isEmpty ? (
      <p className={styles.missing}>No description provided.</p>
    ) : (
      <MarkdownText source={text} />
    );
  }

  if (isEmpty) {
    // A prompt rather than a note that nothing is there: somebody who may
    // write it is the person the note was for.
    return (
      <button type="button" className={styles.prompt} onClick={onStart}>
        Add a description
      </button>
    );
  }

  return (
    <div className={styles.editable}>
      {/* The words take the click; the pencil beside them is the same thing
          for a keyboard, and the hint that the words can be clicked at all. */}
      <div
        className={styles.words}
        title="Click to change the description"
        onClick={(event) => {
          const press = readDescriptionPress({
            target: event.target,
            within: event.currentTarget,
            selected: window.getSelection()?.toString() ?? '',
          });

          if (press.kind === 'open') {
            window.open(press.url, '_blank', 'noopener');
          }

          if (press.kind === 'edit') {
            onStart();
          }
        }}
      >
        <MarkdownText source={text} />
      </div>
      <span className={styles.hint}>
        <Button
          size="compact"
          aria-label="Change the description"
          title="Change the description"
          onClick={onStart}
        >
          <ButtonIcon>
            <PencilIcon size={12} />
          </ButtonIcon>
        </Button>
      </span>
    </div>
  );
}

interface DescriptionEditorProps extends EditableDescriptionProps {
  readonly draft: DescriptionDraft;
  readonly onChange: React.Dispatch<React.SetStateAction<DescriptionDraft | null>>;
  readonly onStop: () => void;
}

/** The description as markdown, with Save and Cancel for it alone. */
function DescriptionEditor({
  draft,
  uploadTo,
  saver,
  boxClassName,
  onChange,
  onStop,
}: DescriptionEditorProps): React.JSX.Element {
  const editor = useRef<HTMLDivElement>(null);
  const write = (next: (text: string) => string): void => {
    onChange((current) => (current === null ? null : writeDraft(current, next(current.text))));
  };

  // Straight into the words: somebody who clicked a sentence is about to type.
  useEffect(() => {
    editor.current?.querySelector('textarea')?.focus();
  }, []);

  return (
    <div
      ref={editor}
      className={styles.editor}
      onKeyDown={(event) => {
        // Cancels this and nothing else. Without stopping it here the panel
        // around would take the same Escape as a request to close.
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onStop();
        }
      }}
    >
      {draft.overtaken !== null && (
        <p className={styles.notice} role="status">
          Somebody else changed this description while you were writing, so it now shows theirs.{' '}
          <button
            type="button"
            className={styles.noticeAction}
            onClick={() => {
              onChange((current) => (current === null ? null : takeBackOvertaken(current)));
            }}
          >
            Put mine back instead
          </button>
        </p>
      )}

      <MarkdownField
        label="Description"
        className={joinClassNames(boxClassName, styles.box)}
        value={draft.text}
        files={{
          uploadTo,
          onInsert: (markdown: string) => {
            write((text) => appendBlock(text, markdown));
          },
        }}
        onChange={(event) => {
          const { value } = event.target;

          write(() => value);
        }}
        onReplace={(next: string) => {
          write(() => next);
        }}
      />

      {saver.problem !== null && (
        <p className={styles.problem} role="alert">
          {saver.problem}
        </p>
      )}

      <div className={styles.actions}>
        <Button
          tone="go"
          busy={saver.busy}
          busyLabel="Saving…"
          onClick={() => {
            saver.save(toSavedDescription(draft.text), onStop);
          }}
        >
          Save
        </Button>
        <Button tone="stop" onClick={onStop}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
