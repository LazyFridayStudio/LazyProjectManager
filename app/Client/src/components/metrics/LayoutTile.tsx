import { describeLayoutBlockKind, type LayoutBlock, type MetricSummary } from '@lpm/shared';

import { joinClassNames } from '../../lib/join-class-names.js';
import { figureColorOf, formatCompact } from '../../logic/metrics/format-figures.js';
import { goalName, goalProgress } from '../../logic/metrics/goal-progress.js';
import { CountedNumber } from './CountedNumber.js';
import { FigureMark } from './FigureIcon.js';
import styles from './LayoutTile.module.css';

export interface LayoutTileProps {
  readonly block: LayoutBlock;
  /** The block a goal aims at, when it is one and that block is still on the tab. */
  readonly metric: MetricSummary | undefined;
  /**
   * What pressing it does: opens it to change, for a lead; opens the block a
   * goal aims at, for anybody else. Null where pressing does nothing.
   */
  readonly onPress: (() => void) | null;
  /** What picks the block up to move it, for whoever may arrange the tab. */
  readonly dragProps?: React.HTMLAttributes<HTMLButtonElement>;
}

/**
 * A block that lays the Metrics tab out rather than measuring anything: a
 * dashed divider, across or down, a heading, a note, or a goal with its bar.
 *
 * A button for whoever can press it, as a tile is, and dragged the same way;
 * for anybody else a divider, a heading and a note are only what they say.
 *
 * Each arrives in its own way as the tab opens: a divider runs out from its
 * middle, a vertical one down from its top, a heading slides in, and a goal's
 * bar fills as its number counts.
 */
export function LayoutTile(props: LayoutTileProps): React.JSX.Element {
  switch (props.block.kind) {
    case 'divider':
      return <DividerTile {...props} />;
    case 'verticalDivider':
      return <VerticalDividerTile {...props} />;
    case 'heading':
      return <HeadingTile {...props} />;
    case 'note':
      return <NoteTile {...props} />;
    case 'goal':
      return <GoalTile {...props} />;
  }
}

/** What a layout block is called, to somebody who cannot see it. */
export function nameOfLayoutBlock(block: LayoutBlock, metric: MetricSummary | undefined): string {
  if (block.kind === 'goal') {
    return `Goal: ${goalName(block, metric)}`;
  }

  const kind = describeLayoutBlockKind(block.kind);

  return block.text === '' ? kind : `${kind}: ${block.text}`;
}

/**
 * The tile's outer element: a button when pressing it does something, and a
 * plain box when it does not, so nothing is announced as pressable that is not.
 */
function Shell({
  props,
  className,
  style,
  children,
}: {
  props: LayoutTileProps;
  className: string | undefined;
  style?: React.CSSProperties;
  children: React.ReactNode;
}): React.JSX.Element {
  const { block, metric, onPress, dragProps } = props;

  if (onPress === null) {
    return (
      <div className={joinClassNames(styles.shell, className)} style={style}>
        {children}
      </div>
    );
  }

  return (
    <button
      type="button"
      className={joinClassNames(styles.shell, styles.pressable, className)}
      style={style}
      aria-label={nameOfLayoutBlock(block, metric)}
      onClick={onPress}
      {...dragProps}
    >
      {children}
    </button>
  );
}

/** A dashed line across its block, with its label at the start of it when it has one. */
function DividerTile(props: LayoutTileProps): React.JSX.Element {
  const { text } = props.block;

  return (
    <Shell props={props} className={styles.divider}>
      {text !== '' && (
        <span className={styles.dividerLabel} data-enter="slide">
          {text}
        </span>
      )}
      <span
        className={styles.dividerLine}
        data-enter="span"
        role={props.onPress === null ? 'separator' : undefined}
        aria-hidden={props.onPress === null ? undefined : true}
      >
        <span className={styles.dividerRun} data-idle="run" />
      </span>
    </Shell>
  );
}

/** A dashed line down the middle of the gap it runs in, between two columns. */
function VerticalDividerTile(props: LayoutTileProps): React.JSX.Element {
  return (
    <Shell props={props} className={styles.verticalDivider}>
      <span
        className={styles.verticalLine}
        data-enter="drop"
        role={props.onPress === null ? 'separator' : undefined}
        aria-orientation={props.onPress === null ? 'vertical' : undefined}
        aria-hidden={props.onPress === null ? undefined : true}
      >
        <span className={styles.verticalRun} data-idle="fall" />
      </span>
    </Shell>
  );
}

/** A section's title, set at the foot of its block, over what it heads. */
function HeadingTile(props: LayoutTileProps): React.JSX.Element {
  return (
    <Shell props={props} className={styles.heading}>
      {props.onPress === null ? (
        <h2 className={styles.headingText} data-enter="slide">
          {props.block.text}
        </h2>
      ) : (
        <span className={styles.headingText} data-enter="slide">
          {props.block.text}
        </span>
      )}
    </Shell>
  );
}

/** A few lines of the project's own, kept as they were written, line breaks and all. */
function NoteTile(props: LayoutTileProps): React.JSX.Element {
  const { text } = props.block;

  return (
    <Shell props={props} className={styles.note}>
      <span
        className={joinClassNames(styles.noteText, text === '' && styles.noteEmpty)}
        data-enter="fade"
      >
        {text === '' ? 'Empty note' : text}
      </span>
    </Shell>
  );
}

/**
 * One figure against the number the project is aiming for: where it is, the
 * target, and a bar in the figure's own colour filled as far as it has come.
 */
function GoalTile(props: LayoutTileProps): React.JSX.Element {
  const { block, metric } = props;
  const { goal } = block;

  // Every goal says what it aims at; this is the compiler being told so.
  if (goal === null) {
    return <NoteTile {...props} />;
  }

  const progress = goalProgress(goal, metric);
  const percent = `${String(Math.round(progress.share * 100))}%`;
  const verdict = progress.isMet ? 'Met' : progress.isACeiling ? 'Over' : percent;

  return (
    <Shell
      props={props}
      className={styles.goal}
      style={
        {
          '--figure': figureColorOf(goal.figure),
          '--share': String(progress.share),
        } as React.CSSProperties
      }
    >
      <span className={styles.goalTop}>
        <FigureMark figure={goal.figure} size="small" />
        <span className={styles.goalName}>{goalName(block, metric)}</span>
      </span>
      <span className={styles.goalFigures}>
        <CountedNumber
          className={styles.goalValue}
          text={progress.value === null ? '—' : formatCompact(progress.value)}
        />
        <span className={styles.goalTarget}>
          {progress.isACeiling ? 'at most' : 'of'} {formatCompact(goal.target)}
        </span>
        <span className={styles.goalVerdict} data-met={progress.isMet} data-enter="fade">
          {progress.value === null ? '' : verdict}
        </span>
      </span>
      <span className={styles.goalBar} aria-hidden>
        <span className={styles.goalFill} data-enter="grow">
          <span className={styles.goalShine} data-idle="shine" />
        </span>
      </span>
    </Shell>
  );
}
