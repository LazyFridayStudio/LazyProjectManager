import type { ColumnType, Generated, JSONColumnType } from 'kysely';

/**
 * Table types for what a project tracks on its Metrics tab.
 *
 * As in the other schema files, columns are camelCase here and the
 * `CamelCasePlugin` renders them snake_case in SQL.
 */

type CreatedAt = ColumnType<Date, Date | undefined, never>;

/** `2026-12-20`: `date` columns come back as text, never as a `Date`. */
type CalendarDate = string;

/** A range a card shows: the last 30 minutes up to all of it. */
export type MetricRangeColumn = '30m' | '1h' | '12h' | '1d' | '7d' | '30d' | '90d' | 'all';

export type MetricSourceColumn =
  | 'steamWorkshop'
  | 'steamOverview'
  | 'boardOpenClosed'
  | 'boardInProgress'
  | 'boardLongestInProgress'
  | 'boardClosedThisWeek'
  | 'boardBlocked'
  | 'boardOverdue';

/**
 * The numbers one reading found, keyed by figure.
 *
 * Every key is one camelCase word with no underscore, which matters: the
 * `CamelCasePlugin` renames keys inside `jsonb` on the way out, and a key it
 * would rename would come back as a figure nobody asked for.
 */
export type MetricFiguresColumn = Readonly<Record<string, number>>;

/** One thing tracked on a project's Metrics tab. */
export interface MetricTable {
  id: Generated<string>;
  accountId: string;
  projectId: string;
  source: MetricSourceColumn;
  /**
   * Its id where it lives: a Workshop item's `publishedfileid`, or for a board
   * measure the board it covers, or `all` for every board, as it is for the
   * Workshop overview, which covers every item.
   */
  externalId: string;
  /** What the source called it at the last reading. */
  title: string;
  pictureUrl: string | null;
  /** The last reading, whole. */
  figures: JSONColumnType<MetricFiguresColumn, string | undefined>;
  trackedBy: string | null;
  createdAt: CreatedAt;
  readAt: Date | null;
  /** The item's own clock: due once this has passed. */
  nextReadAt: ColumnType<Date, Date | undefined, Date>;
  failedAt: Date | null;
  failure: string | null;
  /**
   * The order its block reads in: across the grid where the tab was arranged,
   * and the order the ones not yet put anywhere are laid in after them.
   */
  place: ColumnType<number, number | undefined, number>;
  /** How many columns of the tab's grid its block covers, one to four. */
  width: ColumnType<number, number | undefined, number>;
  /** And how many rows, two to eight. */
  height: ColumnType<number, number | undefined, number>;
  /**
   * The column its block's left edge sits in, counted from nought, or null
   * until the tab is arranged. Set with `gridRow`, or neither is.
   */
  gridColumn: ColumnType<number | null, number | null | undefined, number | null>;
  /** The row its block's top sits in, counted from nought. */
  gridRow: ColumnType<number | null, number | null | undefined, number | null>;
  /** The range its card shows, or null for the one the tab shows. */
  tileRange: ColumnType<MetricRangeColumn | null, MetricRangeColumn | null | undefined>;
}

export type LayoutBlockKindColumn = 'divider' | 'verticalDivider' | 'heading' | 'note' | 'goal';

/**
 * A divider, a heading, a note or a goal on a project's Metrics tab: laid
 * among its metrics on the same grid, but measuring nothing itself.
 */
export interface MetricLayoutBlockTable {
  id: Generated<string>;
  accountId: string;
  projectId: string;
  kind: LayoutBlockKindColumn;
  /** A divider's label, a heading, a note's words, or what a goal is called. */
  text: ColumnType<string, string | undefined, string>;
  /** A goal's block, figure and target; null for every other kind, and set together. */
  metricId: string | null;
  figure: string | null;
  target: number | null;
  place: ColumnType<number, number | undefined, number>;
  width: ColumnType<number, number | undefined, number>;
  height: ColumnType<number, number | undefined, number>;
  gridColumn: ColumnType<number | null, number | null | undefined, number | null>;
  gridRow: ColumnType<number | null, number | null | undefined, number | null>;
  createdBy: string | null;
  createdAt: CreatedAt;
}

/** What an item read as on one day: the day's last reading. */
export interface MetricReadingTable {
  metricId: string;
  day: CalendarDate;
  figures: JSONColumnType<MetricFiguresColumn>;
  readAt: Date;
}

/**
 * Every reading of a metric as it was taken, for the ranges shorter than a
 * week. Kept for three days: whoever writes one drops the older ones.
 */
export interface MetricSampleTable {
  metricId: string;
  readAt: Date;
  figures: JSONColumnType<MetricFiguresColumn>;
}

/** How often a project's metrics are read. No row reads every hour. */
export interface ProjectMetricScheduleTable {
  projectId: string;
  accountId: string;
  /** 30, 60, 720 or 1440. */
  readEveryMinutes: number;
  setBy: string | null;
  setAt: ColumnType<Date, Date | undefined, Date>;
}

/** The range a project's cards show, unless one is given its own. No row shows 30 days. */
export interface ProjectMetricRangeTable {
  projectId: string;
  accountId: string;
  tileRange: MetricRangeColumn;
  setBy: string | null;
  setAt: ColumnType<Date, Date | undefined, Date>;
}

/** A project's Steam Web API key. At most one, and never read back to a screen. */
export interface ProjectSteamKeyTable {
  projectId: string;
  accountId: string;
  /** Encrypted with `APP_SECRET`. */
  keyEnc: string;
  setBy: string | null;
  setAt: ColumnType<Date, Date | undefined, Date>;
}
