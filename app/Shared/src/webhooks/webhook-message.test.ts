import { describe, expect, it } from 'vitest';

import {
  MESSAGE_LIMIT,
  MOST_PARTS_NAMED,
  defaultTemplate,
  findUnknownPlaceholders,
  renderMessage,
  type MessageFacts,
  type PostPart,
} from './webhook-message.js';
import { webhookRuleInputSchema } from './webhook-rules.js';

const CARD_URL = 'https://lpm.example/p/saltmarsh/tasks?board=b&card=c';

function part(title: string, done: boolean, boardName = 'Bugs'): PostPart {
  return { title, boardName, done };
}

function facts(overrides: Partial<MessageFacts> = {}): MessageFacts {
  return {
    card: {
      key: 'SLTM-BUG-4',
      title: 'Gulls steal the bread',
      type: 'Bug',
      priority: 'high',
      url: CARD_URL,
      createdAt: '2026-12-03T10:00:00.000Z',
      reporter: 'Jake Winters',
    },
    board: { name: 'Bugs', namesBoards: false },
    list: { from: 'Backlog', to: 'Done' },
    actor: { name: 'Mira Member' },
    project: { name: 'Saltmarsh' },
    changes: [],
    parts: null,
    ...overrides,
  };
}

function finished(parts: readonly PostPart[] | null, namesBoards = false): string {
  return renderMessage({
    template: null,
    event: 'card.finished',
    kind: 'discord',
    facts: facts({ parts, board: { name: 'Bugs', namesBoards } }),
  });
}

describe('GIVEN a card that answers a post has been finished, told with the default words', () => {
  describe('WHEN it is the only card the post is about', () => {
    it("THEN the post is told it's all done", () => {
      expect(finished([part('Gulls steal the bread', true)])).toBe(
        "✅ **Done:** Gulls steal the bread\nThat's everything in this post done.",
      );
    });
  });

  describe('WHEN other parts of the post are still to do', () => {
    it('THEN it says how many are done and names what is left, with their boards', () => {
      expect(
        finished(
          [
            part('Gulls steal the bread', true),
            part('Bread respawns', false, 'QOL sprint'),
            part('Gull sounds', false),
          ],
          true,
        ),
      ).toBe(
        [
          '✅ **Done:** Gulls steal the bread (Bugs)',
          '1 of 3 parts of this post is done. Still to do:',
          '• Bread respawns (QOL sprint)',
          '• Gull sounds (Bugs)',
        ].join('\n'),
      );
    });

    it('THEN a project with one board is not told its name on every line', () => {
      expect(
        finished([part('Already done', true), part('Gulls', true), part('Gull sounds', false)]),
      ).toBe(
        [
          '✅ **Done:** Gulls steal the bread',
          '2 of 3 parts of this post are done. Still to do:',
          '• Gull sounds',
        ].join('\n'),
      );
    });
  });

  describe('WHEN it was the last part of several', () => {
    it('THEN it says the whole post is done', () => {
      expect(finished([part('One', true), part('Two', true), part('Three', true)])).toBe(
        '✅ **Done:** Gulls steal the bread\nThat was the last part: all 3 parts of this post are done.',
      );
    });
  });

  describe('WHEN it goes to a channel rather than a post', () => {
    it('THEN there are no parts to count, and their line is left out', () => {
      expect(finished(null)).toBe('✅ **Done:** Gulls steal the bread');
    });
  });

  describe('WHEN it closed in a list other than Done', () => {
    it('THEN it says the list it closed in, rather than calling it done', () => {
      const message = renderMessage({
        template: null,
        event: 'card.finished',
        kind: 'discord',
        facts: facts({ list: { from: null, to: 'Wont DO' } }),
      });

      expect(message).toBe('✅ **Wont DO:** Gulls steal the bread');
    });
  });

  describe('WHEN the post became a great many cards', () => {
    it('THEN ten are named and the rest are counted', () => {
      const left = Array.from({ length: 14 }, (_, index) =>
        part(`Part ${String(index + 1)}`, false),
      );
      const lines = finished([part('Gulls', true), ...left]).split('\n');

      expect(lines.filter((line) => line.startsWith('• '))).toHaveLength(MOST_PARTS_NAMED);
      expect(lines.at(-1)).toBe('…and 4 more');
    });

    it('THEN long titles are cut, and the message stays under what Discord takes', () => {
      const long = 'A very long title that goes on and on '.repeat(20);
      const message = renderMessage({
        template: null,
        event: 'card.finished',
        kind: 'discord',
        facts: facts({
          card: { ...facts().card, title: long },
          board: { name: 'B'.repeat(200), namesBoards: true },
          parts: [
            part(long, true),
            ...Array.from({ length: 40 }, () => part(long, false, 'C'.repeat(200))),
          ],
        }),
      });

      expect(message.length).toBeLessThanOrEqual(MESSAGE_LIMIT.discord);
      expect(message.split('\n').at(-1)).toMatch(/^…and \d+ more$/);
    });
  });
});

