import { sql, type Database } from '@lpm/database';
import {
  projectBurndownQuery,
  PROJECT_BURNDOWN_DAYS,
  type BurndownDay,
  type ProjectBurndownView,
} from '@lpm/shared';

import { defineQueryHandler } from '../../../cqrs/query-registry.js';
import { requireActor, type RequestActor } from '../../../cqrs/request-context.js';
import { idealPointsOn, ProjectNotFoundError, type MembershipRole } from '../../../domain/index.js';
import {
  assertProjectPermission,
  canReachProject,
  loadMembershipRole,
  mayDo,
} from '../project-access.js';
import { addDays } from './schedule-timeline.js';

type BurndownMilestone = NonNullable<ProjectBurndownView['milestone']>;

/**
 * Points left, day by day, for the milestone that is running.
 *
 * The dashboard's burndown as a line rather than a percentage. A percentage
 * says how much is done; only a line against a pace says whether that is
 * enough, which is the question a burndown is read with.
 *
 * Counted from the cards, as the rest of the dashboard is. `created_at` and
 * `closed_at` are already on every card, so the history is there without a
 * table of daily snapshots — and a snapshot table is one more thing that could
 * disagree with the board.
 */
export const projectBurndownHandler = defineQueryHandler({
  definition: projectBurndownQuery,

  async execute(params: { slug: string }, context): Promise<ProjectBurndownView> {
    const actor = requireActor(context, projectBurndownQuery.name);
    const role = await loadMembershipRole(context.database, actor);

    assertProjectPermission({ actor, role, action: 'dashboard.view' });

    const project = await loadProject(context.database, { actor, role, slug: params.slug });

    if (project === undefined) {
      // Also what another account's project looks like, and one this actor was
      // never added to. Nobody learns a project exists by guessing at its slug.
      throw new ProjectNotFoundError();
    }

    /*
     * Which milestone is running is the release plan's to say, and the plan is
     * a second permission. Somebody granted the dashboard and not the plan gets
     * the whole project's line rather than a refusal — the screen already keeps
     * the rest of itself when the plan is refused — and rather than a line that
     * names the milestone they were not allowed to read about.
     */
    const milestone = mayDo({ actor, role, action: 'milestone.view' })
      ? await loadRunningMilestone(context.database, project.id)
      : undefined;

    const remaining = await loadRemaining(context.database, {
      projectId: project.id,
      milestoneId: milestone?.id ?? null,
      firstDay: milestone?.startsOn ?? addDays(project.today, 1 - PROJECT_BURNDOWN_DAYS),
    });

    return {
      milestone: milestone ?? null,
      days: withPace(remaining, milestone),
      today: project.today,
    };
  },
});

interface RemainingRow {
  readonly date: string;
  readonly remainingPoints: number;
}

/** The ideal line beside the real one, for a milestone; nothing for the whole project. */
function withPace(
  remaining: readonly RemainingRow[],
  milestone: BurndownMilestone | undefined,
): BurndownDay[] {
  if (milestone === undefined) {
    return remaining.map((day) => ({ ...day, idealPoints: null }));
  }

  const pace = {
    startsOn: milestone.startsOn,
    shipsOn: milestone.shipsOn,
    startingPoints: remaining[0]?.remainingPoints ?? 0,
  };

  return remaining.map((day) => ({ ...day, idealPoints: idealPointsOn(pace, day.date) }));
}

/**
 * The project, if this actor reaches it, and what day it is where the install runs.
 *
 * Today from the database rather than this process, as everywhere: it is the
 * clock every card's stamps were written against.
 */
async function loadProject(
  database: Database,
  request: { readonly actor: RequestActor; readonly role: MembershipRole; readonly slug: string },
): Promise<{ id: string; today: string } | undefined> {
  const result = await sql<{ id: string; today: string }>`
    select project.id as id, current_date as today
    from project
    where project.slug = ${request.slug}
      and project.account_id = ${request.actor.accountId}
      and ${canReachProject(request)}
  `.execute(database);

  return result.rows[0];
}

/**
 * The milestone running today.
 *
 * In the release plan's own order, so that if two overlap this picks the one
 * the dashboard's plan shows as running — the line and the days-left beside
 * its title cannot be about two different milestones.
 */
async function loadRunningMilestone(
  database: Database,
  projectId: string,
): Promise<BurndownMilestone | undefined> {
  return database
    .selectFrom('milestone')
    .select(['id', 'name', 'startsOn', 'shipsOn'])
    .where('projectId', '=', projectId)
    .where('startsOn', '<=', sql<string>`current_date`)
    .where('shipsOn', '>=', sql<string>`current_date`)
    .orderBy('startsOn')
    .orderBy('shipsOn')
    .orderBy('name')
    .limit(1)
    .executeTakeFirst();
}

interface RemainingQuery {
  readonly projectId: string;
  /** The milestone's cards only, or every card on the project when null. */
  readonly milestoneId: string | null;
  readonly firstDay: string;
}

/**
 * Points left at the end of every day from the first to today.
 *
 * A card counts on a day if it had been made by the end of it and had not yet
 * been closed. Every day comes back, including the ones where nothing moved: a
 * flat stretch is the part of a burndown somebody needs to see.
 *
 * Only cards with points. A card nobody has sized is not nothing; it is not a
 * number, and summing it as zero would draw a line lower than the truth.
 */
async function loadRemaining(database: Database, query: RemainingQuery): Promise<RemainingRow[]> {
  const inScope =
    query.milestoneId === null ? sql`true` : sql`card.milestone_id = ${query.milestoneId}`;

  const result = await sql<RemainingRow>`
    select
      series.day                                         as date,
      coalesce(sum(card.points) filter (
        where card.created_at::date <= series.day
          and (card.closed_at is null or card.closed_at::date > series.day)
      ), 0)::int                                         as remaining_points
    from (
      select generate_series(${query.firstDay}::date, current_date, interval '1 day')::date as day
    ) series
      left join card
        on card.project_id = ${query.projectId}
        and card.points is not null
        and ${inScope}
    group by series.day
    order by series.day
  `.execute(database);

  return result.rows;
}
