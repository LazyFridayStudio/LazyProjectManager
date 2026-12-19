import { daysUntil } from '@lpm/shared';

export interface BurndownPace {
  /** The milestone's first day, where the line starts. */
  readonly startsOn: string;
  /** The day it ships, where an even pace reaches nothing left. */
  readonly shipsOn: string;
  /** Points left at the end of the first day, which is what the pace burns down. */
  readonly startingPoints: number;
}

/**
 * Where the line would be on a day, burning down at an even pace.
 *
 * A straight line from what was left on the first day to nothing on the ship
 * date. Measured from the first day's points rather than today's, because the
 * question it answers is whether the milestone is keeping the pace it started
 * with — and scope that grew since is exactly what should show as the real line
 * sitting above it.
 *
 * Never below nothing: a day after the ship date has no work left to plan, and
 * a pace line that went negative would claim the team owes points back.
 *
 * Rounded to a tenth, which is finer than anybody estimates in and coarse
 * enough that the tooltip does not read `13.333333333333334`.
 */
export function idealPointsOn(pace: BurndownPace, date: string): number {
  const span = Math.max(1, daysUntil(pace.shipsOn, pace.startsOn));
  const left = Math.max(0, daysUntil(pace.shipsOn, date));

  return Math.round((pace.startingPoints * Math.min(span, left) * 10) / span) / 10;
}
