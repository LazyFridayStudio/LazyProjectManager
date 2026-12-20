import {
  describeMetricSource,
  isBoardSource,
  isOverviewSource,
  readingDayOf,
  type MetricRangeId,
  type MetricSummary,
} from '@lpm/shared';
import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import { describeFailure } from '../../api/failure-messages.js';
import { joinClassNames } from '../../lib/join-class-names.js';
import { describeCardDays, formatFigure } from '../../logic/metrics/format-figures.js';
import {
  cardRangeOf,
  offeredRange,
  rangesFor,
  type MetricRange,
} from '../../logic/metrics/metric-ranges.js';
import {
  useMetricHistory,
  useReadMetricNow,
  useRemoveMetric,
  useSetCardRange,
} from '../../logic/metrics/use-metrics.js';
import { formatInstantDate, formatTimeAgo } from '../../logic/projects/format-project-values.js';
import {
  Button,
  ButtonIcon,
  CloseIcon,
  Loading,
  PinIcon,
  RefreshIcon,
  TrashIcon,
  useDisplay,
  useModalDialog,
} from '../ui/index.js';
import styles from './MetricDialog.module.css';
import { MetricFigures } from './MetricFigures.js';
import { Segmented } from './Segmented.js';

export interface MetricDialogProps {
  readonly slug: string;
  readonly metric: MetricSummary;
  readonly canManage: boolean;
  readonly hasSteamKey: boolean;
  /** How often the project reads Steam: a range shorter than that is not offered. */
  readonly readEveryMinutes: number;
  /** What the tab's cards show, which this one does too unless it keeps its own. */
  readonly tabRange: MetricRangeId;
  /** The project's Workshop items, which the overview lists as what it adds up. */
  readonly items: readonly MetricSummary[];
  /** Opens another block in this one's place: an item the overview lists. */
  readonly onOpenMetric: (metricId: string) => void;
  readonly onClose: () => void;
}

/**
 * A block, opened: the figure picked, big, with its chart, every other figure
 * under it as a tile that picks it instead, and — for a measure of the board —
 * the cards behind the number, each a link to itself.
 *
 * How far back it looks is chosen once, in the heading, for everything on the
 * panel, and starts at what its card shows. Its whole history is asked for
 * here and nowhere else — the tab only ever needs one figure over one range
 * per tile.
 */
export function MetricDialog({
  slug,
  metric,
  canManage,
  hasSteamKey,
  readEveryMinutes,
  tabRange,
  items,
  onOpenMetric,
  onClose,
}: MetricDialogProps): React.JSX.Element {
  const dialog = useModalDialog(onClose);
  const onCard = cardRangeOf(metric.range, { range: tabRange, readEveryMinutes });
  const [rangeId, setRangeId] = useState<MetricRangeId>(onCard.id);
  const range = offeredRange(rangeId, readEveryMinutes);

  useFailureNotice(metric);

  return (
    <dialog
      {...dialog.dialogProps}
      className={styles.dialog}
      aria-label={metric.title}
      // Its buttons are along the top, so its messages keep to the bottom corner.
      data-actions="top"
    >
      <div className={styles.body}>
        <Heading slug={slug} metric={metric} canManage={canManage} onClose={dialog.close}>
          <span className={styles.rangeRow}>
            <Segmented
              label="How far back"
              options={rangesFor(readEveryMinutes)}
              value={range.id}
              onChange={setRangeId}
            />
            {canManage && <KeepOnCard metric={metric} picked={range} onCard={onCard} />}
          </span>
        </Heading>

        <History metric={metric} range={range} hasSteamKey={hasSteamKey} />
        <Cards slug={slug} metric={metric} />
        {isOverviewSource(metric.source) && <Items items={items} onOpen={onOpenMetric} />}
        <Footer metric={metric} />
      </div>
    </dialog>
  );
}

/**
 * Says why the block's last reading failed in the corner of the screen, where
 * every warning goes, rather than across the panel: once as it is opened, and
 * again only if it fails anew while it is open.
 */
function useFailureNotice(metric: MetricSummary): void {
  const { showWarning } = useDisplay();
  const failedAt = metric.lastFailure?.at ?? null;
  const reason = metric.lastFailure?.reason ?? null;

  useEffect(() => {
    if (failedAt !== null && reason !== null) {
      showWarning(reason);
    }
  }, [failedAt, reason, showWarning]);
}

/**
 * The picture, the name, where it comes from — which is the link there — with
 * how far back to look under it, and the three things done to the panel
 * itself: reading it again now, taking the block off the tab, and closing.
 *
 * Side by side in the corner, as an opened asset has them, with the red one
 * just before the close button, so the close button is always in the same
 * place.
 */
