import { useNavigate } from '@tanstack/react-router';
import { useEffect, useMemo } from 'react';

import { readBoardId, rememberBoard, rememberedBoard, type BoardAddress } from './board-address.js';

/**
 * The board to open: the one the address names, else the one last looked at in
 * this project, else the main board.
 *
 * What was remembered is read once per project rather than on every render. The
 * screen remembers the board it is showing as soon as it shows it, so reading it
 * again would turn "the main board" into the main board's id a moment later —
 * a different cache entry for the same board, which reloads the board and shuts
 * whatever was open over it.
 */
export function useBoardToOpen(slug: string, asked: string | undefined): BoardAddress {
  const remembered = useMemo(() => rememberedBoard(slug), [slug]);

  return { slug, boardId: readBoardId(asked) ?? remembered };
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

/** Shows another of the project's boards, in whichever view is on screen. */
export function useShowsBoard(slug: string, view: 'board' | 'list'): (boardId: string) => void {
  const navigate = useNavigate();

  return (boardId: string) => {
    void navigate({
      to: view === 'board' ? '/p/$slug/tasks' : '/p/$slug/tasks/all',
      params: { slug },
      search: { board: boardId },
    });
  };
}
