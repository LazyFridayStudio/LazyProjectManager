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
  /** Discord only: a bot's token, so posts can be closed. Empty for none. */
  botToken: string;
  /** Whether it starts with the rule most want: a finished card's posts are told. */
  tellsFinished: boolean;
  /** Whether that rule also closes a post once everything in it is done. Needs a bot. */
  closesPosts: boolean;
}

const EMPTY: NewWebhook = {
  name: '',
  kind: 'discord',
  url: '',
  channelId: '',
  botToken: '',
  tellsFinished: true,
  closesPosts: false,
};

/**
 * A new webhook: what it is called, where it is, and — ticked to begin with —
 * the one rule most projects want, a finished card's linked posts told so. A
 * Discord one can be given a bot as well, to close those posts once everything
 * in them is done.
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

      <BotToken draft={draft} change={change} problem={problems.botToken} />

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

      <ClosesPosts draft={draft} change={change} />

      {(otherProblem ?? ruleProblem(problems)) !== undefined && (
        <p className={styles.problem} role="alert">
          {otherProblem ?? ruleProblem(problems)}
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

interface DraftPart {
  readonly draft: NewWebhook;
  readonly change: (patch: Partial<NewWebhook>) => void;
}

/** A Discord webhook's bot, which closes posts: optional, and only for Discord. */
function BotToken({
  draft,
  change,
  problem,
}: DraftPart & { readonly problem: string | undefined }): React.JSX.Element | null {
  if (draft.kind !== 'discord') {
    return null;
  }

  return (
    <Field
      label="Bot token (to close posts)"
      type="password"
      // Typed once and never shown again, as the address is.
      autoComplete="off"
      placeholder="Optional"
      hint="From a Discord bot with View Channel and Manage Threads on the forum channel. A webhook can post in a forum post but not close it."
      value={draft.botToken}
      onChange={(event) => {
        change({ botToken: event.target.value });
      }}
      problem={problem}
    />
  );
}

/** Whether the first rule closes the posts it tells, which waits for a bot token. */
function ClosesPosts({ draft, change }: DraftPart): React.JSX.Element | null {
  const hasBot = draft.botToken.trim() !== '';

  if (draft.kind !== 'discord' || !draft.tellsFinished) {
    return null;
  }

  return (
    <label className={styles.check}>
      <input
        type="checkbox"
        checked={draft.closesPosts && hasBot}
        disabled={!hasBot}
        onChange={(event) => {
          change({ closesPosts: event.target.checked });
        }}
      />
      <span>
        Close the post when everything in it is done
        {!hasBot && ' (needs a bot token)'}
      </span>
    </label>
  );
}

/** What the server said about the rule made with the webhook, if anything. */
function ruleProblem(problems: Readonly<Record<string, string>>): string | undefined {
  return problems['rules.0.target'] ?? problems['rules.0.closePost'];
}

function toCommand(projectId: string, draft: NewWebhook): CreateWebhookInput {
  const channelId =
    draft.kind === 'slack' && draft.channelId.trim() !== '' ? draft.channelId.trim() : null;
  const botToken =
    draft.kind === 'discord' && draft.botToken.trim() !== '' ? draft.botToken.trim() : null;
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
    botToken,
    rules: draft.tellsFinished
      ? [{ event: 'card.finished', target, closePost: botToken !== null && draft.closesPosts }]
      : [],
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
