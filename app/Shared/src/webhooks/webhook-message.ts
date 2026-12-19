import type { WebhookEvent, WebhookKind } from './webhook-vocabulary.js';
import { describeCardField } from './webhook-vocabulary.js';

/**
 * The words a webhook sends, from a template and what happened.
 *
 * Here rather than on the server so the settings screen previews a template
 * with the same function the worker sends it with: a preview written twice is
 * a preview that one day says something the message does not.
 *
 * A template is text with placeholders in double braces, `{{card.title}}`. What
 * a person wrote goes as it is, in the platform's own markup; what a card says
 * goes in escaped, because a title is whatever somebody typed and nothing typed
 * into a title should bold a channel, open a link or wake a whole server.
 */

/** One card a post is about, as a message names it. */
export interface PostPart {
  readonly title: string;
  readonly boardName: string;
  readonly done: boolean;
}

/** What happened, as a message can say it. Values are as stored, unescaped. */
export interface MessageFacts {
  readonly card: {
    readonly key: string;
    readonly title: string;
    readonly type: string;
    readonly priority: string | null;
    /** The card in LPM, or null on a server that does not know its own address. */
    readonly url: string | null;
    readonly createdAt: string;
    readonly reporter: string | null;
  };
  readonly board: {
    readonly name: string;
    /** Whether the project uses more than one board, so naming one tells the reader something. */
    readonly namesBoards: boolean;
  };
  readonly list: { readonly from: string | null; readonly to: string | null };
  readonly actor: { readonly name: string };
  readonly project: { readonly name: string };
  /** The fields an edit changed, as `board.cardUpdated` names them. */
  readonly changes: readonly string[];
  /**
   * Every card the post this goes to is about, this one included, in the order
   * the boards show them. Null when it goes to a channel rather than a post.
   */
  readonly parts: readonly PostPart[] | null;
}

/** Every placeholder a template can use, and what it becomes. */
export const PLACEHOLDERS = [
  { name: 'card.key', says: 'The card’s key, such as LPM-TASK-4.' },
  { name: 'card.title', says: 'The card’s title.' },
  { name: 'card.type', says: 'The card’s type, such as Bug.' },
  { name: 'card.priority', says: 'The card’s priority, or nothing.' },
  { name: 'card.url', says: 'The card’s address in LPM.' },
  { name: 'card.link', says: 'The card’s key, as a link to it in LPM.' },
  {
    name: 'card.createdAt',
    says: 'When the card was made, in the reader’s own time where the platform can show it.',
  },
  { name: 'card.reporter', says: 'Who reported the card, or nothing.' },
  { name: 'board.name', says: 'The board the card is on.' },
  {
    name: 'board.tag',
    says: 'The board’s name in brackets, only when the project uses more than one board.',
  },
  { name: 'list.from', says: 'The list a card moved from.' },
  { name: 'list.to', says: 'The list a card moved to, or was made in.' },
  { name: 'actor.name', says: 'Who did it.' },
  { name: 'project.name', says: 'The project’s name.' },
  { name: 'changes', says: 'What an edit changed, such as “title and priority”.' },
  {
    name: 'parts.summary',
    says: 'In a post: how many of the cards it is about are done, and what is still to do.',
  },
  { name: 'parts.left', says: 'In a post: the cards still to do, one a line.' },
  { name: 'parts.done', says: 'In a post: how many of its cards are done.' },
  { name: 'parts.total', says: 'In a post: how many cards it is about.' },
] as const;

export type PlaceholderName = (typeof PLACEHOLDERS)[number]['name'];

const PLACEHOLDER_NAMES: ReadonlySet<string> = new Set(PLACEHOLDERS.map(({ name }) => name));

const PLACEHOLDER = /\{\{\s*([A-Za-z.]+)\s*\}\}/g;

/**
 * The most a message is allowed to be.
 *
 * Discord refuses anything over 2,000 characters and Slack starts splitting
 * past 4,000, so each stays well under: a message refused for its length is a
 * message that never arrives.
 */
export const MESSAGE_LIMIT: Readonly<Record<WebhookKind, number>> = {
  discord: 1_900,
  slack: 3_900,
  json: 3_900,
};

/** How many cards still to do are named before the rest are counted. */
export const MOST_PARTS_NAMED = 10;

const LONGEST_TITLE = 150;
const LONGEST_NAME = 60;

