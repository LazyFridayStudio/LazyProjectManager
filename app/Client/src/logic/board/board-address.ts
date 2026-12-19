/**
 * Which board of which project is on screen.
 *
 * A project has more than one board, and the cache keeps each apart: the main
 * board and a sprint board are two answers, and drawing one while the other is
 * asked for is the bug this is here to make impossible.
 */
export interface BoardAddress {
  readonly slug: string;
  /** The board asked for, or undefined for the project's main board. */
  readonly boardId: string | undefined;
}

/**
 * The cache key for one board.
 *
 * Under `['board', baseUrl, slug]`, so everything that refreshes a project's
 * board by that prefix still refreshes whichever board is on screen.
 */
export function boardViewKey(baseUrl: string, address: BoardAddress): readonly unknown[] {
  return ['board', baseUrl, address.slug, address.boardId ?? null];
}

/** The task list's key for one board, kept beside the board's for the same reason. */
export function taskListKey(baseUrl: string, address: BoardAddress): readonly unknown[] {
  return ['board', baseUrl, 'tasks', address.slug, address.boardId ?? null];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A board id from the address or from storage, or undefined when there is
 * nothing usable.
 *
 * Both are somebody else's to write to, and a board id the server would refuse
 * as malformed is worse than none: none opens the main board, and a malformed
 * one opens an error.
 */
export function readBoardId(raw: string | null | undefined): string | undefined {
  return raw !== null && raw !== undefined && UUID.test(raw) ? raw : undefined;
}

/** Where the board last looked at in one project is kept. */
export function storedBoardKey(slug: string): string {
  return `lpm.board.${slug}`;
}

/**
 * The board somebody last looked at in a project, on this machine.
 *
 * Per project and per machine, as the column width is: which sprint somebody is
 * working through is a thing about them, and a board that synced would mean the
 * last person to switch decided it for everybody. Storage can be missing, which
 * opens the main board, which is a fine place to start.
 */
export function rememberedBoard(slug: string): string | undefined {
  try {
    return readBoardId(window.localStorage.getItem(storedBoardKey(slug)));
  } catch {
    return undefined;
  }
}

export function rememberBoard(slug: string, boardId: string): void {
  try {
    window.localStorage.setItem(storedBoardKey(slug), boardId);
  } catch {
    // Remembered for this visit only, which is the same board until a reload.
  }
}
