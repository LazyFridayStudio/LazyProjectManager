import type { BoardSummary } from '@lpm/shared';
import { useState } from 'react';

import { describeFailure, readFieldProblems } from '../../api/failure-messages.js';
import { Button, Field, Select, useModalDialog } from '../ui/index.js';
import styles from '../projects/NewProjectDialog.module.css';
import {
  useArchiveBoard,
  useCreateBoard,
  useMoveBoard,
  useUpdateBoard,
} from '../../logic/board/use-boards.js';

export interface BoardDialogProps {
  readonly projectId: string;
  readonly projectSlug: string;
  /** The board being changed, or null when one is being made. */
  readonly board: BoardSummary | null;
  /** Every board the project has in use, the main one first. */
  readonly boards: readonly BoardSummary[];
  /** The board whose lists a new one starts with, unless somebody picks another. */
  readonly copyFrom?: string | undefined;
  readonly onClose: () => void;
  /** Shows a board: the one just made, or where the cards went from one removed. */
  readonly onShow: (boardId: string) => void;
}

/**
 * Makes a board, or changes one that is already there.
 *
 * One dialog for both, the way the list dialog is: a name is a name whether it
 * is being given or changed, and two forms for it is how they come to disagree.
 */
export function BoardDialog(props: BoardDialogProps): React.JSX.Element {
  const dialog = useModalDialog(props.onClose);

  return (
    <dialog
      {...dialog.dialogProps}
      className={styles.dialog}
      aria-label={props.board === null ? 'New board' : 'Board settings'}
    >
      {props.board === null ? (
        <NewBoardForm {...props} onDone={dialog.close} />
      ) : (
        <BoardSettingsForm {...props} board={props.board} onDone={dialog.close} />
      )}
    </dialog>
  );
}

interface FormProps extends Omit<BoardDialogProps, 'onClose'> {
  readonly onDone: () => void;
}

/** The value of "start with the usual lists", which is not a board. */
const USUAL_LISTS = '';

/**
 * A new board, and what lists it starts with.
 *
 * The lists of the board on screen by default, because a sprint is usually the
 * same way of working on a smaller pile — and a board with nothing in common
 * with the others is one choice away rather than the only choice.
 */
function NewBoardForm({ projectId, projectSlug, boards, copyFrom, onDone, onShow }: FormProps) {
  const [name, setName] = useState('');
  const [source, setSource] = useState(copyFrom ?? boards[0]?.id ?? USUAL_LISTS);
  const createBoard = useCreateBoard(projectSlug);
  const problems = readFieldProblems(createBoard.error);

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        createBoard.mutate(
          {
            projectId,
            name,
            copyListsFrom: source === USUAL_LISTS ? null : source,
          },
          {
            onSuccess: (made) => {
              onDone();
              if (made.id !== undefined) onShow(made.id);
            },
          },
        );
      }}
    >
      <h2 className={styles.heading}>New board</h2>
      <p className={styles.explanation}>
        A board of its own, for a sprint or for one part of the work. Its cards stay on it until
        somebody moves them.
      </p>

      <Field
        label="Name"
        autoFocus
        placeholder="QOL sprint"
        value={name}
        onChange={(event) => {
          setName(event.target.value);
        }}
        problem={problems.name}
      />

      <Select
        label="Lists"
        options={[
          ...boards.map((board) => ({ value: board.id, label: `The same as ${board.name}` })),
          { value: USUAL_LISTS, label: 'The usual lists' },
        ]}
        value={source}
        onChange={(event) => {
          setSource(event.target.value);
        }}
        problem={problems.copyListsFrom}
      />

      <Failure error={createBoard.error} problems={problems} />

      <div className={styles.actions}>
        <Button tone="stop" onClick={onDone}>
          Cancel
        </Button>
        <Button tone="go" type="submit" busy={createBoard.isPending} busyLabel="Making…">
          Make board
        </Button>
      </div>
    </form>
  );
}

interface SettingsProps extends FormProps {
  readonly board: BoardSummary;
}

