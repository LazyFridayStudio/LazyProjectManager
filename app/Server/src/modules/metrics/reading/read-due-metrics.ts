import { sql, type Database } from '@lpm/database';
import { describeMetricSource, isBoardSource, metricSourceSchema } from '@lpm/shared';

import { DomainError } from '../../../domain/index.js';
import type { FetchLike } from '../../scm/forge/github-app.js';
import { measureBoard } from '../board/measure-board.js';
import { loadSteamKey } from '../metric-access.js';
import { recordFailure, recordReading } from '../record-reading.js';
import { askSteamAboutItems, SteamUnavailableError } from '../steam-client.js';

/**
 * How long a claimed item is held while it is read.
 *
 * Long enough for Steam on a bad day. A worker that dies part-way leaves its
 * items due again once this passes, rather than never.
 */
const CLAIM_HOLD_MS = 10 * 60 * 1000;

/** The most items one pass reads. Every project's in one request each, so it is rarely reached. */
const MOST_ITEMS_A_PASS = 500;

export interface MetricReadingPass {
  readonly database: Database;
  /** The key a project's Steam key was encrypted with, if this install has one. */
  readonly appSecret: string | undefined;
  readonly fetch: FetchLike;
  readonly now: Date;
  /** Told about a project whose items could not be read. The worker writes it to stderr. */
  readonly onProjectError?: (projectId: string, error: unknown) => void;
}

/** A block to read: which, whose, and what it measures. */
export interface MetricToRead {
  readonly id: string;
  readonly projectId: string;
  readonly source: string;
  readonly externalId: string;
}

type ClaimedMetric = MetricToRead;

/**
 * Reads every item whose clock has come round, and answers how many it dealt
 * with: Workshop items in one request to Steam per project, and the board's
 * measures off the board itself.
 *
 * Asked on every pass and almost always answers nothing: what is due is a
 * `where` clause, and an item read within the hour is not selected.
 *
 * Per project because a key is per project. One project Steam will not answer
 * for is written down on its own items and does not stop the ones behind it.
 */
export async function readDueMetrics(pass: MetricReadingPass): Promise<number> {
  const claimed = await claimDueMetrics(pass.database, pass.now);

  for (const [projectId, metrics] of byProject(claimed)) {
    await readBlocks(pass, { projectId, metrics });
  }

  return claimed.length;
}

/**
 * Reads some of one project's blocks, whatever their clocks say, and writes
 * each down: a reading, or why there was none.
 *
 * What a pass does with what it claimed, and what a lead's refresh does with
 * the block it was pressed on: the same request to Steam, written down the same
 * way, so a refresh that fails says so on the tile just as a pass would.
 */
export async function readBlocks(
  pass: MetricReadingPass,
  project: { readonly projectId: string; readonly metrics: readonly MetricToRead[] },
): Promise<void> {
  const { projectId, metrics } = project;
  const workshop = metrics.filter((metric) => metric.source === 'steamWorkshop');

  if (workshop.length > 0) {
    await readProject(pass, { projectId, metrics: workshop });
  }

  await measureProject(pass, {
    projectId,
    metrics: metrics.filter((metric) => metric.source !== 'steamWorkshop'),
  });
}

/**
 * Takes the items that are due, so no other worker reads them at the same time.
 *
 * Claimed by moving their clock on by the hold, inside one statement, with
 * `skip locked` deciding the race: two workers reading this at the same moment
 * split the items rather than both asking Steam about every one.
 */
async function claimDueMetrics(database: Database, now: Date): Promise<ClaimedMetric[]> {
  const held = new Date(now.getTime() + CLAIM_HOLD_MS);
  // Read back camelCase: the plugin renames a raw statement's columns too.
  const claimed = await sql<ClaimedMetric>`
    update metric
    set next_read_at = ${held}
    where id in (
      select metric.id
      from metric
      join project on project.id = metric.project_id
      where metric.next_read_at <= ${now}
        -- An archived project is read-only, and so is what it tracks.
        and project.archived_at is null
        -- Added up from the items whenever it is asked for, so never read.
        and metric.source <> 'steamOverview'
      order by metric.next_read_at
      limit ${MOST_ITEMS_A_PASS}
      for update of metric skip locked
    )
    returning id, project_id, source, external_id
  `.execute(database);

  return claimed.rows;
}

function byProject(metrics: readonly ClaimedMetric[]): Map<string, ClaimedMetric[]> {
  const grouped = new Map<string, ClaimedMetric[]>();

  for (const metric of metrics) {
    grouped.set(metric.projectId, [...(grouped.get(metric.projectId) ?? []), metric]);
  }

  return grouped;
}

async function readProject(
  pass: MetricReadingPass,
  project: { readonly projectId: string; readonly metrics: readonly ClaimedMetric[] },
): Promise<void> {
  try {
    const answer = await askSteamAboutItems({
      fetch: pass.fetch,
      ids: project.metrics.map((metric) => metric.externalId),
      key: await loadSteamKey(pass.database, {
        projectId: project.projectId,
        appSecret: pass.appSecret,
      }),
    });

    for (const metric of project.metrics) {
      const item = answer.get(metric.externalId) ?? null;

      await (item === null
        ? recordFailure(pass.database, {
            metricIds: [metric.id],
            reason:
              'Steam no longer shows this item. It may have been made private, or taken down. Its history is kept.',
            at: pass.now,
          })
        : recordReading(pass.database, { metricId: metric.id, item, at: pass.now }));
    }
  } catch (error) {
    await recordFailure(pass.database, {
      metricIds: project.metrics.map((metric) => metric.id),
      reason: describeFailure(error),
      at: pass.now,
    });
    pass.onProjectError?.(project.projectId, error);
  }
}

/**
 * Measures each of a project's board measures and keeps the day's value.
 *
 * One at a time and each on its own: a board that was archived is written
 * down on the measures that covered it, and does not stop the rest.
 */
async function measureProject(
  pass: MetricReadingPass,
  project: { readonly projectId: string; readonly metrics: readonly ClaimedMetric[] },
): Promise<void> {
  for (const metric of project.metrics) {
    const source = metricSourceSchema.safeParse(metric.source);

    if (!source.success || !isBoardSource(source.data)) {
      continue;
    }

    try {
      const measured = await measureBoard(pass.database, {
        projectId: project.projectId,
        source: source.data,
        scope: metric.externalId,
        now: pass.now,
      });

      await (measured === null
        ? recordFailure(pass.database, {
            metricIds: [metric.id],
            reason: 'Its board was archived.',
            at: pass.now,
          })
        : recordReading(pass.database, {
            metricId: metric.id,
            item: {
              title: describeMetricSource(source.data),
              pictureUrl: null,
              figures: measured.figures,
            },
            at: pass.now,
          }));
    } catch (error) {
      await recordFailure(pass.database, {
        metricIds: [metric.id],
        reason: describeFailure(error),
        at: pass.now,
      });
      pass.onProjectError?.(project.projectId, error);
    }
  }
}

/**
 * What a tile says when its item could not be read.
 *
 * Only words written for a person: Steam's own refusal, or a domain error such
 * as a key this install can no longer read. Anything else could be a database
 * message, and that goes to the log rather than onto a screen.
 */
function describeFailure(error: unknown): string {
  if (error instanceof SteamUnavailableError || error instanceof DomainError) {
    return error.message;
  }

  return 'Something went wrong reading this item. It is tried again within the hour.';
}
