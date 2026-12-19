import {
  canClosePosts,
  CARD_FIELDS,
  defaultTemplate,
  describeCardField,
  describeWebhookEvent,
  describeWebhookTarget,
  findUnknownPlaceholders,
  PLACEHOLDERS,
  WEBHOOK_EVENTS,
  WEBHOOK_TARGETS,
  type WebhookEvent,
  type WebhookKind,
  type WebhookTarget,
} from '@lpm/shared';
import { useId, useState } from 'react';

import { describeFailure, readFieldProblems } from '../../api/failure-messages.js';
import { useBoard } from '../../logic/board/use-board.js';
import { useCardTypes } from '../../logic/board/use-card-types.js';
import {
  previewRule,
  toggle,
  toRuleInput,
  type RuleForm,
} from '../../logic/projects/webhook-rule-form.js';
import { Button, Field, Select } from '../ui/index.js';
import styles from './WebhooksPanel.module.css';

export interface RuleEditorProps {
  readonly project: { readonly slug: string; readonly name: string };
  readonly kind: WebhookKind;
  /** Whether the webhook has a bot, which closing a post needs. */
  readonly hasBot: boolean;
  readonly start: RuleForm;
  readonly saving: boolean;
  readonly failure: Error | null;
  readonly onSave: (rule: ReturnType<typeof toRuleInput>) => void;
  readonly onCancel: () => void;
}

const EVENT_OPTIONS = WEBHOOK_EVENTS.map((event) => ({
  value: event,
  label: describeWebhookEvent(event),
}));

const TARGET_OPTIONS = WEBHOOK_TARGETS.map((target) => ({
  value: target,
  label: describeWebhookTarget(target),
}));

/**
 * One rule: which happening to a card, which cards, where the message goes, and
 * in what words.
 *
 * The words are shown as they will be sent, about a made-up card, while they
 * are written — so a template is seen working before a card ever proves it.
 */