/** Renaming a board, making it the main one, and removing it. */
function BoardSettingsForm(props: SettingsProps): React.JSX.Element {
  const { board, projectSlug, onDone } = props;
  const [name, setName] = useState(board.name);
  const updateBoard = useUpdateBoard(projectSlug);
  const problems = readFieldProblems(updateBoard.error);

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        updateBoard.mutate({ boardId: board.id, name }, { onSuccess: onDone });
      }}
    >
      <h2 className={styles.heading}>{board.name}</h2>

      <Field
        label="Name"
        autoFocus
        value={name}
        onChange={(event) => {
          setName(event.target.value);
        }}
        problem={problems.name}
      />

      <Failure error={updateBoard.error} problems={problems} />

      <MakeMain {...props} />
      <RemoveBoard {...props} />

      <div className={styles.actions}>
        <Button tone="stop" onClick={onDone}>
          Cancel
        </Button>
        <Button tone="go" type="submit" busy={updateBoard.isPending} busyLabel="Saving…">
          Save board
        </Button>
      </div>
    </form>
  );
}

/**
 * Puts this board first, which is what makes it the main one.
 *
 * Said in full because being first is not only an order: new issues from the
 * repository arrive on the main board, and it is the one a project opens on.
 */
function MakeMain({ board, boards, projectSlug, onDone }: SettingsProps) {
  const moveBoard = useMoveBoard(projectSlug);
  const main = boards[0];

  if (main === undefined || main.id === board.id) {
    return (
      <p className={styles.explanation}>
        This is the main board: new issues from the repository arrive here, and the project opens on
        it.
      </p>
    );
  }

  return (
    <>
      <h3 className={styles.heading}>Main board</h3>
      <p className={styles.explanation}>
        {main.name} is the main board. New issues from the repository arrive on the main board, and
        the project opens on it.
      </p>
      <Failure error={moveBoard.error} problems={{}} />
      <div className={styles.actions}>
        <Button
          busy={moveBoard.isPending}
          busyLabel="Moving…"
          onClick={() => {
            moveBoard.mutate({ boardId: board.id, beforeBoardId: main.id }, { onSuccess: onDone });
          }}
        >
          Use as the main board
        </Button>
      </div>
    </>
  );
}

/**
 * Takes the board away, and says where its cards go first.
 *
 * Always asked, not only when the picker counts open cards: finished cards move
 * too, and the picker does not count those. A project keeps at least one board,
 * so the last one offers nothing to press.
 */
function RemoveBoard({ board, boards, projectSlug, onDone, onShow }: SettingsProps) {
  const others = boards.filter((other) => other.id !== board.id);
  const [destination, setDestination] = useState(others[0]?.id ?? '');
  const archiveBoard = useArchiveBoard(projectSlug);
  const problems = readFieldProblems(archiveBoard.error);

  if (others.length === 0) {
    return null;
  }

  return (
    <>
      <h3 className={styles.heading}>Remove</h3>
      <p className={styles.explanation}>
        Its cards move to the board chosen here, onto the list with the same name, and finished
        cards stay finished. The board itself does not come back.
      </p>

      <Select
        label="Move the cards to"
        options={others.map((other) => ({ value: other.id, label: other.name }))}
        value={destination}
        onChange={(event) => {
          setDestination(event.target.value);
        }}
        problem={problems.moveCardsToBoardId}
      />

      <Failure error={archiveBoard.error} problems={problems} />

      <div className={styles.actions}>
        <Button
          tone="stop"
          busy={archiveBoard.isPending}
          busyLabel="Removing…"
          onClick={() => {
            archiveBoard.mutate(
              { boardId: board.id, moveCardsToBoardId: destination },
              {
                onSuccess: () => {
                  onDone();
                  onShow(destination);
                },
              },
            );
          }}
        >
          Remove board
        </Button>
      </div>
    </>
  );
}

/** A failure no field owns, said under the form. */
function Failure({
  error,
  problems,
}: {
  readonly error: Error | null;
  readonly problems: Readonly<Record<string, string | undefined>>;
}): React.JSX.Element | null {
  if (error === null || Object.keys(problems).length > 0) {
    return null;
  }

  return (
    <p className={styles.problem} role="alert">
      {describeFailure(error)}
    </p>
  );
}
