import type { Database } from '@lpm/database';
import {
  addUpFigures,
  addUpReadings,
  addUpSamples,
  DEFAULT_METRIC_RANGE,
  DEFAULT_METRIC_READ_INTERVAL,
  describeMetricSource,
  EVERY_BOARD,
  headlineFigureOf,
  isBoardSource,
  isOverviewSource,
  METRIC_RANGE_SPANS,
  metricFigureSchema,
  metricsQuery,
  rangeShown,
  readingDayOf,
  SAMPLES_KEPT_FOR_MINUTES,
  shiftDay,
  tileLineOf,
  workshopItemUrl,
  type BoardSource,
  type LayoutBlock,
  type MetricFigures,
  type MetricRangeId,
  type MetricRangeSpan,
  type MetricReading,
  type MetricSample,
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

/**
 * Everything a project tracks, as its Metrics tab draws it.
 *
 * Each item with its last reading, and its headline over the range its tile
 * shows — the tab's, or its own — as a line, with how far it moved. A few
 * statements whatever the number of items: the items, then the readings back
 * as far as the longest range shown, then the last few days' samples of those
 * shown over minutes.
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
    const readEveryMinutes = await loadReadInterval(context.database, project.id);
    const range = await loadTabRange(context.database, project.id);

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
      readEveryMinutes,
      range,
      boards,
      metrics: await loadSummaries(context.database, {
        projectId: project.id,
        today: readingDayOf(now),
        now,
        tabRange: range,
        readEveryMinutes,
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

/** The range the project's cards show unless given their own; 30 days for one that never chose. */
async function loadTabRange(database: Database, projectId: string): Promise<MetricRangeId> {
  const row = await database
    .selectFrom('projectMetricRange')
    .select('tileRange')
    .where('projectId', '=', projectId)
    .executeTakeFirst();

  return row?.tileRange ?? DEFAULT_METRIC_RANGE;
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
  readonly tabRange: MetricRangeId;
  readonly readEveryMinutes: number;
  readonly boardNames: ReadonlyMap<string, string>;
  readonly showCards: boolean;
}

/** What one block was read as: a reading a day, and every reading of the last few days. */
interface History {
  readonly readings: readonly MetricReading[];
  readonly samples: readonly MetricSample[];
}

const NO_HISTORY: History = { readings: [], samples: [] };

/** The project's blocks that are measures, in the order the tab is laid out in. */
async function loadMetricRows(database: Database, projectId: string): Promise<MetricRow[]> {
  return (
    database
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
        'tileRange',
      ])
      .where('projectId', '=', projectId)
      // As the project laid the tab out. Two blocks can share a place when they
      // were added at once; then by when they were tracked, and by name among
      // a paste, so the tab never reshuffles between two refreshes.
      .orderBy('place')
      .orderBy('createdAt')
      .orderBy('title')
      .orderBy('id')
      .execute()
  );
}

async function loadSummaries(
  database: Database,
  request: SummaryRequest,
): Promise<MetricSummary[]> {
  const metrics = await loadMetricRows(database, request.projectId);

  if (metrics.length === 0) {
    return [];
  }

  const spanOf = (metric: MetricRow): MetricRangeSpan =>
    METRIC_RANGE_SPANS[rangeShown(metric.tileRange ?? request.tabRange, request.readEveryMinutes)];
  const items = metrics.filter((metric) => metric.source === 'steamWorkshop');
  const overview = metrics.find((metric) => isOverviewSource(metric.source));
  // Whose history each block is drawn from: its own, and the overview's is every item's.
  const drawnFrom = metrics.flatMap((metric) =>
    (isOverviewSource(metric.source) ? items : [metric]).map((each) => ({
      id: each.id,
      span: spanOf(metric),
    })),
  );
  const histories = await loadHistories(database, { drawnFrom, request });
  const historyOf = (id: string): History => histories.get(id) ?? NO_HISTORY;
  const summaries: MetricSummary[] = [];

  for (const metric of metrics) {
    const { source } = metric;
    const shown = { span: spanOf(metric), today: request.today };

    if (isBoardSource(source)) {
      summaries.push(
        await boardSummary(database, {
          metric,
          source,
          history: historyOf(metric.id),
          shown,
          request,
        }),
      );
    } else if (isOverviewSource(source) && metric === overview) {
      summaries.push(overviewSummary({ metric, items, historyOf, shown }));
    } else {
      summaries.push(toSummary(metric, historyOf(metric.id), shown));
    }
  }

  return summaries;
}

/** The range a tile is drawn over, and the day it ends on. */
interface Shown {
  readonly span: MetricRangeSpan;
  readonly today: string;
}

/**
 * Every block's history, as far back as the range it is drawn over needs: the
 * readings back to the longest range of days any block shows, and the last few
 * days' samples of the blocks shown over minutes. Neither is asked for when no
 * block needs it.
 */