/** The placeholders in a template that are not ones, so a typo is refused when it is saved. */
export function findUnknownPlaceholders(template: string): string[] {
  return [...template.matchAll(PLACEHOLDER)]
    .map((match) => match[1] ?? '')
    .filter((name) => !PLACEHOLDER_NAMES.has(name));
}

const DEFAULT_TEMPLATES: Readonly<Record<WebhookEvent, string>> = {
  'card.created': '🆕 **New card:** {{card.link}} {{card.title}}{{board.tag}}, in {{list.to}}',
  'card.moved':
    '➡️ {{card.link}} {{card.title}}{{board.tag}}: {{list.from}} → **{{list.to}}**, by {{actor.name}}',
  'card.finished': '✅ **Done:** {{card.title}}{{board.tag}}\n{{parts.summary}}',
  'card.updated':
    '✏️ {{card.link}} {{card.title}}{{board.tag}}: {{actor.name}} changed the {{changes}}',
};

/**
 * What a rule says when nobody has written it anything.
 *
 * Written once with Discord's `**bold**` and turned into each platform's own:
 * Slack's is a single star, and a JSON webhook's text has none.
 */
export function defaultTemplate(event: WebhookEvent, kind: WebhookKind): string {
  const template = DEFAULT_TEMPLATES[event];

  if (kind === 'slack') {
    return template.replace(/\*\*/g, '*');
  }

  return kind === 'json' ? template.replace(/\*\*/g, '') : template;
}

export interface MessageRequest {
  /** The rule's own template, or null for the event's default. */
  readonly template: string | null;
  readonly event: WebhookEvent;
  readonly kind: WebhookKind;
  readonly facts: MessageFacts;
}

/**
 * The message, in the platform's markup, and never longer than it will take.
 *
 * A line that was only placeholders and came out empty is left out, so
 * `{{parts.summary}}` on a line of its own costs nothing in a channel, where
 * there is no post to count parts of. When the message would be too long the
 * list of what is left is shortened first, and only then is the end cut off.
 */
export function renderMessage(request: MessageRequest): string {
  const template = request.template ?? defaultTemplate(request.event, request.kind);
  const limit = MESSAGE_LIMIT[request.kind];
  const left = request.facts.parts?.filter((part) => !part.done).length ?? 0;

  for (let named = Math.min(left, MOST_PARTS_NAMED); named >= 0; named -= 1) {
    const text = fill(template, formatValues(request, named));

    if (text.length <= limit || named === 0) {
      return clip(text, limit);
    }
  }

  return '';
}

function fill(template: string, values: Readonly<Record<string, string>>): string {
  return template
    .split('\n')
    .flatMap((line) => {
      const hadPlaceholder = /\{\{[^}]*\}\}/.test(line);
      const filled = line.replace(PLACEHOLDER, (whole, name: string) => values[name] ?? whole);

      return hadPlaceholder && filled.trim() === '' ? [] : [filled];
    })
    .join('\n')
    .trim();
}

function formatValues(request: MessageRequest, named: number): Record<string, string> {
  const { kind, facts } = request;
  const { card, board } = facts;
  const key = escape(kind, card.key);

  return {
    'card.key': key,
    'card.title': oneLine(kind, card.title, LONGEST_TITLE),
    'card.type': oneLine(kind, card.type, LONGEST_NAME),
    'card.priority': card.priority === null ? '' : oneLine(kind, capitalise(card.priority), 20),
    'card.url': card.url ?? '',
    'card.link': card.url === null ? key : link(kind, card.url, key),
    'card.createdAt': date(kind, card.createdAt),
    'card.reporter': card.reporter === null ? '' : oneLine(kind, card.reporter, LONGEST_NAME),
    'board.name': oneLine(kind, board.name, LONGEST_NAME),
    'board.tag': board.namesBoards ? ` (${oneLine(kind, board.name, LONGEST_NAME)})` : '',
    'list.from': facts.list.from === null ? '' : oneLine(kind, facts.list.from, LONGEST_NAME),
    'list.to': facts.list.to === null ? '' : oneLine(kind, facts.list.to, LONGEST_NAME),
    'actor.name': oneLine(kind, facts.actor.name, LONGEST_NAME),
    'project.name': oneLine(kind, facts.project.name, LONGEST_NAME),
    changes: sayInARow(facts.changes.map(describeCardField)),
    ...formatParts(kind, facts, named),
  };
}

