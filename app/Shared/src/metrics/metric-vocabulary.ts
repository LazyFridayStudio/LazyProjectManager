import { z } from 'zod';

/**
 * What a project can measure off its own board.
 *
 * Each is read from the cards rather than asked of anybody, so it needs no key
 * and is never out of date: the tab works it out whenever it is asked, and the
 * hourly pass keeps a day's last value for its line.
 */
export const BOARD_SOURCES = [
  'boardOpenClosed',
  'boardInProgress',
  'boardLongestInProgress',
  'boardClosedThisWeek',
  'boardBlocked',
  'boardOverdue',
] as const;

export type BoardSource = (typeof BOARD_SOURCES)[number];

export const boardSourceSchema = z.enum(BOARD_SOURCES);

/**
 * What a metric measures, and where its numbers come from.
 *
 * A Workshop item is asked of Steam; the overview adds up every Workshop item
 * the project tracks; the rest are read off the project's own board. Each has
 * its own figures, so a new one is a new entry here and in `FIGURES_BY_SOURCE`
 * rather than a new table.
 */
export const METRIC_SOURCES = ['steamWorkshop', 'steamOverview', ...BOARD_SOURCES] as const;

export type MetricSource = (typeof METRIC_SOURCES)[number];

export const metricSourceSchema = z.enum(METRIC_SOURCES);

const SOURCE_LABELS: Readonly<Record<MetricSource, string>> = {
  steamWorkshop: 'Steam Workshop',
  steamOverview: 'Workshop overview',
  boardOpenClosed: 'Open vs closed',
  boardInProgress: 'In progress',
  boardLongestInProgress: 'Longest in progress',
  boardClosedThisWeek: 'Closed this week',
  boardBlocked: 'Blocked',
  boardOverdue: 'Overdue',
};

export function describeMetricSource(source: MetricSource): string {
  return SOURCE_LABELS[source];
}

export function isBoardSource(source: MetricSource): source is BoardSource {
  return (BOARD_SOURCES as readonly string[]).includes(source);
}

/**
 * What a board measure says its scope is, as `external_id` keeps it: one
 * board's id, or this word for every board in the project.
 */
export const EVERY_BOARD = 'all';

/**
 * Whether a metric is the overview: every Workshop item the project tracks,
 * added up. Worked out from their readings whenever it is asked for, so it
 * has none of its own and Steam is never asked about it.
 */
export function isOverviewSource(source: MetricSource): source is 'steamOverview' {
  return source === 'steamOverview';
}

/** What the overview keeps as its `external_id`: every item, as there is one overview a project. */
export const EVERY_ITEM = 'all';

/**
 * Everything a metric can count, across every source.
 *
 * Named for what a person reads rather than for the field a platform sends:
 * Steam calls subscribers `subscriptions` and visitors `views`, and the screen
 * should not.
 */
export const METRIC_FIGURES = [
  'subscribers',
  'lifetimeSubscribers',
  'favourites',
  'lifetimeFavourites',
  'visitors',
  'likes',
  'dislikes',
  'comments',
  'awards',
  'openCards',
  'closedCards',
  'cardsInProgress',
  'daysInProgress',
  'closedThisWeek',
  'blockedCards',
  'overdueCards',
] as const;

export type MetricFigure = (typeof METRIC_FIGURES)[number];

export const metricFigureSchema = z.enum(METRIC_FIGURES);

/**
 * The numbers one reading found.
 *
 * Partial, because which figures a reading has depends on what the source was
 * asked: a Workshop item read without a Steam key has no likes, and that is not
 * zero likes.
 */
export const metricFiguresSchema = z
  .object(
    Object.fromEntries(
      METRIC_FIGURES.map((figure) => [figure, z.number().int().nonnegative().optional()]),
    ) as Record<MetricFigure, z.ZodOptional<z.ZodNumber>>,
  )
  // Anything a later version wrote that this one does not know is dropped on
  // the way in, rather than refusing the whole reading over one figure.
  .strip();

export type MetricFigures = Partial<Record<MetricFigure, number>>;

const FIGURE_LABELS: Readonly<Record<MetricFigure, string>> = {
  subscribers: 'Subscribers',
  lifetimeSubscribers: 'Lifetime',
  favourites: 'Favourites',
  lifetimeFavourites: 'Lifetime favourites',
  visitors: 'Visitors',
  likes: 'Likes',
  dislikes: 'Dislikes',
  comments: 'Comments',
  awards: 'Awards',
  openCards: 'Open',
  closedCards: 'Closed',
  cardsInProgress: 'In progress',
  daysInProgress: 'Days in progress',
  closedThisWeek: 'Closed this week',
  blockedCards: 'Blocked',
  overdueCards: 'Overdue',
};

export function describeMetricFigure(figure: MetricFigure): string {
  return FIGURE_LABELS[figure];
}

/**
 * What a Workshop item counts. Visitors beside subscribers, and the stars
 * together, so no two figures whose colours are near each other sit side by
 * side.
 */
const WORKSHOP_FIGURES: readonly MetricFigure[] = [
  'subscribers',
  'visitors',
  'lifetimeSubscribers',
  'favourites',
  'lifetimeFavourites',
  'likes',
  'dislikes',
  'comments',
  'awards',
];

/**
 * What each source counts, in the order they are drawn.
 *
 * The first is the headline: the number on the tile, and the one its line and
 * its change are drawn for.
 */
