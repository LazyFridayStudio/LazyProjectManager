import { useNavigate } from '@tanstack/react-router';
import { useEffect, useMemo } from 'react';

import { readBoardId, rememberBoard, rememberedBoard, type BoardAddress } from './board-address.js';
import { readTaskSearch, tasksAddress, type TasksAddressSearch } from './task-search.js';

/**
 * The board to open: the one the address names, else the one last looked at in
 * this project, else the main board — searched for whatever the address says.
 *
 * What was remembered is read once per project rather than on every render. The
 * screen remembers the board it is showing as soon as it shows it, so reading it
 * again would turn "the main board" into the main board's id a moment later —
 * a different cache entry for the same board, which reloads the board and shuts
 * whatever was open over it.
 */
export function useBoardToOpen(slug: string, asked: TasksAddressSearch): BoardAddress {
  const remembered = useMemo(() => rememberedBoard(slug), [slug]);

  return {
    slug,
    boardId: readBoardId(asked.board) ?? remembered,
    search: readTaskSearch(asked.search),
  };
}

/**
 * Remembers the board on screen as the one to open next time in this project.
 *
 * The board the server answered with rather than the one asked for: a board
 * asked for that has since been removed opens the main one, and that is what
 * should be remembered.
 */
export function useRemembersBoard(slug: string, boardId: string): void {
  useEffect(() => {
    rememberBoard(slug, boardId);
  }, [slug, boardId]);
}

/** Which of the two Tasks screens, by the path it lives at. */
type TasksView = 'board' | 'list';

function pathOf(view: TasksView): '/p/$slug/tasks' | '/p/$slug/tasks/all' {
  return view === 'board' ? '/p/$slug/tasks' : '/p/$slug/tasks/all';
}

/**
 * Shows another of the project's boards, in whichever view is on screen.
 *
 * The search goes with it: somebody looking for the crane card on the main
 * board who switches to the sprint is still looking for the crane card.
 */
export function useShowsBoard(
  slug: string,
  view: TasksView,
  search: string,
): (boardId: string) => void {
  const navigate = useNavigate();

  return (boardId: string) => {
    void navigate({ to: pathOf(view), params: { slug }, search: tasksAddress(boardId, search) });
  };
}

/**
 * Searches the board on screen for something else.
 *
 * In place of the address rather than after it: every search settled on while
 * somebody types would otherwise be a step Back has to walk through, and Back
 * from a search should leave the screen, not spell the word out in reverse.
 */
export function useShowsSearch(
  slug: string,
  view: TasksView,
  boardId: string,
): (search: string) => void {
  const navigate = useNavigate();

  return (search: string) => {
    void navigate({
      to: pathOf(view),
      params: { slug },
      search: tasksAddress(boardId, search),
      replace: true,
    });
  };
}
