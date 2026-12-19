import { webhookRuleFiltersSchema, type WebhookRuleFilters } from '@lpm/shared';
import { describe, expect, it } from 'vitest';

import {
  buildBody,
  chooseTargets,
  describeHappening,
  ruleMatches,
  type CardHappening,
  type LinkedPost,
} from './card-happening.js';

const MAIN = '00000000-0000-4000-8000-00000000b001';
const SPRINT = '00000000-0000-4000-8000-00000000b002';
const BUG = '00000000-0000-4000-8000-00000000c001';
const TASK = '00000000-0000-4000-8000-00000000c002';

function happening(overrides: Partial<CardHappening> = {}): CardHappening {
  return {
    event: 'card.moved',
    occurredAt: new Date('2026-12-19T10:00:00.000Z'),
    project: { id: 'p', name: 'RimworldMods', slug: 'rimworldmods' },
    board: { id: MAIN, name: 'Quests' },
    boardCount: 22,
    card: {
      id: 'c',
      key: 'RWM-BUG-4',
      title: 'Quest giver vanishes',
      typeId: BUG,
      typeName: 'Bug',
      priority: null,
      url: 'https://lpm.example/p/rimworldmods/tasks?board=b&card=c',
      createdAt: new Date('2026-12-01T09:00:00.000Z'),
      closedAt: null,
      reporterName: null,
    },
    fromList: { id: 'l1', name: 'Backlog' },
    toList: { id: 'l2', name: 'In progress' },
    actorName: 'Jake Winters',
    changes: [],
    ...overrides,
  };
}

function filters(given: Partial<WebhookRuleFilters> = {}): WebhookRuleFilters {
  return webhookRuleFiltersSchema.parse(given);
}

describe('GIVEN a rule on a webhook', () => {
  describe('WHEN it names no filters', () => {
    it('THEN it is about every card the event happens to, and no other event', () => {
      expect(ruleMatches({ event: 'card.moved', filters: filters() }, happening())).toBe(true);
      expect(ruleMatches({ event: 'card.finished', filters: filters() }, happening())).toBe(false);
    });
  });

  describe('WHEN it names lists', () => {
    it('THEN it matches them by name on any board, ignoring case and spaces', () => {
      const rule = {
        event: 'card.moved' as const,
        filters: filters({ fromLists: [' backlog '], toLists: ['IN PROGRESS', 'Done'] }),
      };

      expect(ruleMatches(rule, happening())).toBe(true);
      expect(ruleMatches(rule, happening({ board: { id: SPRINT, name: 'Factions' } }))).toBe(true);
      expect(ruleMatches(rule, happening({ toList: { id: 'l3', name: 'Ready for review' } }))).toBe(
        false,
      );
    });
  });

  describe('WHEN it names boards and card types', () => {
    it('THEN a card on another board, or of another type, is not its business', () => {
      const rule = {
        event: 'card.moved' as const,
        filters: filters({ boardIds: [MAIN], cardTypeIds: [BUG] }),
      };

      expect(ruleMatches(rule, happening())).toBe(true);
      expect(ruleMatches(rule, happening({ board: { id: SPRINT, name: 'Factions' } }))).toBe(false);
      expect(ruleMatches(rule, happening({ card: { ...happening().card, typeId: TASK } }))).toBe(
        false,
      );
    });
  });

  describe('WHEN it names fields', () => {
    it('THEN an edit counts only when it changed one of them', () => {
      const rule = { event: 'card.updated' as const, filters: filters({ fields: ['priority'] }) };

      expect(
        ruleMatches(rule, happening({ event: 'card.updated', changes: ['title', 'priority'] })),
      ).toBe(true);
      expect(
        ruleMatches(rule, happening({ event: 'card.updated', changes: ['description'] })),
      ).toBe(false);
    });
  });
});

const DISCORD_POST: LinkedPost = {
  platform: 'discord',
  space: '1100000000000000001',
  channelId: null,
  threadId: '1200000000000000002',
  url: 'https://discord.com/channels/1100000000000000001/1200000000000000002',
};

const OTHER_SERVER_POST: LinkedPost = {
  ...DISCORD_POST,
  space: '1900000000000000009',
  url: 'https://discord.com/channels/1900000000000000009/1200000000000000002',
};

const SLACK_THREAD: LinkedPost = {
  platform: 'slack',
  space: 'northwind',
  channelId: 'C0123ABCD',
  threadId: '1712345678.123456',
  url: 'https://northwind.slack.com/archives/C0123ABCD/p1712345678123456',
};

