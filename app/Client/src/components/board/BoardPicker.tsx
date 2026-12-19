import type { BoardSummary, BoardView, TaskListView } from '@lpm/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useShowsBoard } from '../../logic/board/use-board-choice.js';
import { ChevronIcon, usePresence } from '../ui/index.js';
import { BoardDialog } from './BoardDialog.js';
import styles from './BoardPicker.module.css';
import { TaskTabs } from './TaskTabs.js';

export interface BoardPickerProps {
  readonly projectId: string;
  readonly projectSlug: string;
  /** Every board the project has in use, the main one first. */
  readonly boards: readonly BoardSummary[];
  /** The board on screen. */
  readonly boardId: string;
  readonly canWrite: boolean;
  /** Shows another board, which is a change of address rather than of state. */
  readonly onChoose: (boardId: string) => void;
}

/** What the picker has open: its list, or the dialog for one board or a new one. */
type Opened = 'nothing' | 'menu' | 'new' | 'settings';

/**
 * Which of the project's boards is on screen, and the way to the others.
 *
 * In the header rather than in the sidebar, because it is a choice about this
 * screen: the sidebar says which part of the project you are in, and a board is
 * one way of dividing the work inside the Tasks part. A project with one board
 * still shows it, named, because that is where the way to make a second one is.
 */
export function BoardPicker(props: BoardPickerProps): React.JSX.Element {
  const { boards, boardId, canWrite, onChoose } = props;
  const [opened, setOpened] = useState<Opened>('nothing');
  const holder = useRef<HTMLDivElement>(null);
  const isOpen = opened === 'menu';
  const menu = usePresence<HTMLDivElement>(isOpen, 'menu');
  const current = boards.find((board) => board.id === boardId) ?? boards[0];
  const close = useCallback((): void => {
    setOpened('nothing');
  }, []);

  useClosesFromOutside(holder, isOpen, close);

  return (
    <div
      ref={holder}
      className={styles.picker}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && isOpen) {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <PickerButton
        name={current?.name ?? 'Board'}
        isOpen={isOpen}
        onToggle={() => {
          setOpened(isOpen ? 'nothing' : 'menu');
        }}
      />

      {menu.isPresent && (
        <div ref={menu.ref} className={styles.menu} role="menu" aria-label="Boards">
          {boards.map((board, index) => (
            <BoardChoice
              key={board.id}
              board={board}
              isMain={index === 0}
              isCurrent={board.id === current?.id}
              onChoose={() => {
                close();
                onChoose(board.id);
              }}
            />
          ))}

          {canWrite && <BoardActions onOpen={setOpened} />}
        </div>
      )}

      {(opened === 'new' || opened === 'settings') && (
        <BoardDialog
          projectId={props.projectId}
          projectSlug={props.projectSlug}
          board={opened === 'settings' ? (current ?? null) : null}
          boards={boards}
          copyFrom={current?.id}
          onClose={close}
          onShow={onChoose}
        />
      )}
    </div>
  );
}

/**
 * The board picker and the view tabs, side by side in the Tasks header.
 *
 * One component for both Tasks screens, because they ask the same two
 * questions of the same board: which board, then which way to look at it.
 * Both keep the search, so changing either answer is not starting again.
 */
export function BoardAndView({
  view,
  active,
  search,
}: {
  readonly view: Pick<BoardView | TaskListView, 'project' | 'boards' | 'boardId'>;
  readonly active: 'board' | 'list';
  /** What the board on screen is searched for, or `''`. */
  readonly search: string;
}): React.JSX.Element {
  const showBoard = useShowsBoard(view.project.slug, active, search);

  return (
    <>
      <BoardPicker
        projectId={view.project.id}
        projectSlug={view.project.slug}
        boards={view.boards}
        boardId={view.boardId}
        canWrite={!view.project.archived}
        onChoose={showBoard}
      />
      <TaskTabs slug={view.project.slug} boardId={view.boardId} search={search} active={active} />
    </>
  );
}

/** The board on screen, by name, and what opens the list of the others. */
function PickerButton({
  name,
  isOpen,
  onToggle,
}: {
  readonly name: string;
  readonly isOpen: boolean;
  readonly onToggle: () => void;
}): React.JSX.Element {
  return (
    <button
      type="button"
      className={styles.trigger}
      aria-haspopup="menu"
      aria-expanded={isOpen}
      aria-label={`Board: ${name}. Choose another`}
      onClick={onToggle}
    >
      <span className={styles.triggerName}>{name}</span>
      <ChevronIcon isOpen size={14} className={styles.chevron} />
    </button>
  );
}

/**
 * One board in the list: its name, how much is open on it, and whether it is
 * the main one.
 *
 * The main board says so because it is the one thing about it that is not
 * visible: new issues from the repository arrive there, and it is what opens
 * when nobody has chosen.
 */
function BoardChoice({
  board,
  isMain,
  isCurrent,
  onChoose,
}: {
  readonly board: BoardSummary;
  readonly isMain: boolean;
  readonly isCurrent: boolean;
  readonly onChoose: () => void;
}): React.JSX.Element {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={isCurrent}
      className={styles.choice}
      onClick={onChoose}
    >
      <span className={styles.choiceName}>{board.name}</span>
      {isMain && <span className={styles.main}>Main</span>}
      <span className={styles.count} aria-label={`${String(board.openCards)} open cards`}>
        {board.openCards}
      </span>
    </button>
  );
}

/** Below a rule, because making and changing a board is not choosing one. */
function BoardActions({ onOpen }: { readonly onOpen: (opened: Opened) => void }) {
  return (
    <>
      <span className={styles.rule} role="separator" />
      <button
        type="button"
        role="menuitem"
        className={styles.make}
        onClick={() => {
          onOpen('new');
        }}
      >
        + New board
      </button>
      <button
        type="button"
        role="menuitem"
        className={styles.action}
        onClick={() => {
          onOpen('settings');
        }}
      >
        Board settings
      </button>
    </>
  );
}

/** A press anywhere else closes the list, as a menu does. */
function useClosesFromOutside(
  holder: React.RefObject<HTMLDivElement | null>,
  isOpen: boolean,
  close: () => void,
): void {
  useEffect(() => {
    if (!isOpen) return undefined;

    const closeFromOutside = (event: PointerEvent): void => {
      if (!(event.target instanceof Node) || holder.current?.contains(event.target) !== true) {
        close();
      }
    };

    document.addEventListener('pointerdown', closeFromOutside);

    return () => {
      document.removeEventListener('pointerdown', closeFromOutside);
    };
  }, [holder, isOpen, close]);
}