/**
 * How a post's cards stand, in four placeholders.
 *
 * The summary is the sentence somebody who asked for something wants: what is
 * done, what is not, or that it is all done. Every card is counted, on every
 * board, so a request that became three cards is told about three.
 */
function formatParts(
  kind: WebhookKind,
  facts: MessageFacts,
  named: number,
): Record<string, string> {
  const { parts } = facts;

  if (parts === null) {
    return { 'parts.summary': '', 'parts.left': '', 'parts.done': '', 'parts.total': '' };
  }

  const name = (part: PostPart) => namePart(kind, part, facts.board.namesBoards);
  const total = Math.max(parts.length, 1);
  const stillToDo = parts.filter((part) => !part.done);
  const done = total - stillToDo.length;
  const listed = stillToDo.slice(0, named).map((part) => `• ${name(part)}`);
  const unnamed = stillToDo.length - listed.length;
  const left = [...listed, ...(unnamed > 0 ? [`…and ${String(unnamed)} more`] : [])].join('\n');

  return {
    'parts.summary': summarise({ done, total, left }),
    'parts.left': left,
    'parts.done': String(done),
    'parts.total': String(total),
  };
}

/**
 * Whether everything a post asked for is done, which is when a message says so
 * and when a rule that closes posts closes it: the one judgement, so the post
 * closes exactly when its message says it is all done.
 */
export function isEveryPartDone(parts: readonly PostPart[]): boolean {
  return parts.every((part) => part.done);
}

function summarise({ done, total, left }: { done: number; total: number; left: string }): string {
  if (done === total) {
    return total === 1
      ? "That's everything in this post done."
      : `That was the last part: all ${String(total)} parts of this post are done.`;
  }

  const verb = done === 1 ? 'is' : 'are';

  return `${String(done)} of ${String(total)} parts of this post ${verb} done. Still to do:\n${left}`;
}

function namePart(kind: WebhookKind, part: PostPart, namesBoards: boolean): string {
  const title = oneLine(kind, part.title, LONGEST_TITLE);

  return namesBoards ? `${title} (${oneLine(kind, part.boardName, LONGEST_NAME)})` : title;
}

/** Characters Discord reads as formatting or a link, which a title should never be. */
const DISCORD_MARKDOWN = /[\\*_~`|<>[\]]/g;

/** The words Slack would ping a whole channel for, if it read them as a ping. */
const SLACK_PINGS = /@(channel|here|everyone)\b/gi;

/** Text written as it is, so the platform shows it rather than acting on it. */
function escape(kind: WebhookKind, text: string): string {
  if (kind === 'discord') {
    return text.replace(DISCORD_MARKDOWN, '\\$&');
  }

  if (kind === 'slack') {
    // `&`, `<` and `>` are the three Slack asks to be escaped, and with `<`
    // gone no `<!here>` can be made. A zero-width space after the `@` keeps a
    // plain `@here` from being read as one by a workspace that would.
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(SLACK_PINGS, '@\u200B$1');
  }

  return text;
}

/** Text held to one line and a length, then escaped. */
function oneLine(kind: WebhookKind, text: string, longest: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();

  return escape(kind, flat.length > longest ? `${flat.slice(0, longest - 1).trimEnd()}…` : flat);
}

/** A link, in the platform's own form. The text is escaped already. */
function link(kind: WebhookKind, url: string, text: string): string {
  if (kind === 'discord') {
    return `[${text}](${url})`;
  }

  if (kind === 'slack') {
    return `<${url}|${text}>`;
  }

  return `${text} (${url})`;
}

/**
 * A date, shown in the reader's own time where the platform can do that.
 *
 * Discord and Slack both have markup for a moment that each reader sees in
 * their own zone and language. A JSON webhook's text gets the plain date.
 */
function date(kind: WebhookKind, iso: string): string {
  const when = new Date(iso);

  if (Number.isNaN(when.getTime())) {
    return '';
  }

  const seconds = Math.floor(when.getTime() / 1000);
  const day = when.toISOString().slice(0, 10);

  if (kind === 'discord') {
    return `<t:${String(seconds)}:D>`;
  }

  return kind === 'slack' ? `<!date^${String(seconds)}^{date_short_pretty}|${day}>` : day;
}

/** "title", "title and priority", "title, priority and due date". */
function sayInARow(words: readonly string[]): string {
  if (words.length <= 1) {
    return words[0] ?? '';
  }

  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1] ?? ''}`;
}

function capitalise(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function clip(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text;
}