describe('GIVEN where a rule sends', () => {
  const discord = { kind: 'discord' as const, guildId: DISCORD_POST.space, channelId: '13' };
  const posts = [DISCORD_POST, OTHER_SERVER_POST, SLACK_THREAD];

  it("THEN to the channel is the webhook's channel, whatever the card is linked to", () => {
    expect(chooseTargets('channel', discord, posts)).toEqual([{ kind: 'channel' }]);
  });

  it('THEN to posts is only the ones this webhook can reply in, and nothing when there are none', () => {
    expect(chooseTargets('posts', discord, posts)).toEqual([{ kind: 'post', post: DISCORD_POST }]);
    expect(chooseTargets('posts', discord, [SLACK_THREAD])).toEqual([]);
  });

  it('THEN posts or else the channel falls back to the channel when no post can be reached', () => {
    expect(chooseTargets('postsElseChannel', discord, [SLACK_THREAD])).toEqual([
      { kind: 'channel' },
    ]);
  });

  it('THEN a Slack webhook replies only in threads in its own channel, once it knows which', () => {
    const slack = { kind: 'slack' as const, guildId: null, channelId: 'C0123ABCD' };

    expect(chooseTargets('posts', slack, posts)).toEqual([{ kind: 'post', post: SLACK_THREAD }]);
    expect(chooseTargets('posts', { ...slack, channelId: 'C9999ZZZZ' }, posts)).toEqual([]);
    expect(chooseTargets('posts', { ...slack, channelId: null }, posts)).toEqual([]);
  });

  it('THEN a JSON webhook is sent every post', () => {
    const json = { kind: 'json' as const, guildId: null, channelId: null };

    expect(chooseTargets('posts', json, posts)).toHaveLength(3);
  });
});

describe('GIVEN a message to send', () => {
  const parts = [
    { title: 'Quest giver vanishes', boardName: 'Quests', done: true },
    { title: 'Reward is wrong', boardName: 'Quests', done: false },
  ];

  it('THEN Discord is sent the words with every mention switched off', () => {
    expect(
      buildBody({
        kind: 'discord',
        text: 'Done',
        happening: happening(),
        target: { kind: 'post', post: DISCORD_POST },
        parts,
      }),
    ).toEqual({ content: 'Done', allowed_mentions: { parse: [] } });
  });

  it('THEN Slack is sent the thread to reply in, and no previews', () => {
    expect(
      buildBody({
        kind: 'slack',
        text: 'Done',
        happening: happening(),
        target: { kind: 'post', post: SLACK_THREAD },
        parts,
      }),
    ).toEqual({
      text: 'Done',
      thread_ts: '1712345678.123456',
      unfurl_links: false,
      unfurl_media: false,
    });
  });

  it('THEN a JSON webhook is sent the whole happening, and the words beside it', () => {
    expect(
      buildBody({
        kind: 'json',
        text: 'Moved',
        happening: happening(),
        target: { kind: 'post', post: DISCORD_POST },
        parts,
      }),
    ).toEqual({
      event: 'card.moved',
      occurredAt: '2026-12-19T10:00:00.000Z',
      project: { id: 'p', name: 'RimworldMods', slug: 'rimworldmods' },
      board: { id: MAIN, name: 'Quests' },
      card: {
        id: 'c',
        key: 'RWM-BUG-4',
        title: 'Quest giver vanishes',
        type: 'Bug',
        priority: null,
        url: 'https://lpm.example/p/rimworldmods/tasks?board=b&card=c',
        createdAt: '2026-12-01T09:00:00.000Z',
        closedAt: null,
        reporter: null,
      },
      list: { from: { id: 'l1', name: 'Backlog' }, to: { id: 'l2', name: 'In progress' } },
      actor: { name: 'Jake Winters' },
      changes: [],
      post: { url: DISCORD_POST.url, platform: 'discord' },
      parts: {
        done: 1,
        total: 2,
        cards: [
          { title: 'Quest giver vanishes', board: 'Quests', done: true },
          { title: 'Reward is wrong', board: 'Quests', done: false },
        ],
      },
      text: 'Moved',
    });
  });

  it('THEN what a message can say names the board only when the project has more than one', () => {
    expect(describeHappening(happening(), null).board).toEqual({
      name: 'Quests',
      namesBoards: true,
    });
    expect(describeHappening(happening({ boardCount: 1 }), parts).board.namesBoards).toBe(false);
  });
});