function Heading({
  slug,
  metric,
  canManage,
  onClose,
  children,
}: {
  slug: string;
  metric: MetricSummary;
  canManage: boolean;
  onClose: () => void;
  /** Under the name and the link: the range switch. */
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className={styles.heading}>
      {metric.pictureUrl !== null && (
        // In a box the picture fills, so its own shape never sets the heading's height.
        <span className={styles.pictureBox}>
          <img
            className={styles.picture}
            src={metric.pictureUrl}
            alt=""
            referrerPolicy="no-referrer"
          />
        </span>
      )}

      <div className={styles.names}>
        <h2 className={styles.title}>{metric.title}</h2>
        <Source slug={slug} metric={metric} />
        {children}
      </div>

      <div className={styles.headActions}>
        {canManage && <ReadNow metric={metric} />}
        {canManage && <StopTracking metric={metric} onRemoved={onClose} />}
        <Button aria-label="Close" title="Close" onClick={onClose}>
          <ButtonIcon>
            <CloseIcon size={14} />
          </ButtonIcon>
        </Button>
      </div>
    </div>
  );
}

/**
 * Where the numbers come from, as the link there: the item on Steam, or the
 * board a measure is of. One line rather than a name and a separate "open"
 * link saying the same thing twice.
 */
function Source({ slug, metric }: { slug: string; metric: MetricSummary }): React.JSX.Element {
  // The overview lives nowhere but here: what it adds up is listed under it.
  if (isOverviewSource(metric.source)) {
    return <span className={styles.sourceNote}>Steam Workshop · {metric.scope}</span>;
  }

  if (metric.url !== null) {
    return (
      <a className={styles.source} href={metric.url} target="_blank" rel="noreferrer noopener">
        {describeMetricSource(metric.source)} ↗
      </a>
    );
  }

  return (
    <Link
      className={styles.source}
      to="/p/$slug/tasks"
      params={{ slug }}
      search={metric.boardId === null ? {} : { board: metric.boardId }}
    >
      {metric.scope ?? 'Board'}
    </Link>
  );
}

/**
 * Keeps the range picked here on the card itself, so the tab draws it over
 * that whatever the tab's own range is; pressed again, the card follows the
 * tab's once more.
 *
 * Lit while the card keeps the range the panel is showing. Picking another
 * range puts it out, and pressing it then keeps that one instead.
 */
function KeepOnCard({
  metric,
  picked,
  onCard,
}: {
  metric: MetricSummary;
  picked: MetricRange;
  onCard: MetricRange;
}): React.JSX.Element {
  const keep = useSetCardRange();
  const { showWarning } = useDisplay();
  const isKept = metric.range !== null && picked.id === onCard.id;

  return (
    <button
      type="button"
      className={joinClassNames(styles.keep, isKept && styles.kept)}
      aria-label="Keep this range on the card"
      aria-pressed={isKept}
      title={
        isKept
          ? `The card keeps ${picked.label}. Press to show the tab's range again`
          : `Keep ${picked.label} on the card`
      }
      disabled={keep.isPending}
      onClick={() => {
        keep.mutate(
          { metricId: metric.id, range: isKept ? null : picked.id },
          {
            onError: (error) => {
              showWarning(describeFailure(error));
            },
          },
        );
      }}
    >
      <PinIcon size={13} />
    </button>
  );
}

/**
 * Reading it again now, for whoever may, rather than waiting for the project's
 * clock: Steam asked there and then, or the board counted again. Steam not
 * answering is said in the corner, as every warning is.
 */
function ReadNow({ metric }: { metric: MetricSummary }): React.JSX.Element {
  const read = useReadMetricNow();
  const display = useDisplay();

  return (
    <Button
      aria-label="Refresh"
      title="Fetch the latest"
      busy={read.isPending}
      onClick={() => {
        read.mutate(
          { metricId: metric.id },
          {
            onError: (error) => {
              display.showWarning(describeFailure(error));
            },
          },
        );
      }}
    >
      <ButtonIcon>
        <RefreshIcon size={14} />
      </ButtonIcon>
    </Button>
  );
}

/**
 * Taking it off the tab, for whoever may.
 *
 * Red, because it takes something away, and a bin because that is where it
 * goes. Asked first, and the question says the readings go with it and wait in
 * the bin: the history is the one part nobody can get back.
 */
