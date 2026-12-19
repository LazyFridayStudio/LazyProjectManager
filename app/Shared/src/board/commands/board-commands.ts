import { z } from 'zod';

import { defineCommand } from '../../envelope/command-definition.js';
import { boardNameSchema } from '../board-vocabulary.js';

const boardIdSchema = z.string().uuid();

/**
 * Adds a board to a project.
 *
 * It starts with a copy of `copyListsFrom`'s lists — names, colours and limits —
 * because the board somebody is looking at when they make a new one is nearly
 * always the shape they want again: a sprint board has the columns the last
 * sprint had. After that the lists are its own. Leaving it out starts the board
 * with the lists every new project gets.
 *
 * It goes last in the picker, so making a board never changes which one is the
 * main board.
 */
export const createBoardCommand = defineCommand(
  'board.createBoard',
  z.object({
    projectId: z.string().uuid(),
    name: boardNameSchema,
    copyListsFrom: boardIdSchema.nullish(),
  }),
);

/** Renames a board. */
export const updateBoardCommand = defineCommand(
  'board.updateBoard',
  z.object({
    boardId: boardIdSchema,
    name: boardNameSchema,
  }),
);

/**
 * Moves a board to another place in the project's order.
 *
 * Neighbours rather than an index, as a list move takes them. The first board
 * is the main board, so making one the main board is moving it in front of the
 * one that is.
 */
export const moveBoardCommand = defineCommand(
  'board.moveBoard',
  z.object({
    boardId: boardIdSchema,
    /** The board it should end up in front of. Null means it goes last. */
    beforeBoardId: boardIdSchema.nullish(),
    /** The board it should end up behind. Null means it goes first. */
    afterBoardId: boardIdSchema.nullish(),
  }),
);

/**
 * Takes a board out of use.
 *
 * Its cards have to go somewhere, as a list's do: `moveCardsToBoardId` says
 * which board, and each card lands there the way `board.moveCardToBoard` would
 * put it. The command refuses rather than stranding them. An empty board can be
 * removed without naming one, and the last board a project has cannot be
 * removed at all.
 */
export const archiveBoardCommand = defineCommand(
  'board.archiveBoard',
  z.object({
    boardId: boardIdSchema,
    moveCardsToBoardId: boardIdSchema.nullish(),
  }),
);

/**
 * Sends a card to another of its project's boards.
 *
 * The board's own lists are not the card's old board's, so the server picks the
 * list: the one with the same name, the first list when there is none, and the
 * last one for a card that is closed. **Changing board never opens or closes a
 * card.** It lands at the end of that list.
 *
 * Moving a card within its board is `board.moveCard`.
 */
export const moveCardToBoardCommand = defineCommand(
  'board.moveCardToBoard',
  z.object({
    cardId: z.string().uuid(),
    toBoardId: boardIdSchema,
  }),
);