export function WebhookRuleEditor(props: RuleEditorProps): React.JSX.Element {
  const { project, kind } = props;
  const [form, setForm] = useState<RuleForm>(props.start);
  const problems = readFieldProblems(props.failure);
  const unknown = findUnknownPlaceholders(form.template);
  const preview = previewRule(form, {
    kind,
    projectName: project.name,
    cardUrl: `${window.location.origin}/p/${project.slug}/tasks`,
  });
  const change = (patch: Partial<RuleForm>): void => {
    setForm((current) => ({ ...current, ...patch }));
  };

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        props.onSave(toRuleInput(form));
      }}
    >
      <div className={styles.pair}>
        <Select
          label="When"
          options={EVENT_OPTIONS}
          value={form.event}
          onChange={(event) => {
            change({ event: event.target.value as WebhookEvent });
          }}
        />
        <Select
          label="Tell"
          options={TARGET_OPTIONS}
          value={form.target}
          onChange={(event) => {
            change({ target: event.target.value as WebhookTarget });
          }}
        />
      </div>

      <WhichCards project={project} form={form} change={change} />

      <Template form={form} kind={kind} change={change} />

      {unknown.length > 0 ? (
        <p className={styles.problem}>
          {unknown.map((name) => `{{${name}}}`).join(', ')} is not a placeholder.
        </p>
      ) : (
        <pre className={styles.preview} aria-label="What it would say">
          {preview}
        </pre>
      )}

      {kind === 'discord' && canClosePosts(form) && (
        <ClosePost form={form} hasBot={props.hasBot} change={change} />
      )}

      <label className={styles.check}>
        <input
          type="checkbox"
          checked={form.enabled}
          onChange={(event) => {
            change({ enabled: event.target.checked });
          }}
        />
        <span>Switched on</span>
      </label>

      {props.failure !== null && (
        <p className={styles.problem} role="alert">
          {Object.values(problems)[0] ?? describeFailure(props.failure)}
        </p>
      )}

      <div className={styles.actions}>
        <Button
          tone="go"
          type="submit"
          busy={props.saving}
          busyLabel="Saving…"
          disabled={unknown.length > 0}
        >
          Save rule
        </Button>
        <Button tone="stop" type="button" onClick={props.onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

interface FormPart {
  readonly form: RuleForm;
  readonly change: (patch: Partial<RuleForm>) => void;
}

/**
 * Which cards the rule is about: boards, types, and for a move the lists, by
 * name, so one rule covers every board whose lists are called the same.
 */
function WhichCards({
  project,
  form,
  change,
}: FormPart & { readonly project: RuleEditorProps['project'] }): React.JSX.Element {
  const board = useBoard({ slug: project.slug, boardId: undefined, search: '' });
  const types = useCardTypes(project.slug);
  const boards = board.data?.boards ?? [];
  const cardTypes = (types.data?.cardTypes ?? []).filter(
    (type) => !type.retired || (form.cardTypeIds?.includes(type.id) ?? false),
  );

  return (
    <>
      {boards.length > 1 && (
        <Choices
          label="Boards (none ticked is every board)"
          options={boards.map((each) => ({ value: each.id, label: each.name }))}
          chosen={form.boardIds}
          onToggle={(id) => {
            change({ boardIds: toggle(form.boardIds, id) });
          }}
        />
      )}

      <Choices
        label="Card types (none ticked is every type)"
        options={cardTypes.map((type) => ({ value: type.id, label: type.name }))}
        chosen={form.cardTypeIds}
        onToggle={(id) => {
          change({ cardTypeIds: toggle(form.cardTypeIds, id) });
        }}
      />

      {form.event === 'card.moved' && (
        <div className={styles.pair}>
          <Field
            label="From lists"
            placeholder="Any list"
            hint="Names, with commas between. Case does not matter."
            value={form.fromLists}
            onChange={(event) => {
              change({ fromLists: event.target.value });
            }}
          />
          <Field
            label="To lists"
            placeholder="Any list"
            hint="Done, In progress… on every board that has them."
            value={form.toLists}
            onChange={(event) => {
              change({ toLists: event.target.value });
            }}
          />
        </div>
      )}

      {form.event === 'card.updated' && (
        <Choices
          label="Fields (none ticked is any change)"
          options={CARD_FIELDS.map((field) => ({ value: field, label: describeCardField(field) }))}
          chosen={form.fields}
          onToggle={(field) => {
            change({ fields: toggle(form.fields, field) });
          }}
        />
      )}
    </>
  );
}

function Choices<T extends string>({
  label,
  options,
  chosen,
  onToggle,
}: {
  readonly label: string;
  readonly options: readonly { readonly value: T; readonly label: string }[];
  readonly chosen: readonly T[] | null;
  readonly onToggle: (value: T) => void;
}): React.JSX.Element | null {
  if (options.length === 0) {
    return null;
  }

  return (
    <fieldset className={styles.choices}>
      <legend className={styles.choicesLabel}>{label}</legend>
      <div className={styles.choiceRow}>
        {options.map((option) => (
          <label key={option.value} className={styles.check}>
            <input
              type="checkbox"
              checked={chosen?.includes(option.value) ?? false}
              onChange={() => {
                onToggle(option.value);
              }}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * Whether the post is closed once everything in it is done. A webhook can post
 * in a forum post but not close it, so this waits for the webhook to be given a
 * bot, and says so rather than hiding.
 */
function ClosePost({
  form,
  hasBot,
  change,
}: FormPart & { readonly hasBot: boolean }): React.JSX.Element {
  return (
    <div>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={form.closePost}
          disabled={!hasBot}
          onChange={(event) => {
            change({ closePost: event.target.checked });
          }}
        />
        <span>Close the post when everything in it is done</span>
      </label>
      {!hasBot && (
        <p className={styles.hint}>
          A webhook can post in a forum post but not close it. Give this webhook a bot token first,
          from a bot with Manage Threads on the forum channel.
        </p>
      )}
    </div>
  );
}

/** The words, with the event's own shown until somebody writes different ones. */
function Template({
  form,
  kind,
  change,
}: FormPart & { readonly kind: WebhookKind }): React.JSX.Element {
  const id = useId();

  return (
    <div className={styles.form}>
      <label className={styles.templateLabel} htmlFor={id}>
        Words (empty for these)
      </label>
      <textarea
        id={id}
        className={styles.template}
        placeholder={defaultTemplate(form.event, kind)}
        value={form.template}
        maxLength={2000}
        onChange={(event) => {
          change({ template: event.target.value });
        }}
      />
      <ul className={styles.placeholders} aria-label="Placeholders">
        {PLACEHOLDERS.map((placeholder) => (
          <li key={placeholder.name}>
            <code title={placeholder.says}>{`{{${placeholder.name}}}`}</code>
          </li>
        ))}
      </ul>
    </div>
  );
}
