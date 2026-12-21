import type { CardDetailView } from '@lpm/shared';

import { describeFailure } from '../../../api/failure-messages.js';
import { joinClassNames } from '../../../lib/join-class-names.js';
import { useMoveCardToBoard } from '../../../logic/board/use-boards.js';
import { useMoveCardToList } from '../../../logic/board/use-cards.js';
import { CheckIcon } from '../../ui/index.js';
import styles from './CardWorkflow.module.css';

export interface CardWorkflowProps {
  readonly card: CardDetailView;
  readonly projectSlug: string;
  readonly canWrite: boolean;
}

/**
 * Where the card is on the board, and the way to move it.
 *
 * Live outside edit mode, unlike the fields below it. Dragging a card across the
 * board takes one gesture and asks nothing first, so making the same move from
 * the panel need a round trip through Edit would be the same product disagreeing
 * with itself — and this changes where a card is, not what it says.
 *
 * The card lands at the end of the list it is sent to. Somewhere in the middle
 * is a drag, which is a thing somebody did on purpose with a position in mind.
 *
 * **This is also how a card is closed and reopened**, because the list it sits
 * on is what closed means — a list that closes cards, Done or Won't do or any
 * other, closes it and the rest reopen it. There is no second control, which is
 * the whole point: a button that could close a card without moving it would be
 * a second answer to the same question.
 */
export function CardWorkflow({
  card,
  projectSlug,
  canWrite,
}: CardWorkflowProps): React.JSX.Element | null {
  const move = useMoveCardToList(projectSlug, card.id);

  if (card.lists.length === 0) {
    return null;
  }

  // The list it closed in: a Done list says done, and any other says closed in
  // its own colour.
  const closedIn = card.lists.find((list) => list.id === card.listId);

  return (
    <div className={styles.workflow}>
      <CardBoard card={card} projectSlug={projectSlug} canWrite={canWrite} />

      <div className={styles.where}>
        <div className={styles.steps} role="group" aria-label="List">
          {card.lists.map((list) => {
            const isCurrent = list.id === card.listId;

            return (
              <button
                key={list.id}
                type="button"
                className={joinClassNames(styles.step, isCurrent && styles.stepCurrent)}
                style={{ '--list-color': list.color } as React.CSSProperties}
                aria-current={isCurrent}
                // The list it is already in is not somewhere to send it.
                disabled={!canWrite || isCurrent || move.isPending}
                onClick={() => {
                  move.mutate({ toListId: list.id });
                }}
              >
                {list.name}
              </button>
            );
          })}
        </div>

        {/* Said in the same word and colour the chip uses, so the panel and the
          board agree about what has happened to the card. */}
        {card.closedAt !== null &&
          (closedIn?.finishesCards === true ? (
            <span className={styles.done} title={`Done in ${closedIn.name}`}>
              <CheckIcon size={12} />
              Done
            </span>
          ) : (
            <span
              className={styles.closed}
              style={
                closedIn === undefined
                  ? undefined
                  : ({ '--list-color': closedIn.color } as React.CSSProperties)
              }
              title={closedIn === undefined ? undefined : `Closed in ${closedIn.name}`}
            >
              Closed
            </span>
          ))}
      </div>
    </div>
  );
}

/**
 * Which of the project's boards the card is on, and the way to send it to
 * another.
 *
 * Only once there is another: a project with one board has nothing to choose,
 * and a control with one option is a label pretending to be a control.
 *
 * A choice rather than a drag, because the other board is not on screen. The
 * card lands on the list there with the same name as the one it left, or on the
 * first list when there is none; a finished card stays finished. The lists
 * offered beside this change to the new board's once the server has said.
 */
function CardBoard({ card, projectSlug, canWrite }: CardWorkflowProps): React.JSX.Element | null {
  const move = useMoveCardToBoard(projectSlug, card.id);

  if (card.boards.length < 2) {
    return null;
  }

  return (
    <div className={styles.board}>
      <label className={styles.boardLabel} htmlFor={`card-board-${card.id}`}>
        Board
      </label>
      <select
        id={`card-board-${card.id}`}
        className={styles.boardSelect}
        value={card.boardId}
        disabled={!canWrite || move.isPending}
        onChange={(event) => {
          move.mutate({ toBoardId: event.target.value });
        }}
      >
        {card.boards.map((board) => (
          <option key={board.id} value={board.id}>
            {board.name}
          </option>
        ))}
      </select>
      {move.error !== null && (
        <p className={styles.problem} role="alert">
          {describeFailure(move.error)}
        </p>
      )}
    </div>
  );
}
