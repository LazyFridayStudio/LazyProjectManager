import type { Database } from '@lpm/database';
import {
  addUpFigures,
  addUpReadings,
  changeOver,
  DEFAULT_METRIC_READ_INTERVAL,
  describeMetricSource,
  EVERY_BOARD,
  headlineFigureOf,
  isBoardSource,
  isOverviewSource,
  metricFigureSchema,
  metricsQuery,
  readingDayOf,
  seriesOf,
  shiftDay,
  workshopItemUrl,
  type BoardSource,
  type LayoutBlock,
  type MetricFigures,
  type MetricReading,
  type MetricSource,
  type MetricSummary,
  type MetricsView,
} from '@lpm/shared';

import { defineQueryHandler } from '../../../cqrs/query-registry.js';
import { requireActor } from '../../../cqrs/request-context.js';
import { ProjectNotFoundError } from '../../../domain/index.js';
import {
  assertProjectPermission,
  canReachProject,
  loadMembershipRole,
  loadProjectLevel,
  mayDo,
} from '../../projects/project-access.js';
import { measureBoard } from '../board/measure-board.js';
import { readFigures } from '../stored-figures.js';

/** The longest window a tile says anything about: its line, and its "30 days". */
const TILE_WINDOW_DAYS = 30;

/**
 * Everything a project tracks, as its Metrics tab draws it.
 *
 * Each item with its last reading, its headline's last month as a line, and how
 * far that moved in a week and a month. Two statements whatever the number of
 * items: the items, then their last month of readings together.
 *
 * Never the Steam key. Whether there is one, and since when, is all anybody is
 * told; nothing could hand it back if it wanted to, because it is not selected.
 */
export const listMetricsHandler = defineQueryHandler({
  definition: metricsQuery,

  async execute(params: { slug: string }, context): Promise<MetricsView> {
    const actor = requireActor(context, metricsQuery.name);
    const role = await loadMembershipRole(context.database, actor);

    assertProjectPermission({ actor, role, action: 'metric.view' });

    const project = await context.database
      .selectFrom('project')
      .select(['id', 'name', 'slug', 'archivedAt'])
      .where('slug', '=', params.slug)
      .where('accountId', '=', actor.accountId)
      .where(canReachProject({ actor, role }))
      .executeTakeFirst();

    if (project === undefined) {
      // Also what another account's project looks like, and one this actor was
      // never added to. Nobody learns a project exists by guessing at its slug.
      throw new ProjectNotFoundError();
    }

    const projectLevel = await loadProjectLevel(context.database, { actor, role }, project.id);

    // The other half: a rule allowing `metric.view` says they read metrics, and
    // this says whether they read this project's.
    assertProjectPermission({ actor, role, action: 'metric.view', projectLevel });

    const now = new Date();
    const boards = await loadBoards(context.database, project.id);

    return {
      project: {
        id: project.id,
        name: project.name,
        slug: project.slug,
        archived: project.archivedAt !== null,
      },
      canManage:
        project.archivedAt === null &&
        mayDo({ actor, role, action: 'metric.manage', projectLevel }),
      steamKey: await loadSteamKeyStamp(context.database, project.id),
      readEveryMinutes: await loadReadInterval(context.database, project.id),
      boards,
      metrics: await loadSummaries(context.database, {
        projectId: project.id,
        today: readingDayOf(now),
        now,
        boardNames: new Map(boards.map((board) => [board.id, board.name])),
        // A measure names its cards only to somebody who could open them.
        showCards: mayDo({ actor, role, action: 'card.view', projectLevel }),
      }),
      layoutBlocks: await loadLayoutBlocks(context.database, project.id),
    };
  },
});

async function loadSteamKeyStamp(
  database: Database,
  projectId: string,
): Promise<MetricsView['steamKey']> {
  const row = await database
    .selectFrom('projectSteamKey')
    .leftJoin('appUser', 'appUser.id', 'projectSteamKey.setBy')
    .select(['projectSteamKey.setAt', 'appUser.displayName'])
    .where('projectSteamKey.projectId', '=', projectId)
    .executeTakeFirst();

  return row === undefined
    ? null
    : { setAt: row.setAt.toISOString(), setBy: row.displayName ?? null };
}

/** How often the project's metrics are read; every hour for one that never chose. */
async function loadReadInterval(database: Database, projectId: string): Promise<number> {
  const row = await database
    .selectFrom('projectMetricSchedule')
    .select('readEveryMinutes')
    .where('projectId', '=', projectId)
    .executeTakeFirst();

  return row?.readEveryMinutes ?? DEFAULT_METRIC_READ_INTERVAL;
}

