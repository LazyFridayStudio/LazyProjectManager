import { MAXIMUM_TASK_SEARCH_LENGTH } from '@lpm/shared';

import { useTaskSearchBox } from '../../logic/board/use-task-search-box.js';
import styles from './TaskSearchBox.module.css';

/**
 * Finds cards on the board on screen by their title, their key or the words in
 * their description, as somebody types.
 *
 * Beside Filters because it is the same kind of thing — what the screen is
 * narrowed to — and the two combine: the search decides which cards arrive,
 * and the filters choose among them. Unlike the filters, what is typed here is
 * kept in the address, so a narrowed board can be pasted into a message.
 *
 * Clearing it is the browser's own cross inside the box, or Escape, which is
 * what a search box already does everywhere else.
 */
export function TaskSearchBox({
  asked,
  onSettle,
}: {
  /** The search in the address. */
  readonly asked: string;
  /** Puts a search in the address, once somebody pauses. */
  readonly onSettle: (search: string) => void;
}): React.JSX.Element {
  const box = useTaskSearchBox(asked, onSettle);

  return (
    <input
      className={styles.search}
      type="search"
      aria-label="Search tasks"
      placeholder="Title, key or words…"
      maxLength={MAXIMUM_TASK_SEARCH_LENGTH}
      value={box.typed}
      onChange={(event) => {
        box.onType(event.target.value);
      }}
    />
  );
}
