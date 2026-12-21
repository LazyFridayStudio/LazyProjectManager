import {
  describeCardField,
  describeWebhookEvent,
  describeWebhookKind,
  describeWebhookTarget,
  type WebhookRuleView,
  type WebhookView,
} from '@lpm/shared';
import { useState } from 'react';

import { describeFailure } from '../../api/failure-messages.js';
import { joinClassNames } from '../../lib/join-class-names.js';
import { formatTimeAgo } from '../../logic/projects/format-project-values.js';
import {
  useAddWebhookRule,
  useRemoveWebhook,
  useRemoveWebhookRule,
  useRotateWebhookSecret,
  useTestWebhook,
  useUpdateWebhook,
  useUpdateWebhookRule,
  useWebhooks,
} from '../../logic/projects/use-webhooks.js';
import { emptyRuleForm, ruleFormFrom } from '../../logic/projects/webhook-rule-form.js';
import { Button, Loading } from '../ui/index.js';
import { NewWebhookForm, OnceSecret } from './NewWebhookForm.js';
import { WebhookRuleEditor } from './WebhookRuleEditor.js';
import settings from './ProjectSettingsScreen.module.css';
import styles from './WebhooksPanel.module.css';

export interface WebhookProject {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
}

/**
 * Where the project tells the world about its cards: Discord, Slack, or
 * anything that takes a POST.
 *
 * Each webhook has rules, and each rule is one sentence: when a card is made,
 * moved, closed or changed — on these boards, of these types, between these
 * lists — tell the channel, or the posts the card is linked to, in these words.
 *
 * A webhook's address is pasted in once and never shown again: it is the whole
 * of the right to post as the webhook, so the server keeps it encrypted and
 * sends it back to nobody.
 */
export function WebhooksPanel({
  project,
}: {
  readonly project: WebhookProject;
}): React.JSX.Element {
  const webhooks = useWebhooks(project.id);

  return (
    <section className={settings.section}>
      <div className={settings.panelHeading}>
        <h2 className={settings.panelTitle}>Webhooks</h2>
      </div>

      <p className={styles.hint}>
        Tell Discord, Slack or any other service when a card is made, moved, closed or changed. Link
        a card to the Discord post or Slack thread it answers, and a rule can reply there.
      </p>

      {webhooks.isPending ? (
        <Loading what="Loading the webhooks" />
      ) : (
        <ul className={styles.webhooks}>
          {(webhooks.data?.webhooks ?? []).map((webhook) => (
            <WebhookItem key={webhook.id} project={project} webhook={webhook} />
          ))}
        </ul>
      )}

      {webhooks.error !== null && (
        <p className={styles.problem} role="alert">
          {describeFailure(webhooks.error)}
        </p>
      )}

      <NewWebhookForm projectId={project.id} />
    </section>
  );
}

function WebhookItem({
  project,
  webhook,
}: {
  readonly project: WebhookProject;
  readonly webhook: WebhookView;
}): React.JSX.Element {
  const [adding, setAdding] = useState(false);
  const addRule = useAddWebhookRule(project.id);

  return (
    <li className={joinClassNames(styles.webhook, !webhook.enabled && styles.resting)}>
      <WebhookFacts webhook={webhook} />
      <WhyAMessageDidNotGo failure={webhook.lastFailure} />
      <WebhookActions projectId={project.id} webhook={webhook} />

      <ul className={styles.rules} aria-label={`Rules for ${webhook.name}`}>
        {webhook.rules.map((rule) => (
          <RuleRow key={rule.id} project={project} webhook={webhook} rule={rule} />
        ))}
      </ul>

      {webhook.rules.length === 0 && !adding && (
        <p className={styles.hint}>No rules yet, so it is told nothing.</p>
      )}

      {adding ? (
        <WebhookRuleEditor
          project={project}
          kind={webhook.kind}
          start={emptyRuleForm()}
          saving={addRule.isPending}
          failure={addRule.error}
          onSave={(rule) => {
            addRule.mutate(
              { webhookId: webhook.id, rule },
              {
                onSuccess: () => {
                  setAdding(false);
                },
              },
            );
          }}
          onCancel={() => {
            addRule.reset();
            setAdding(false);
          }}
        />
      ) : (
        <div className={styles.actions}>
          <Button
            tone="go"
            onClick={() => {
              setAdding(true);
            }}
          >
            Add rule
          </Button>
        </div>
      )}
    </li>
  );
}

function WebhookFacts({ webhook }: { readonly webhook: WebhookView }): React.JSX.Element {
  const where = [
    webhook.host,
    webhook.remoteName === null ? null : `as ${webhook.remoteName}`,
    webhook.channelId === null ? null : `channel ${webhook.channelId}`,
  ].filter((part) => part !== null);

  return (
    <div className={styles.title}>
      <span className={styles.name}>{webhook.name}</span>
      <span className={styles.tag}>{describeWebhookKind(webhook.kind)}</span>
      {!webhook.enabled && <span className={styles.tag}>Switched off</span>}
      <span className={styles.facts}>{where.join(' · ')}</span>
      <span className={styles.facts}>
        {webhook.lastSentAt === null
          ? 'nothing sent yet'
          : `last sent ${formatTimeAgo(webhook.lastSentAt)}`}
        {/* Only when there is a queue: nought waiting is the ordinary case. */}
        {webhook.waiting > 0 && `, ${String(webhook.waiting)} waiting`}
      </span>
    </div>
  );
}