/** The project's boards in use, in the order its picker shows them. */
async function loadBoards(database: Database, projectId: string): Promise<MetricsView['boards']> {
  return database
    .selectFrom('board')
    .select(['id', 'name'])
    .where('projectId', '=', projectId)
    .where('archivedAt', 'is', null)
    .orderBy('position')
    .orderBy('id')
    .execute();
}

/**
 * The project's dividers, headings, notes and goals, in the order the tab has
 * them. A goal's figure is read off its measure's summary by whoever draws it,
 * so nothing here is worked out twice.
 */
async function loadLayoutBlocks(database: Database, projectId: string): Promise<LayoutBlock[]> {
  const rows = await database
    .selectFrom('metricLayoutBlock')
    .select([
      'id',
      'kind',
      'text',
      'metricId',
      'figure',
      'target',
      'width',
      'height',
      'gridColumn',
      'gridRow',
    ])
    .where('projectId', '=', projectId)
    .orderBy('place')
    .orderBy('createdAt')
    .orderBy('id')
    .execute();

  return rows.map((row) => {
    // The database holds the three together, so one set is all of them set; a
    // figure the vocabulary no longer has is a goal that aims at nothing.
    const figure = metricFigureSchema.safeParse(row.figure);

    return {
      id: row.id,
      kind: row.kind,
      text: row.text,
      goal:
        row.metricId !== null && row.target !== null && figure.success
          ? { metricId: row.metricId, figure: figure.data, target: row.target }
          : null,
      width: row.width,
      height: row.height,
      column: row.gridColumn,
      row: row.gridRow,
    };
  });
}

interface SummaryRequest {
  readonly projectId: string;
  readonly today: string;
  readonly now: Date;
  readonly boardNames: ReadonlyMap<string, string>;
  readonly showCards: boolean;
}

async function loadSummaries(
  database: Database,
  request: SummaryRequest,
): Promise<MetricSummary[]> {
  const metrics = await database
    .selectFrom('metric')
    .select([
      'id',
      'source',
      'externalId',
      'title',
      'pictureUrl',
      'figures',
      'createdAt',
      'readAt',
      'failedAt',
      'failure',
      'width',
      'height',
      'gridColumn',
      'gridRow',
    ])
    .where('projectId', '=', request.projectId)
    // As the project laid the tab out. Two blocks can share a place when they
    // were added at once; then by when they were tracked, and by name among
    // a paste, so the tab never reshuffles between two refreshes.
    .orderBy('place')
    .orderBy('createdAt')
    .orderBy('title')
    .orderBy('id')
    .execute();

  if (metrics.length === 0) {
    return [];
  }

  const readings = await loadRecentReadings(database, {
    metricIds: metrics.map((metric) => metric.id),
    since: shiftDay(request.today, -TILE_WINDOW_DAYS),
  });

  const summaries: MetricSummary[] = [];
  const items = metrics.filter((metric) => metric.source === 'steamWorkshop');

  for (const metric of metrics) {
    const history = readings.get(metric.id) ?? [];
    const { source } = metric;

    if (isBoardSource(source)) {
      summaries.push(await boardSummary(database, { metric, source, history, request }));
    } else if (isOverviewSource(source)) {
      summaries.push(overviewSummary({ metric, items, readings, today: request.today }));
    } else {
      summaries.push(toSummary(metric, history, request.today));
    }
  }

  return summaries;
}

/**
 * The overview as its tile draws it: every Workshop item's figures added up,
 * and their month added up a day at a time.
 *
 * Read as fresh as the freshest item. Never failed: an item Steam could not
 * read keeps its last figures in the total, and says so on its own tile.
 */
function overviewSummary(overview: {
  readonly metric: MetricRow;
  readonly items: readonly MetricRow[];
  readonly readings: ReadonlyMap<string, readonly MetricReading[]>;
  readonly today: string;
}): MetricSummary {
  const { metric, items } = overview;
  const readAt = items.reduce<Date | null>(
    (latest, item) =>
      item.readAt !== null && (latest === null || item.readAt > latest) ? item.readAt : latest,
    null,
  );
  const summary = toSummary(
    {
      ...metric,
      figures: addUpFigures(items.map((item) => readFigures(item.figures))),
      readAt,
      failedAt: null,
      failure: null,
    },
    addUpReadings(items.map((item) => overview.readings.get(item.id) ?? [])),
    overview.today,
  );

  return {
    ...summary,
    url: null,
    scope: items.length === 1 ? '1 item' : `${String(items.length)} items`,
  };
}