const FIGURES_BY_SOURCE: Readonly<Record<MetricSource, readonly MetricFigure[]>> = {
  steamWorkshop: WORKSHOP_FIGURES,
  // The same figures, added up across the items.
  steamOverview: WORKSHOP_FIGURES,
  boardOpenClosed: ['openCards', 'closedCards'],
  boardInProgress: ['cardsInProgress'],
  boardLongestInProgress: ['daysInProgress'],
  boardClosedThisWeek: ['closedThisWeek'],
  boardBlocked: ['blockedCards'],
  boardOverdue: ['overdueCards'],
};

export function figuresOf(source: MetricSource): readonly MetricFigure[] {
  return FIGURES_BY_SOURCE[source];
}

/** The figure a metric is summed up by: its tile's number and its line. */
export function headlineFigureOf(source: MetricSource): MetricFigure {
  const [headline] = FIGURES_BY_SOURCE[source];

  // Every source lists at least one figure; this is the compiler being told so.
  return headline ?? 'subscribers';
}

/**
 * The figures Steam only gives to a request carrying a Web API key.
 *
 * The keyless endpoint answers subscribers, favourites and visitors, and says
 * nothing about votes, comments or awards. A project without a key still
 * tracks everything else, and the screen says which figures a key would add.
 */
const FIGURES_NEEDING_A_STEAM_KEY: ReadonlySet<MetricFigure> = new Set([
  'likes',
  'dislikes',
  'comments',
  'awards',
]);

export function figureNeedsSteamKey(figure: MetricFigure): boolean {
  return FIGURES_NEEDING_A_STEAM_KEY.has(figure);
}

/**
 * A Steam Web API key, as steamcommunity.com/dev/apikey hands it out.
 *
 * Checked for shape here so a paste with a stray word in it is refused on the
 * field. Whether Steam accepts it is asked of Steam, when it is saved.
 */
export const steamKeySchema = z
  .string()
  .trim()
  .regex(
    /^[0-9A-Fa-f]{32}$/,
    'A Steam Web API key is 32 letters and digits. Copy it from steamcommunity.com/dev/apikey.',
  );

/**
 * A Workshop item's id: Steam's `publishedfileid`, a 64-bit number written in
 * decimal. Kept as text, since it does not fit a JavaScript number.
 */
const WORKSHOP_ID = /^\d{1,20}$/;

/** The hosts a Workshop link can be on. */
const STEAM_COMMUNITY_HOSTS: ReadonlySet<string> = new Set([
  'steamcommunity.com',
  'www.steamcommunity.com',
]);

/**
 * The Workshop item a pasted link or id is about, or null when it is neither.
 *
 * Takes the id on its own, or any address on steamcommunity.com carrying one in
 * `?id=`: the item's page, its change notes, its comments. Those are the links
 * somebody has to hand, and making them find the bare number first is a step
 * nobody needs.
 */
export function readWorkshopItemId(text: string): string | null {
  const trimmed = text.trim();

  if (WORKSHOP_ID.test(trimmed)) {
    return trimmed === '0' ? null : trimmed.replace(/^0+/, '');
  }

  const address = readAddress(trimmed);

  if (address === null || !STEAM_COMMUNITY_HOSTS.has(address.hostname.toLowerCase())) {
    return null;
  }

  const id = address.searchParams.get('id') ?? '';

  return WORKSHOP_ID.test(id) && id !== '0' ? id.replace(/^0+/, '') : null;
}

/** An address, with or without its scheme, or null for anything that is not one. */
function readAddress(text: string): URL | null {
  const withScheme = /^[a-z]+:\/\//i.test(text) ? text : `https://${text}`;

  try {
    const address = new URL(withScheme);

    return address.protocol === 'https:' || address.protocol === 'http:' ? address : null;
  } catch {
    return null;
  }
}

/**
 * A paste of several links or ids, one item each.
 *
 * Split on whitespace and commas, which is how a list copied out of anywhere
 * arrives: a column of links, a line of ids. Blank pieces are not items.
 */
export function splitPastedItems(text: string): string[] {
  return text.split(/[\s,]+/).filter((piece) => piece.length > 0);
}

/** Where a Workshop item is, for a person to open. */
export function workshopItemUrl(id: string): string {
  return `https://steamcommunity.com/sharedfiles/filedetails/?id=${id}`;
}

/**
 * How often a project's metrics are read, in minutes: every half hour, every
 * hour, twice a day, or once a day.
 *
 * A few choices rather than any number, because the history keeps one reading
 * a day whatever this is; it only decides how current the tab is between days,
 * and how often Steam is asked.
 */
export const METRIC_READ_INTERVALS = [30, 60, 720, 1440] as const;

export type MetricReadInterval = (typeof METRIC_READ_INTERVALS)[number];

/** What a project reads at until somebody chooses otherwise. */
export const DEFAULT_METRIC_READ_INTERVAL: MetricReadInterval = 60;

export function isMetricReadInterval(minutes: number): minutes is MetricReadInterval {
  return (METRIC_READ_INTERVALS as readonly number[]).includes(minutes);
}

export const metricReadIntervalSchema = z
  .number()
  .int()
  .refine(isMetricReadInterval, 'Read every 30 minutes, hour, 12 hours or day.');

const READ_INTERVAL_LABELS: Readonly<Record<MetricReadInterval, string>> = {
  30: 'Every 30 minutes',
  60: 'Every hour',
  720: 'Every 12 hours',
  1440: 'Every day',
};

export function describeMetricReadInterval(minutes: MetricReadInterval): string {
  return READ_INTERVAL_LABELS[minutes];
}
