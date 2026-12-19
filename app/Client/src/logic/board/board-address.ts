/**
 * Which board of which project is on screen, and what it is searched for.
 *
 * A project has more than one board, and the cache keeps each apart: the main
 * board and a sprint board are two answers, and drawing one while the other is
 * asked for is the bug this is here to make impossible. A search is the same:
 * the board searched for `crane` is a different answer from the whole board.
 */
export interface BoardAddress {
  readonly slug: string;
  /** The board asked for, or undefined for the project's main board. */
  readonly boardId: string | undefined;
  /** What the cards are narrowed to, trimmed, or `''` for every card. */
  readonly search: string;
}

/**
 * The cache key for one board.
 *
 * Under `['board', baseUrl, slug]`, so everything that refreshes a project's
 * board by that prefix still refreshes whichever board is on screen, searched
 * or not.
 */
export function boardViewKey(baseUrl: string, address: BoardAddress): readonly unknown[] {
  return ['board', baseUrl, address.slug, address.boardId ?? null, address.search];
}

/** The task list's key for one board, kept beside the board's for the same reason. */
export function taskListKey(baseUrl: string, address: BoardAddress): readonly unknown[] {
  return ['board', baseUrl, 'tasks', address.slug, address.boardId ?? null, address.search];
}

/**
 * What `board.view` and `board.taskList` are asked for an address.
 *
 * No search is left off rather than sent empty, so asking for a whole board is
 * the request it always was.
 */
export function boardQueryParams(address: BoardAddress): {
  slug: string;
  boardId: string | undefined;
  search: string | undefined;
} {
  return {
    slug: address.slug,
    boardId: address.boardId,
    search: address.search === '' ? undefined : address.search,
  };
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
