import {
  canClosePosts,
  renderMessage,
  type CardField,
  type MessageFacts,
  type WebhookEvent,
  type WebhookKind,
  type WebhookRuleInput,
  type WebhookRuleView,
  type WebhookTarget,
} from '@lpm/shared';

/**
 * A webhook rule as its editor holds it: lists of names as the text somebody
 * types, and "every board" as no choice at all.
 */
export interface RuleForm {
  readonly event: WebhookEvent;
  readonly target: WebhookTarget;
  /** Null for every board; otherwise the ones chosen. */
  readonly boardIds: readonly string[] | null;
  readonly cardTypeIds: readonly string[] | null;
  /** List names, separated by commas, as typed. */
  readonly fromLists: string;
  readonly toLists: string;
  readonly fields: readonly CardField[] | null;
  /** Empty for the event's own words. */
  readonly template: string;
  readonly enabled: boolean;
  /** Whether a Discord forum post is closed once everything in it is done. */
  readonly closePost: boolean;
}

/** What a new rule starts as: the one most people want, a finished card's posts told. */
export function emptyRuleForm(): RuleForm {
  return {
    event: 'card.finished',
    target: 'posts',
    boardIds: null,
    cardTypeIds: null,
    fromLists: '',
    toLists: '',
    fields: null,
    template: '',
    enabled: true,
    closePost: false,
  };
}

export function ruleFormFrom(rule: WebhookRuleView): RuleForm {
  return {
    event: rule.event,
    target: rule.target,
    boardIds: rule.filters.boardIds,
    cardTypeIds: rule.filters.cardTypeIds,
    fromLists: (rule.filters.fromLists ?? []).join(', '),
    toLists: (rule.filters.toLists ?? []).join(', '),
    fields: rule.filters.fields,
    template: rule.template ?? '',
    enabled: rule.enabled,
    closePost: rule.closePost,
  };
}

/**
 * The rule the server is sent.
 *
 * Only the filters the event has: a list filter on anything but a move, or a
 * field filter on anything but an edit, is refused rather than ignored, so one
 * left over from changing the event is dropped here, and so is closing posts
 * left over from a rule that no longer tells a finished card's posts. An empty
 * choice is no filter, and a template of nothing but spaces is the event's own
 * words.
 */
export function toRuleInput(form: RuleForm): WebhookRuleInput {
  const isMove = form.event === 'card.moved';

  return {
    event: form.event,
    target: form.target,
    filters: {
      boardIds: chosen(form.boardIds),
      cardTypeIds: chosen(form.cardTypeIds),
      fromLists: isMove ? splitNames(form.fromLists) : null,
      toLists: isMove ? splitNames(form.toLists) : null,
      fields: form.event === 'card.updated' ? chosen(form.fields) : null,
    },
    template: form.template.trim() === '' ? null : form.template,
    enabled: form.enabled,
    closePost: form.closePost && canClosePosts(form),
  };
}

function chosen<T>(values: readonly T[] | null): T[] | null {
  return values === null || values.length === 0 ? null : [...values];
}

/** `Backlog, In progress` as two names; nothing at all as no filter. */
export function splitNames(text: string): string[] | null {
  const names = text
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '');

  return names.length === 0 ? null : [...new Set(names)];
}

/** Adds a value to a choice, or takes it out. A choice emptied is every value again. */
export function toggle<T>(values: readonly T[] | null, value: T): T[] | null {
  const current = values ?? [];
  const next = current.includes(value)
    ? current.filter((candidate) => candidate !== value)
    : [...current, value];

  return next.length === 0 ? null : next;
}

/** Where a finished card is, for the words a preview shows. */
const LIST_FOR_EVENT: Readonly<Record<WebhookEvent, string>> = {
  'card.created': 'Backlog',
  'card.moved': 'In progress',
  'card.finished': 'Done',
  'card.updated': 'In progress',
};

/**
 * A made-up card the editor shows the rule's words about, so what the
 * template will say is seen before anything is ever sent.
 */
export function sampleFacts(request: {
  readonly event: WebhookEvent;
  readonly target: WebhookTarget;
  readonly projectName: string;
  readonly cardUrl: string;
}): MessageFacts {
  const { event, target } = request;

  return {
    card: {
      key: 'SLTM-TASK-12',
      title: 'Gulls steal the bread',
      type: 'Task',
      priority: 'high',
      url: request.cardUrl,
      createdAt: '2026-12-03T10:00:00.000Z',
      reporter: 'Jake Winters',
    },
    board: { name: 'Main', namesBoards: false },
    list: { from: event === 'card.moved' ? 'Backlog' : null, to: LIST_FOR_EVENT[event] },
    actor: { name: 'Jake Winters' },
    project: { name: request.projectName },
    changes: event === 'card.updated' ? ['priority', 'dueOn'] : [],
    // A post's parts are only counted when the message goes to a post.
    parts:
      target === 'channel'
        ? null
        : [
            { title: 'Gulls steal the bread', boardName: 'Main', done: true },
            { title: 'Bread respawns', boardName: 'Main', done: false },
          ],
  };
}

/** What a rule would say about the sample card. */
export function previewRule(
  form: RuleForm,
  context: { readonly kind: WebhookKind; readonly projectName: string; readonly cardUrl: string },
): string {
  return renderMessage({
    template: form.template.trim() === '' ? null : form.template,
    event: form.event,
    kind: context.kind,
    facts: sampleFacts({ event: form.event, target: form.target, ...context }),
  });
}
