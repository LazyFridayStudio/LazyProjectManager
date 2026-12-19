import type { CardDetailView } from '@lpm/shared';
import { useState } from 'react';

import { describeFailure, readFieldProblems } from '../../../api/failure-messages.js';
import { Button, ButtonIcon, Field, PlusIcon } from '../../ui/index.js';
import { formatTimeAgo } from '../../../logic/projects/format-project-values.js';
import type { CardActivityActions } from '../../../logic/board/card-detail/use-card-activity.js';
import styles from './CardActivity.module.css';

export interface CardDiscordPostsProps {
  readonly card: CardDetailView;
  readonly actions: CardActivityActions;
  readonly canWrite: boolean;
}

/**
 * The Discord posts this card answers.
 *
 * Somebody asked for something in a forum post; this card is the work. Once it
 * is finished each post here is told so, through the project's webhook, along
 * with what else the post is still waiting on.
 *
 * A post is shown by its address rather than its title. Reading the title would
 * mean asking Discord, as somebody, every time a card is opened — and the post is
 * one press away.
 */
export function CardDiscordPosts({
  card,
  actions,
  canWrite,
}: CardDiscordPostsProps): React.JSX.Element | null {
  const [url, setUrl] = useState('');
  const failure = actions.linkDiscordPost.error ?? actions.unlinkDiscordPost.error;
  // Under the row rather than inside the field, so the button stays level with
  // the box it adds from. The server's own words when it named the address.
  const problem =
    failure === null ? null : (readFieldProblems(failure).url ?? describeFailure(failure));

  // Nothing linked, and either no way to link anything or a project that talks
  // to no Discord: most projects never will, and a section on every one of their
  // cards asking for a post would be the panel's loudest thing about nothing.
  if (card.discordPosts.length === 0 && !(canWrite && card.postsToDiscord)) {
    return null;
  }

  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>Discord posts</h3>

      <ul className={styles.tiles}>
        {card.discordPosts.map((post) => (
          <li key={post.threadId} className={styles.tile}>
            <a
              className={styles.attachmentName}
              href={post.url}
              target="_blank"
              rel="noreferrer"
              title={post.url}
            >
              {post.url.replace(/^https:\/\//, '')}
            </a>
            <span className={styles.state}>linked {formatTimeAgo(post.linkedAt)}</span>
            {canWrite && (
              <button
                type="button"
                className={styles.rowAction}
                onClick={() => {
                  actions.unlinkDiscordPost.mutate({ url: post.url });
                }}
              >
                Unlink
              </button>
            )}
          </li>
        ))}
      </ul>

      {/* Said where the links are, because this is where somebody expects a
          message to come from — and a link that tells nobody anything is worth
          knowing about before the card is finished, not after. */}
      {!card.postsToDiscord && card.discordPosts.length > 0 && (
        <p className={styles.empty}>
          Nothing is posted yet: the project is not connected to a Discord webhook. That is in the
          project&apos;s settings.
        </p>
      )}

      {canWrite && (
        <>
          <form
            className={styles.adder}
            onSubmit={(event) => {
              event.preventDefault();
              actions.linkDiscordPost.mutate(
                { url: url.trim() },
                {
                  onSuccess: () => {
                    setUrl('');
                  },
                },
              );
            }}
          >
            <div className={styles.adderField}>
              <Field
                label="Link a Discord post"
                placeholder="https://discord.com/channels/…"
                value={url}
                onChange={(event) => {
                  setUrl(event.target.value);
                }}
              />
            </div>
            <Button
              tone="go"
              type="submit"
              aria-label="Add"
              title="Add"
              busy={actions.linkDiscordPost.isPending}
              disabled={url.trim() === ''}
            >
              <ButtonIcon>
                <PlusIcon size={14} />
              </ButtonIcon>
            </Button>
          </form>

          {problem !== null && (
            <p className={styles.problem} role="alert">
              {problem}
            </p>
          )}
        </>
      )}
    </section>
  );
}
