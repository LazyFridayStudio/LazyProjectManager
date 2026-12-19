import type { ExternalIssue } from '@lpm/shared';

import styles from './CardIssueLink.module.css';

/**
 * The GitHub issue this card is synced with, as a way out to it.
 *
 * At the top of the rail, above the fields, because it is a fact about where
 * the card lives rather than a value on it — and it is the one thing on the
 * panel that leaves the app, so it should be found without reading down.
 *
 * Nothing at all for a card that is not synced, or on a project with no GitHub
 * connection. An empty box saying "no issue" on every card of a project that
 * never had a repository would be a box about nothing.
 *
 * A new tab, because the card is still open here and somebody following the
 * issue usually comes back to it.
 */
export function CardIssueLink({
  issue,
}: {
  readonly issue: ExternalIssue | null;
}): React.JSX.Element | null {
  if (issue === null) {
    return null;
  }

  return (
    <div className={styles.issue}>
      <span className={styles.label}>GitHub issue</span>
      <a
        className={styles.link}
        href={issue.url}
        target="_blank"
        rel="noreferrer"
        aria-label={`Issue #${issue.ref} on GitHub, in a new tab`}
        title={`Open #${issue.ref} on GitHub`}
      >
        #{issue.ref} <span aria-hidden>↗</span>
      </a>
    </div>
  );
}