async function loadHistories(
  database: Database,
  load: {
    readonly drawnFrom: readonly { readonly id: string; readonly span: MetricRangeSpan }[];
    readonly request: SummaryRequest;
  },
): Promise<Map<string, History>> {
  const { drawnFrom, request } = load;
  const overDays = drawnFrom.filter((each) => each.span.kind === 'days');
  const overMinutes = drawnFrom.filter((each) => each.span.kind === 'minutes');
  const daysBack = overDays.map(({ span }) => (span.kind === 'days' ? span.days : 0));
  const readings =
    overDays.length === 0
      ? new Map<string, MetricReading[]>()
      : await loadRecentReadings(database, {
          metricIds: [...new Set(overDays.map((each) => each.id))],
          // All of it, when any block shows all of it.
          since: daysBack.includes(null)
            ? null
            : shiftDay(request.today, -Math.max(...daysBack.map((days) => days ?? 0))),
        });
  const samples =
    overMinutes.length === 0
      ? new Map<string, MetricSample[]>()
      : await loadRecentSamples(database, {
          metricIds: [...new Set(overMinutes.map((each) => each.id))],
          now: request.now,
        });
  const histories = new Map<string, History>();

  for (const id of new Set(drawnFrom.map((each) => each.id))) {
    histories.set(id, { readings: readings.get(id) ?? [], samples: samples.get(id) ?? [] });
  }

  return histories;
}

/**
 * The overview as its tile draws it: every Workshop item's figures added up,
 * and their history added up, a day or a reading at a time.
 *
 * Read as fresh as the freshest item. Never failed: an item Steam could not
 * read keeps its last figures in the total, and says so on its own tile.
 */
function overviewSummary(overview: {
  readonly metric: MetricRow;
  readonly items: readonly MetricRow[];
  readonly historyOf: (id: string) => History;
  readonly shown: Shown;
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
    {
      readings: addUpReadings(items.map((item) => overview.historyOf(item.id).readings)),
      samples: addUpSamples(items.map((item) => overview.historyOf(item.id).samples)),
    },
    overview.shown,
  );

  return {
    ...summary,
    url: null,
    scope: items.length === 1 ? '1 item' : `${String(items.length)} items`,
  };
}

/**
 * A board measure as its tile draws it: measured now rather than as of the
 * hour, with the last point on its line taken from the same measuring.
 *
 * The board is this app's own, so there is no reason for its numbers to be
 * an hour old — a card closed a minute ago is a minute off the count.
 */
async function boardSummary(
  database: Database,
  board: {
    readonly metric: MetricRow;
    readonly source: BoardSource;
    readonly history: History;
    readonly shown: Shown;
    readonly request: SummaryRequest;
  },
): Promise<MetricSummary> {
  const { metric, source, history, request } = board;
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
    live === null
      ? history
      : {
          readings: withToday(history.readings, live.figures, request.today),
          samples: [...history.samples, { at: request.now.toISOString(), figures: live.figures }],
        },
    board.shown,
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
  readonly tileRange: MetricRangeId | null;
}

/** One tracked item as its tile draws it: its row, and its headline over the range shown. */
function toSummary(metric: MetricRow, history: History, shown: Shown): MetricSummary {
  const tile = tileLineOf({
    span: shown.span,
    readings: history.readings,
    samples: history.samples,
    figure: headlineFigureOf(metric.source),
    today: shown.today,
  });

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
    range: metric.tileRange,
    line: [...tile.line],
    change: tile.change,
    width: metric.width,
    height: metric.height,
    column: metric.gridColumn,
    row: metric.gridRow,
  };
}

/** Every item's readings from `since` on, or all of them for null, oldest first, by item. */
async function loadRecentReadings(
  database: Database,
  request: { readonly metricIds: readonly string[]; readonly since: string | null },
): Promise<Map<string, MetricReading[]>> {
  const { since } = request;
  const rows = await database
    .selectFrom('metricReading')
    .select(['metricId', 'day', 'figures'])
    .where('metricId', 'in', [...request.metricIds])
    .$if(since !== null, (query) => query.where('day', '>=', since ?? ''))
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

/**
 * Every item's samples of the last few days, oldest first, by item: what the
 * ranges of minutes are drawn from. Asked for by age as well as kept by it, as
 * the opened block asks, so a stopped worker does not leave an old line
 * looking current.
 */
async function loadRecentSamples(
  database: Database,
  request: { readonly metricIds: readonly string[]; readonly now: Date },
): Promise<Map<string, MetricSample[]>> {
  const rows = await database
    .selectFrom('metricSample')
    .select(['metricId', 'readAt', 'figures'])
    .where('metricId', 'in', [...request.metricIds])
    .where('readAt', '>=', new Date(request.now.getTime() - SAMPLES_KEPT_FOR_MINUTES * 60_000))
    .orderBy('readAt')
    .execute();

  const byMetric = new Map<string, MetricSample[]>();

  for (const row of rows) {
    const samples = byMetric.get(row.metricId) ?? [];

    samples.push({ at: row.readAt.toISOString(), figures: readFigures(row.figures) });
    byMetric.set(row.metricId, samples);
  }

  return byMetric;
}
