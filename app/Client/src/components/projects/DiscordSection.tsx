import type { DiscordConnection } from '@lpm/shared';
import { useState } from 'react';

import { describeFailure, readFieldProblems } from '../../api/failure-messages.js';
import { Button, Field, Loading } from '../ui/index.js';
import { formatTimeAgo } from '../../logic/projects/format-project-values.js';
import {
  useConnectDiscord,
  useDiscordConnection,
  useDisconnectDiscord,
} from '../../logic/projects/use-discord.js';
import styles from './ProjectSettingsScreen.module.css';

/**
 * The Discord channel this project tells when a card is finished.
 *
 * One webhook, on a forum channel. A card is linked to the posts it answers, and
 * when it lands on its board's last list each of those posts hears about it — so
 * somebody who asked for something is told it is done without anybody having to
 * go back and say so.
 *
 * The webhook's address is pasted in once and never shown again: it is the whole
 * of the right to post as the webhook, so the server keeps it encrypted and
 * sends it back to nobody.
 */
export function DiscordSection({ projectId }: { projectId: string }): React.JSX.Element {
  const connection = useDiscordConnection(projectId);

  if (connection.isPending) {
    return <Loading what="Loading the Discord channel" />;
  }

  if (connection.data?.connection == null) {
    return <ConnectForm projectId={projectId} />;
  }

  return <Connected projectId={projectId} connection={connection.data.connection} />;
}

function Connected({
  projectId,
  connection,
}: {
  projectId: string;
  connection: DiscordConnection;
}): React.JSX.Element {
  const disconnect = useDisconnectDiscord(projectId);

  return (
    <>
      <ul className={styles.rows}>
        <li className={styles.row}>
          <span>{connection.name}</span>
          <span className={styles.rowMeta}>webhook</span>
        </li>
        <li className={styles.row}>
          <span>Channel</span>
          <span className={styles.rowMeta}>{connection.channelId}</span>
        </li>
        <li className={styles.row}>
          <span>Last message</span>
          <span className={styles.rowMeta}>
            {connection.lastPostedAt === null ? 'none yet' : formatTimeAgo(connection.lastPostedAt)}
          </span>
        </li>
        {/* Only when there is a queue: nought waiting is the ordinary case, and a
            row saying so is a row nobody needs. */}
        {connection.waiting > 0 && (
          <li className={styles.row}>
            <span>Waiting to go</span>
            <span className={styles.rowMeta}>{connection.waiting}</span>
          </li>
        )}
      </ul>

      <WhyAMessageDidNotGo failure={connection.lastFailure} />

      <div className={styles.actions}>
        <Button
          tone="stop"
          onClick={() => {
            disconnect.mutate();
          }}
          busy={disconnect.isPending}
          busyLabel="Disconnecting…"
        >
          Disconnect
        </Button>
      </div>

      {disconnect.error !== null && (
        <p className={styles.problem} role="alert">
          {describeFailure(disconnect.error)}
        </p>
      )}
    </>
  );
}

/**
 * The last message Discord would not take, and the post it was for.
 *
 * Nothing at all when messages are going, which is the ordinary case: the next
 * one that does go clears this.
 */
function WhyAMessageDidNotGo({
  failure,
}: {
  failure: DiscordConnection['lastFailure'];
}): React.JSX.Element | null {
  if (failure === null) {
    return null;
  }

  return (
    <p className={styles.problem} role="alert">
      {`A message did not go ${formatTimeAgo(failure.at)}: ${failure.reason}`}
      {failure.postUrl !== null && (
        <>
          {' '}
          <a href={failure.postUrl} target="_blank" rel="noreferrer">
            Open the post
          </a>
        </>
      )}
    </p>
  );
}

function ConnectForm({ projectId }: { projectId: string }): React.JSX.Element {
  const connect = useConnectDiscord(projectId);
  const [webhookUrl, setWebhookUrl] = useState('');
  const problems = readFieldProblems(connect.error);
  // A refusal that names no field is still a refusal, and has to be said.
  const otherProblem =
    connect.error !== null && problems.webhookUrl === undefined
      ? describeFailure(connect.error)
      : null;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        connect.mutate({ webhookUrl: webhookUrl.trim() });
      }}
    >
      <p className={styles.message}>
        Link a card to the Discord posts it answers, and each of them is told when the card is
        finished. Make a webhook on the forum channel and paste its address here.
      </p>

      <Field
        label="Webhook address"
        type="url"
        placeholder="https://discord.com/api/webhooks/…"
        hint="In Discord: the channel's settings, Integrations, Webhooks, Copy Webhook URL."
        // Typed once and never shown again, so it is not left in a field that a
        // shoulder or a screenshot could read after it has gone.
        autoComplete="off"
        value={webhookUrl}
        onChange={(event) => {
          setWebhookUrl(event.target.value);
        }}
        problem={problems.webhookUrl}
      />

      {otherProblem !== null && (
        <p className={styles.problem} role="alert">
          {otherProblem}
        </p>
      )}

      <div className={styles.actions}>
        <Button
          tone="go"
          type="submit"
          busy={connect.isPending}
          busyLabel="Connecting…"
          disabled={webhookUrl.trim() === ''}
        >
          Connect
        </Button>
      </div>
    </form>
  );
}