function StopTracking({
  metric,
  onRemoved,
}: {
  metric: MetricSummary;
  onRemoved: () => void;
}): React.JSX.Element {
  const remove = useRemoveMetric();
  const display = useDisplay();
  const name = metric.scope === null ? metric.title : `${metric.title} (${metric.scope})`;

  return (
    <Button
      tone="stop"
      aria-label="Stop tracking"
      title="Stop tracking"
      busy={remove.isPending}
      onClick={() => {
        void (async () => {
          const said = await display.askToConfirm({
            question: `Stop tracking ${name}?`,
            consequence: 'It goes to the bin with its history, for a week.',
            confirmLabel: 'Stop tracking',
          });

          if (!said) return;

          remove.mutate(
            { metricId: metric.id },
            {
              onSuccess: onRemoved,
              onError: (error) => {
                display.showError(describeFailure(error));
              },
            },
          );
        })();
      }}
    >
      <ButtonIcon>
        <TrashIcon size={14} />
      </ButtonIcon>
    </Button>
  );
}

/** When it started and how fresh it is, quietly, at the foot rather than in the heading. */
function Footer({ metric }: { metric: MetricSummary }): React.JSX.Element {
  return (
    <p className={styles.footer}>
      <span>Tracked since {formatInstantDate(metric.trackedAt)}</span>
      {isBoardSource(metric.source) ? (
        <span>Counted live</span>
      ) : (
        metric.readAt !== null && <span>Read {formatTimeAgo(metric.readAt)}</span>
      )}
    </p>
  );
}

/** The figures and the chart, which wait for the whole history together. */
function History({
  metric,
  range,
  hasSteamKey,
}: {
  metric: MetricSummary;
  range: MetricRange;
  hasSteamKey: boolean;
}): React.JSX.Element {
  const history = useMetricHistory(metric.id);

  if (history.isPending) {
    return <Loading what="Reading its history" />;
  }

  if (history.isError) {
    return (
      <p className={styles.problem} role="alert">
        {describeFailure(history.error)}
      </p>
    );
  }

  return (
    <MetricFigures
      metric={metric}
      history={{
        readings: history.data.readings,
        samples: history.data.samples,
        today: readingDayOf(new Date()),
      }}
      range={range}
      hasSteamKey={hasSteamKey}
    />
  );
}

/**
 * The cards behind a board measure's number, the one it is about first, each
 * a link that opens it on the board.
 *
 * Nothing for a measure that is only a count, nor for a reader who may not
 * open cards: the server sends none.
 */
function Cards({
  slug,
  metric,
}: {
  slug: string;
  metric: MetricSummary;
}): React.JSX.Element | null {
  if (metric.cards.length === 0) {
    return null;
  }

  return (
    <ul className={styles.cards} aria-label="Cards">
      {metric.cards.map((card) => {
        const days = describeCardDays(metric.source, card.days);

        return (
          <li key={card.id}>
            <Link
              className={styles.cardLink}
              to="/p/$slug/tasks"
              params={{ slug }}
              search={
                metric.boardId === null
                  ? { card: card.id }
                  : { card: card.id, board: metric.boardId }
              }
            >
              <span className={styles.cardKey}>{card.key}</span>
              <span className={styles.cardTitle}>{card.title}</span>
              {days !== null && <span className={styles.cardDays}>{days}</span>}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * What the overview adds up: every Workshop item the project tracks, the
 * biggest first, each with its share of the whole. Pressing one opens it in
 * the overview's place.
 */
function Items({
  items,
  onOpen,
}: {
  items: readonly MetricSummary[];
  onOpen: (metricId: string) => void;
}): React.JSX.Element | null {
  if (items.length === 0) {
    return null;
  }

  const subscribersOf = (item: MetricSummary): number => item.figures.subscribers ?? 0;
  const total = items.reduce((sum, item) => sum + subscribersOf(item), 0);
  const biggestFirst = [...items].sort(
    (first, second) => subscribersOf(second) - subscribersOf(first),
  );

  return (
    <ul className={styles.cards} aria-label="Items">
      {biggestFirst.map((item) => {
        const share = total === 0 ? 0 : subscribersOf(item) / total;

        return (
          <li key={item.id}>
            <button
              type="button"
              className={joinClassNames(styles.cardLink, styles.itemButton)}
              onClick={() => {
                onOpen(item.id);
              }}
            >
              <span className={styles.cardTitle}>{item.title}</span>
              <span
                className={styles.itemShare}
                style={{ '--share': `${String(share * 100)}%` } as React.CSSProperties}
                title={`${String(Math.round(share * 100))}% of the subscribers`}
                aria-hidden
              />
              <span className={styles.cardDays}>{formatFigure(item.figures.subscribers)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