/**
 * A board measure as its tile draws it: measured now rather than as of the
 * hour, with today's point on its line taken from the same measuring.
 *
 * The board is this app's own, so there is no reason for its numbers to be
 * an hour old — a card closed a minute ago is a minute off the count.
 */
async function boardSummary(
  database: Database,
  board: {
    readonly metric: MetricRow;
    readonly source: BoardSource;
    readonly history: readonly MetricReading[];
    readonly request: SummaryRequest;
  },
): Promise<MetricSummary> {
  const { metric, source, request } = board;
  const live = await measureBoard(database, {
    projectId: request.projectId,
    source,
    scope: metric.externalId,
    now: request.now,
  });
  const summary = toSummary(
    {
      ...metric,
      title: describeMetricSource(source),
      ...(live === null
        ? {}
        : { figures: live.figures, readAt: request.now, failedAt: null, failure: null }),
    },
    live === null ? board.history : withToday(board.history, live.figures, request.today),
    request.today,
  );

  return {
    ...summary,
    url: null,
    boardId: metric.externalId === EVERY_BOARD ? null : metric.externalId,
    scope:
      metric.externalId === EVERY_BOARD
        ? 'All boards'
        : (request.boardNames.get(metric.externalId) ?? 'Archived board'),
    cards: live !== null && request.showCards ? [...live.cards] : [],
    lastFailure:
      live === null
        ? { at: request.now.toISOString(), reason: 'Its board was archived.' }
        : summary.lastFailure,
  };
}

/** The readings with today's replaced by what was just measured. */
function withToday(
  history: readonly MetricReading[],
  figures: MetricFigures,
  today: string,
): MetricReading[] {
  return [...history.filter((reading) => reading.day !== today), { day: today, figures }];
}

/** The columns of a tracked item that its tile is drawn from. */
interface MetricRow {
  readonly id: string;
  readonly source: MetricSource;
  readonly externalId: string;
  readonly title: string;
  readonly pictureUrl: string | null;
  readonly figures: unknown;
  readonly createdAt: Date;
  readonly readAt: Date | null;
  readonly failedAt: Date | null;
  readonly failure: string | null;
  readonly width: number;
  readonly height: number;
  readonly gridColumn: number | null;
  readonly gridRow: number | null;
}

/** One tracked item as its tile draws it: its row, and the month of readings behind it. */
function toSummary(
  metric: MetricRow,
  history: readonly MetricReading[],
  today: string,
): MetricSummary {
  const headline = headlineFigureOf(metric.source);

  return {
    id: metric.id,
    source: metric.source,
    externalId: metric.externalId,
    title: metric.title,
    pictureUrl: metric.pictureUrl,
    url: workshopItemUrl(metric.externalId),
    boardId: null,
    scope: null,
    cards: [],
    trackedAt: metric.createdAt.toISOString(),
    readAt: metric.readAt?.toISOString() ?? null,
    // Recorded and cleared together, so either being set says there is one.
    lastFailure:
      metric.failedAt === null || metric.failure === null
        ? null
        : { at: metric.failedAt.toISOString(), reason: metric.failure },
    figures: readFigures(metric.figures),
    trend: [...seriesOf(history, headline)],
    weekChange: changeOver({ readings: history, figure: headline, days: 7, today }),
    monthChange: changeOver({
      readings: history,
      figure: headline,
      days: TILE_WINDOW_DAYS,
      today,
    }),
    width: metric.width,
    height: metric.height,
    column: metric.gridColumn,
    row: metric.gridRow,
  };
}

/** Every item's readings from `since` on, oldest first, by item. */
async function loadRecentReadings(
  database: Database,
  request: { readonly metricIds: readonly string[]; readonly since: string },
): Promise<Map<string, MetricReading[]>> {
  const rows = await database
    .selectFrom('metricReading')
    .select(['metricId', 'day', 'figures'])
    .where('metricId', 'in', [...request.metricIds])
    .where('day', '>=', request.since)
    .orderBy('day')
    .execute();

  const byMetric = new Map<string, MetricReading[]>();

  for (const row of rows) {
    const readings = byMetric.get(row.metricId) ?? [];

    readings.push({ day: row.day, figures: readFigures(row.figures) });
    byMetric.set(row.metricId, readings);
  }

  return byMetric;
}
