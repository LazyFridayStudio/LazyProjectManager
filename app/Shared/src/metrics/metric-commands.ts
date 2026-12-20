import { z } from 'zod';

import { defineCommand } from '../envelope/command-definition.js';
import {
  blockColumnSchema,
  blockHeightSchema,
  blockRowSchema,
  blocksOverlap,
  blockWidthSchema,
  MOST_GRID_COLUMNS,
} from './metric-blocks.js';
import {
  boardSourceSchema,
  metricReadIntervalSchema,
  readWorkshopItemId,
  steamKeySchema,
} from './metric-vocabulary.js';

/** The most items one paste can track: a studio's whole Workshop page, with room to spare. */
export const MOST_ITEMS_TRACKED_AT_ONCE = 50;

/**
 * Starts tracking Workshop items on a project's Metrics tab.
 *
 * `items` are links or ids, as pasted: the item's page, its change notes, or
 * the number on its own. Every one is asked of Steam before anything is kept,
 * so an id Steam does not know is refused, naming it — and the same answer is
 * the item's first reading, so its tile has numbers at once.
 *
 * An item the project already tracks is left as it is rather than refused:
 * pasting the whole list again to add the one new mod should add that mod.
 * Answers with the id of the first item it started tracking, if any.
 */
export const trackMetricsCommand = defineCommand(
  'metrics.track',
  z
    .object({
      projectId: z.string().uuid(),
      items: z
        .array(z.string().trim().min(1).max(500))
        .min(1, 'Paste a Workshop link or id.')
        .max(
          MOST_ITEMS_TRACKED_AT_ONCE,
          `Track up to ${String(MOST_ITEMS_TRACKED_AT_ONCE)} items at once.`,
        ),
    })
    .superRefine((input, context) => {
      for (const [index, item] of input.items.entries()) {
        if (readWorkshopItemId(item) === null) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['items', index],
            message: `${item} is not a Workshop link or id.`,
          });
        }
      }
    }),
);

/**
 * Puts a measure of the project's own board on its Metrics tab: open against
 * closed, what is in progress and for how long, what closed this week, what is
 * blocked or late.
 *
 * Over one board, or every board in the project with `boardId: null`. The
 * same measure of the same board is only added once; asking again answers the
 * one already there.
 */
export const addBoardMeasureCommand = defineCommand(
  'metrics.addBoardMeasure',
  z.object({
    projectId: z.string().uuid(),
    measure: boardSourceSchema,
    boardId: z.string().uuid().nullable(),
  }),
);

/**
 * Puts the Workshop overview on a project's Metrics tab: every Workshop item it
 * tracks, added up, with the same figures an item has.
 *
 * One a project. Asking again answers the one already there.
 */
export const addWorkshopOverviewCommand = defineCommand(
  'metrics.addOverview',
  z.object({ projectId: z.string().uuid() }),
);

/** The most blocks one arranging lists: far more than a tab is ever given. */
export const MOST_BLOCKS_ARRANGED = 500;

/**
 * Lays out a project's Metrics tab: every block, where it sits on the grid and
 * how many columns and rows it covers.
 *
 * The whole tab at once rather than one move, so a drag and a stretch are the
 * same command and what is saved is exactly what was on the screen. Blocks may
 * leave gaps between them but never cover each other. A block left off the
 * list goes back to the foot of the tab, laid after the ones on it, so one
 * tracked in another tab a moment ago is not lost.
 */
export const arrangeMetricsCommand = defineCommand(
  'metrics.arrange',
  z.object({
    projectId: z.string().uuid(),
    blocks: z
      .array(
        z
          .object({
            metricId: z.string().uuid(),
            column: blockColumnSchema,
            row: blockRowSchema,
            width: blockWidthSchema,
            height: blockHeightSchema,
          })
          .refine((block) => block.column + block.width <= MOST_GRID_COLUMNS, {
            message: 'Off the edge of the grid.',
            path: ['column'],
          }),
      )
      .min(1)
      .max(MOST_BLOCKS_ARRANGED)
      .refine(
        (blocks) => new Set(blocks.map((block) => block.metricId)).size === blocks.length,
        'Each block once.',
      )
      .refine(
        (blocks) =>
          blocks.every((block, index) =>
            blocks.slice(index + 1).every((other) => !blocksOverlap(block, other)),
          ),
        'Two blocks cover the same cell.',
      ),
  }),
);

/**
 * Stops tracking an item. It goes to the bin with its history for a week, and
 * comes back with every reading it had: Steam keeps no history, so a reading
 * thrown away is one nobody can ask for again.
 */
export const removeMetricCommand = defineCommand(
  'metrics.remove',
  z.object({ metricId: z.string().uuid() }),
);

/**
 * Gives a project a Steam Web API key, or takes it away with `null`.
 *
 * Optional: without one the Workshop still says subscribers, favourites and
 * visitors. With one it says likes, dislikes, comments and awards as well. The
 * key is checked with Steam before it is kept, kept encrypted, and never
 * returned by anything. Every item is read again straight away, with or
 * without it.
 */
export const setSteamKeyCommand = defineCommand(
  'metrics.setSteamKey',
  z.object({
    projectId: z.string().uuid(),
    key: steamKeySchema.nullable(),
  }),
);

/**
 * How often a project's metrics are read: every 30, 60, 720 or 1,440 minutes.
 *
 * Every block is due again one new interval after its last reading, so a
 * shorter one takes effect at once and a longer one waits out the difference.
 */
export const setMetricReadIntervalCommand = defineCommand(
  'metrics.setReadInterval',
  z.object({
    projectId: z.string().uuid(),
    minutes: metricReadIntervalSchema,
  }),
);
