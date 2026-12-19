import { z } from 'zod';

import { defineQuery } from '../../envelope/query-definition.js';
import { calendarDateSchema, projectSlugSchema } from '../project-vocabulary.js';

/**
 * How far back the whole project's line reaches, when no milestone is running.
 *
 * A month, because a project-wide line has no date to aim at: it is read for
 * its slope, and a month of slope is enough to see whether the backlog is
 * shrinking without the line flattening into a project's whole history.
 */
export const PROJECT_BURNDOWN_DAYS = 30;

/** One day on the line. */
export const burndownDaySchema = z.object({
  /** `2026-08-24`. */
  date: calendarDateSchema,
  /**
   * Points on cards that existed by the end of the day and were not yet closed.
   *
   * A card added halfway through counts from the day it was made, so the line
   * goes up when the scope does — which is the half of a missed date that a
   * line drawn from today's cards would hide.
   */
  remainingPoints: z.number().int(),
  /**
   * Where the line would be at an even pace to nothing left on the ship date.
   *
   * Null for the whole project, which has no ship date to aim at.
   */
  idealPoints: z.number().nullable(),
});

/** The milestone the line is drawn for. */
export const burndownMilestoneSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  startsOn: calendarDateSchema,
  shipsOn: calendarDateSchema,
});

export const projectBurndownViewSchema = z.object({
  /**
   * The running milestone, or null for the whole project.
   *
   * Null as well for somebody who may see the dashboard and not the release
   * plan: the line falls back to the project rather than telling them which
   * milestone is running.
   */
  milestone: burndownMilestoneSchema.nullable(),
  /** Oldest first, ending today. */
  days: z.array(burndownDaySchema),
  /** Today where the install runs, which is the day the line ends on. */
  today: calendarDateSchema,
});

export type ProjectBurndownView = z.infer<typeof projectBurndownViewSchema>;
export type BurndownDay = z.infer<typeof burndownDaySchema>;

/**
 * Points left, day by day, for the milestone that is running.
 *
 * Its own query rather than more of the dashboard's: the dashboard is one
 * statement read by everybody, and a series of days is a different shape of
 * answer behind a second permission.
 */
export const projectBurndownQuery = defineQuery(
  'projects.burndown',
  z.object({ slug: projectSlugSchema }),
  projectBurndownViewSchema,
);