/**
 * What can be done to a webhook as a whole: test it, switch it off, make a JSON
 * one a new secret, or take it away.
 */
function WebhookActions({
  projectId,
  webhook,
}: {
  readonly projectId: string;
  readonly webhook: WebhookView;
}): React.JSX.Element {
  const test = useTestWebhook(projectId);
  const update = useUpdateWebhook(projectId);
  const rotate = useRotateWebhookSecret(projectId);
  const remove = useRemoveWebhook(projectId);
  const failure = update.error ?? rotate.error ?? remove.error;

  return (
    <>
      <div className={styles.actions}>
        <Button
          busy={test.isPending}
          busyLabel="Sending…"
          onClick={() => {
            test.mutate({ webhookId: webhook.id });
          }}
        >
          Send test
        </Button>
        <Button
          busy={update.isPending}
          busyLabel="Working…"
          onClick={() => {
            update.mutate({ webhookId: webhook.id, enabled: !webhook.enabled });
          }}
        >
          {webhook.enabled ? 'Switch off' : 'Switch on'}
        </Button>
        {webhook.kind === 'json' && (
          <Button
            tone="go"
            busy={rotate.isPending}
            busyLabel="Making…"
            onClick={() => {
              rotate.mutate({ webhookId: webhook.id });
            }}
          >
            Make a new secret
          </Button>
        )}
        <Button
          tone="stop"
          busy={remove.isPending}
          busyLabel="Removing…"
          onClick={() => {
            remove.mutate({ webhookId: webhook.id });
          }}
        >
          Remove webhook
        </Button>
      </div>

      {test.isSuccess && <p className={styles.hint}>The test went. Look for it in the channel.</p>}

      {/* A refused test is also the webhook's last failure, shown above. */}
      {failure !== null && (
        <p className={styles.problem} role="alert">
          {describeFailure(failure)}
        </p>
      )}

      {rotate.data?.secret !== undefined && <OnceSecret secret={rotate.data.secret} />}
    </>
  );
}

/**
 * The last message a platform would not take, and where it was going.
 *
 * Nothing at all when messages are going, which is the ordinary case: the next
 * one that does go clears this.
 */
function WhyAMessageDidNotGo({
  failure,
}: {
  readonly failure: WebhookView['lastFailure'];
}): React.JSX.Element | null {
  if (failure === null) {
    return null;
  }

  return (
    <p className={styles.problem} role="alert">
      {`A message did not go ${formatTimeAgo(failure.at)}: ${failure.reason}`}
      {failure.target !== null && failure.target.startsWith('https://') && (
        <>
          {' '}
          <a href={failure.target} target="_blank" rel="noreferrer">
            Open the post
          </a>
        </>
      )}
    </p>
  );
}

function RuleRow({
  project,
  webhook,
  rule,
}: {
  readonly project: WebhookProject;
  readonly webhook: WebhookView;
  readonly rule: WebhookRuleView;
}): React.JSX.Element {
  const [editing, setEditing] = useState(false);
  const update = useUpdateWebhookRule(project.id);
  const remove = useRemoveWebhookRule(project.id);

  if (editing) {
    return (
      <li className={styles.rule}>
        <div className={styles.ruleWords}>
          <WebhookRuleEditor
            project={project}
            kind={webhook.kind}
            start={ruleFormFrom(rule)}
            saving={update.isPending}
            failure={update.error}
            onSave={(next) => {
              update.mutate(
                { ruleId: rule.id, rule: next },
                {
                  onSuccess: () => {
                    setEditing(false);
                  },
                },
              );
            }}
            onCancel={() => {
              update.reset();
              setEditing(false);
            }}
          />
        </div>
      </li>
    );
  }

  return (
    <li className={styles.rule}>
      <span className={styles.ruleWords}>
        {describeWebhookEvent(rule.event)}: {describeWebhookTarget(rule.target).toLowerCase()}
        {!rule.enabled && ' (switched off)'}
        <span className={styles.ruleFilters}>{describeFilters(rule)}</span>
      </span>
      <button
        type="button"
        className={styles.rowAction}
        onClick={() => {
          setEditing(true);
        }}
      >
        Change
      </button>
      <button
        type="button"
        className={styles.removeAction}
        disabled={remove.isPending}
        onClick={() => {
          remove.mutate({ ruleId: rule.id });
        }}
      >
        Remove
      </button>
      {remove.error !== null && (
        <span className={styles.problem}>{describeFailure(remove.error)}</span>
      )}
    </li>
  );
}

/** A rule's filters and words, said in a line. */
function describeFilters(rule: WebhookRuleView): string {
  const { filters } = rule;
  const said = [
    filters.boardIds === null ? null : `${String(filters.boardIds.length)} board(s)`,
    filters.cardTypeIds === null ? null : `${String(filters.cardTypeIds.length)} type(s)`,
    filters.fromLists === null ? null : `from ${filters.fromLists.join(' or ')}`,
    filters.toLists === null
      ? null
      : `${rule.event === 'card.finished' ? 'in' : 'to'} ${filters.toLists.join(' or ')}`,
    filters.fields === null
      ? null
      : `when the ${filters.fields.map(describeCardField).join(' or ')} changes`,
    rule.template === null ? 'in the usual words' : 'in its own words',
  ];

  return said.filter((part) => part !== null).join(' · ');
}