describe('GIVEN a title with formatting, a link, a ping or lines in it', () => {
  const title = '**Bold** _claim_ [here](https://x.example) <@123> @everyone & @here\n# Heading';

  it('THEN Discord shows it as written, on one line, and it cannot format or link anything', () => {
    const message = renderMessage({
      template: '{{card.title}}',
      event: 'card.created',
      kind: 'discord',
      facts: facts({ card: { ...facts().card, title } }),
    });

    expect(message).toBe(
      '\\*\\*Bold\\*\\* \\_claim\\_ \\[here\\](https://x.example) \\<@123\\> @everyone & @here # Heading',
    );
  });

  it('THEN Slack is sent &, < and > escaped, and no word it would ping a channel for', () => {
    const message = renderMessage({
      template: '{{card.title}}',
      event: 'card.created',
      kind: 'slack',
      facts: facts({ card: { ...facts().card, title } }),
    });

    expect(message).toBe(
      '**Bold** _claim_ [here](https://x.example) &lt;@123&gt; @\u200Beveryone &amp; @\u200Bhere # Heading',
    );
    expect(message).not.toMatch(/<!|@here|@channel|@everyone/);
  });
});

describe('GIVEN a template somebody wrote', () => {
  const template = [
    '{{card.link}} {{card.title}} ({{card.type}}, {{card.priority}}) moved {{list.from}} → {{list.to}}',
    'by {{actor.name}} in {{project.name}}, made {{card.createdAt}} by {{card.reporter}}',
    '{{card.url}}',
  ].join('\n');

  it('THEN Discord gets a masked link and a date each reader sees in their own time', () => {
    expect(renderMessage({ template, event: 'card.moved', kind: 'discord', facts: facts() })).toBe(
      [
        `[SLTM-BUG-4](${CARD_URL}) Gulls steal the bread (Bug, High) moved Backlog → Done`,
        'by Mira Member in Saltmarsh, made <t:1796292000:D> by Jake Winters',
        CARD_URL,
      ].join('\n'),
    );
  });

  it('THEN Slack gets its own link and date markup', () => {
    expect(renderMessage({ template, event: 'card.moved', kind: 'slack', facts: facts() })).toBe(
      [
        `<${CARD_URL}|SLTM-BUG-4> Gulls steal the bread (Bug, High) moved Backlog → Done`,
        'by Mira Member in Saltmarsh, made <!date^1796292000^{date_short_pretty}|2026-12-03> by Jake Winters',
        CARD_URL,
      ].join('\n'),
    );
  });

  it('THEN a JSON webhook gets plain words', () => {
    expect(renderMessage({ template, event: 'card.moved', kind: 'json', facts: facts() })).toBe(
      [
        `SLTM-BUG-4 (${CARD_URL}) Gulls steal the bread (Bug, High) moved Backlog → Done`,
        'by Mira Member in Saltmarsh, made 2026-12-03 by Jake Winters',
        CARD_URL,
      ].join('\n'),
    );
  });

  it('THEN a server that does not know its own address names the card without a link', () => {
    expect(
      renderMessage({
        template: '{{card.link}}{{card.url}}',
        event: 'card.moved',
        kind: 'discord',
        facts: facts({ card: { ...facts().card, url: null } }),
      }),
    ).toBe('SLTM-BUG-4');
  });

  it('THEN what an edit changed is said in a row', () => {
    const changed = (changes: string[]) =>
      renderMessage({
        template: null,
        event: 'card.updated',
        kind: 'json',
        facts: facts({ changes }),
      });

    expect(changed(['priority'])).toMatch(/changed the priority$/);
    expect(changed(['title', 'dueOn', 'cardTypeId'])).toMatch(
      /changed the title, due date and type$/,
    );
  });

  it('THEN a placeholder that is not one is found before it is saved', () => {
    expect(findUnknownPlaceholders('{{card.title}} {{card.titel}} {{ nope }}')).toEqual([
      'card.titel',
      'nope',
    ]);

    const rule = webhookRuleInputSchema.safeParse({
      event: 'card.finished',
      template: 'Done: {{card.titel}}',
    });

    expect(rule.success).toBe(false);
    expect(rule.error?.issues[0]?.message).toBe('{{card.titel}} is not a placeholder.');
  });
});

describe('GIVEN the default words for each platform', () => {
  it("THEN Slack's bold is a single star, and a JSON webhook's text has none", () => {
    expect(defaultTemplate('card.finished', 'discord')).toContain('**{{list.to}}:**');
    expect(defaultTemplate('card.finished', 'slack')).toContain('*{{list.to}}:*');
    expect(defaultTemplate('card.finished', 'json')).toContain('✅ {{list.to}}:');
  });
});

describe('GIVEN a rule', () => {
  it('THEN one line is enough: the event, and the rest has defaults', () => {
    expect(webhookRuleInputSchema.parse({ event: 'card.finished', target: 'posts' })).toEqual({
      event: 'card.finished',
      filters: { boardIds: null, cardTypeIds: null, fromLists: null, toLists: null, fields: null },
      target: 'posts',
      template: null,
      enabled: true,
    });
  });

  it('THEN a filter that means nothing for its event is refused rather than ignored', () => {
    const result = webhookRuleInputSchema.safeParse({
      event: 'card.finished',
      filters: { fromLists: ['Backlog'], fields: ['title'] },
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual([
      'filters.fromLists',
      'filters.fields',
    ]);
  });

  it('THEN a rule about a card closing can name the lists it closes in', () => {
    const rule = webhookRuleInputSchema.parse({
      event: 'card.finished',
      filters: { toLists: ['Done'] },
    });

    expect(rule.filters.toLists).toEqual(['Done']);
  });

  it('THEN a rule about a card being made cannot name lists', () => {
    const result = webhookRuleInputSchema.safeParse({
      event: 'card.created',
      filters: { toLists: ['Backlog'] },
    });

    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['filters.toLists']);
  });
});
