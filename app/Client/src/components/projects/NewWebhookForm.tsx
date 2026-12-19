import {
  describeWebhookKind,
  WEBHOOK_KINDS,
  type WebhookKind,
  type createWebhookCommand,
  type WebhookTarget,
} from '@lpm/shared';
import { useState } from 'react';

import { describeFailure, readFieldProblems } from '../../api/failure-messages.js';
import { useCreateWebhook } from '../../logic/projects/use-webhooks.js';
import type { z } from 'zod';

import { Button, Field, Select } from '../ui/index.js';
import styles from './WebhooksPanel.module.css';

type CreateWebhookInput = z.input<typeof createWebhookCommand.inputSchema>;

const KIND_OPTIONS = WEBHOOK_KINDS.map((kind) => ({
  value: kind,
  label: describeWebhookKind(kind),
}));

/** Where each kind's address is found, said under the box it is pasted in. */
const ADDRESS_HINTS: Readonly<Record<WebhookKind, string>> = {
  discord: "In Discord: the channel's settings, Integrations, Webhooks, Copy Webhook URL.",
  slack: 'In Slack: an app with Incoming Webhooks on, Add New Webhook to Workspace, Copy.',
  json: 'Anything that takes a POST. Each one is signed, and the secret to check it is shown once.',
};

const ADDRESS_PLACEHOLDERS: Readonly<Record<WebhookKind, string>> = {
  discord: 'https://discord.com/api/webhooks/…',
  slack: 'https://hooks.slack.com/services/…',
  json: 'https://…',
};

interface NewWebhook {
  name: string;
  kind: WebhookKind;
  url: string;
  channelId: string;
  /** Whether it starts with the rule most want: a finished card's posts are told. */
  tellsFinished: boolean;
}

const EMPTY: NewWebhook = {
  name: '',
  kind: 'discord',
  url: '',
  channelId: '',
  tellsFinished: true,
};

/**
 * A new webhook: what it is called, where it is, and — ticked to begin with —
 * the one rule most projects want, a finished card's linked posts told so.
 */
export function NewWebhookForm({ projectId }: { readonly projectId: string }): React.JSX.Element {
  const create = useCreateWebhook(projectId);
  const [draft, setDraft] = useState<NewWebhook>(EMPTY);
  const problems = readFieldProblems(create.error);
  const otherProblem =
    create.error !== null && Object.keys(problems).length === 0
      ? describeFailure(create.error)
      : null;
  const change = (patch: Partial<NewWebhook>): void => {
    setDraft((current) => ({ ...current, ...patch }));
  };

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        create.mutate(toCommand(projectId, draft), {
          onSuccess: () => {
            setDraft(EMPTY);
          },
        });
      }}
    >
      <div className={styles.pair}>
        <Field
          label="Name"
          placeholder="Studio Discord"
          value={draft.name}
          onChange={(event) => {
            change({ name: event.target.value });
          }}
          problem={problems.name}
        />
        <Select
          label="Kind"
          options={KIND_OPTIONS}
          value={draft.kind}
          onChange={(event) => {
            change({ kind: event.target.value as WebhookKind });
          }}
        />
      </div>

      <Field
        label="Webhook address"
        type="url"
        placeholder={ADDRESS_PLACEHOLDERS[draft.kind]}
        hint={ADDRESS_HINTS[draft.kind]}
        // Typed once and never shown again, so it is not left in a field that a
        // shoulder or a screenshot could read after it has gone.
        autoComplete="off"
        value={draft.url}
        onChange={(event) => {
          change({ url: event.target.value });
        }}
        problem={problems.url}
      />

      {draft.kind === 'slack' && (
        <Field
          label="Slack channel id"
          placeholder="C0123ABCD"
          hint="To reply in threads: the channel the webhook posts in, from any message's link there. Slack does not say."
          value={draft.channelId}
          onChange={(event) => {
            change({ channelId: event.target.value });
          }}
          problem={problems.channelId}
        />
      )}

      <label className={styles.check}>
        <input
          type="checkbox"
          checked={draft.tellsFinished}
          onChange={(event) => {
            change({ tellsFinished: event.target.checked });
          }}
        />
        <span>Tell the posts a card answers when it is finished</span>
      </label>

      {(otherProblem ?? problems['rules.0.target']) !== undefined && (
        <p className={styles.problem} role="alert">
          {otherProblem ?? problems['rules.0.target']}
        </p>
      )}

      {create.data?.secret !== undefined && <OnceSecret secret={create.data.secret} />}

      <div className={styles.actions}>
        <Button
          tone="go"
          type="submit"
          busy={create.isPending}
          busyLabel="Adding…"
          disabled={draft.name.trim() === '' || draft.url.trim() === ''}
        >
          Add webhook
        </Button>
      </div>
    </form>
  );
}

function toCommand(projectId: string, draft: NewWebhook): CreateWebhookInput {
  const channelId =
    draft.kind === 'slack' && draft.channelId.trim() !== '' ? draft.channelId.trim() : null;
  // A Slack webhook not told its channel cannot know which threads it reaches,
  // so it tells the channel rather than nobody.
  const target: WebhookTarget =
    draft.kind === 'slack' && channelId === null ? 'postsElseChannel' : 'posts';

  return {
    projectId,
    name: draft.name.trim(),
    kind: draft.kind,
    url: draft.url.trim(),
    channelId,
    rules: draft.tellsFinished ? [{ event: 'card.finished', target }] : [],
  };
}

/**
 * A JSON webhook's signing secret, the one time it is ever shown.
 *
 * Nothing can read it back afterwards: lost, it is replaced with a new one.
 */
export function OnceSecret({ secret }: { readonly secret: string }): React.JSX.Element {
  return (
    <div className={styles.secret} role="status">
      <span>
        Its signing secret, shown this once. Give it to whatever receives the webhook, to check the{' '}
        <code>X-LPM-Signature</code> header.
      </span>
      <span className={styles.secretValue}>{secret}</span>
    </div>
  );
}
