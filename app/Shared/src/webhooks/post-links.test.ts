import { describe, expect, it } from 'vitest';

import { postUrlSchema, readPostLink } from './post-links.js';
import { readWebhookAddress, webhookReachesPlatform } from './webhook-vocabulary.js';

const GUILD = '1100000000000000001';
const POST = '1200000000000000002';
const MESSAGE = '1300000000000000003';
const WEBHOOK = '1400000000000000004';
const TOKEN = 'tok3n_SECRET-'.repeat(6);
// Built from its parts so GitHub's secret scanning doesn't take it for a real one.
const SLACK_TOKEN = 'abcdefgh'.repeat(3);
const SLACK_WEBHOOK = `https://hooks.slack.com/services/T0123ABCD/B0123ABCD/${SLACK_TOKEN}`;

describe('GIVEN a link somebody pasted onto a card', () => {
  describe('WHEN it is a Discord forum post', () => {
    it('THEN it names the server and the post, written the one way', () => {
      expect(readPostLink(`https://discord.com/channels/${GUILD}/${POST}`)).toEqual({
        platform: 'discord',
        space: GUILD,
        channelId: null,
        threadId: POST,
        url: `https://discord.com/channels/${GUILD}/${POST}`,
      });
    });

    it('THEN the test builds, the old host, a missing scheme and a message id all name the same post', () => {
      for (const pasted of [
        `https://ptb.discord.com/channels/${GUILD}/${POST}`,
        `https://canary.discordapp.com/channels/${GUILD}/${POST}/${MESSAGE}`,
        `discord.com/channels/${GUILD}/${POST}`,
      ]) {
        expect(readPostLink(pasted)?.url).toBe(`https://discord.com/channels/${GUILD}/${POST}`);
      }
    });

    it('THEN anything else that looks like one is not', () => {
      for (const pasted of [
        `http://discord.com/channels/${GUILD}/${POST}`,
        `https://discord.example/channels/${GUILD}/${POST}`,
        `https://discord.com/channels/@me/${POST}`,
        `https://discord.com/channels/${GUILD}/${POST}/${MESSAGE}/extra`,
        `https://discord.com/servers/${GUILD}/${POST}`,
        'not a link at all',
      ]) {
        expect(readPostLink(pasted)).toBeNull();
      }
    });
  });

  describe('WHEN it is a Slack message', () => {
    it("THEN it names the channel, and the thread's ts with its dot put back", () => {
      expect(
        readPostLink('https://northwind.slack.com/archives/C0123ABCD/p1712345678123456'),
      ).toEqual({
        platform: 'slack',
        space: 'northwind',
        channelId: 'C0123ABCD',
        threadId: '1712345678.123456',
        url: 'https://northwind.slack.com/archives/C0123ABCD/p1712345678123456',
      });
    });

    it('THEN a link to a reply names the thread it is in, not the reply', () => {
      const link = readPostLink(
        'https://northwind.slack.com/archives/C0123ABCD/p1712345699000001?thread_ts=1712345678.123456&cid=C0123ABCD',
      );

      expect(link?.threadId).toBe('1712345678.123456');
      expect(link?.url).toBe('https://northwind.slack.com/archives/C0123ABCD/p1712345678123456');
    });

    it('THEN something on another host, or not a message, is not one', () => {
      for (const pasted of [
        'https://northwind.slack.example/archives/C0123ABCD/p1712345678123456',
        'https://northwind.slack.com/archives/c0123abcd/p1712345678123456',
        'https://northwind.slack.com/archives/C0123ABCD',
        'https://northwind.slack.com/archives/C0123ABCD/p17123456',
      ]) {
        expect(readPostLink(pasted)).toBeNull();
      }
    });
  });

  describe('WHEN it is checked as a command would check it', () => {
    it('THEN a link that is neither says where to copy the right one from', () => {
      const result = postUrlSchema.safeParse('https://example.com/forum/123');

      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.message).toMatch(/Copy Link.*Copy link/);
    });
  });
});

describe('GIVEN the address of a webhook', () => {
  it("THEN Discord's is rebuilt on Discord's own host, whichever host it was pasted on", () => {
    for (const pasted of [
      `https://discord.com/api/webhooks/${WEBHOOK}/${TOKEN}`,
      `https://discordapp.com/api/v10/webhooks/${WEBHOOK}/${TOKEN}`,
      `https://canary.discord.com/api/webhooks/${WEBHOOK}/${TOKEN}?wait=true`,
    ]) {
      expect(readWebhookAddress('discord', pasted)).toBe(
        `https://discord.com/api/webhooks/${WEBHOOK}/${TOKEN}`,
      );
    }

    expect(readWebhookAddress('discord', `https://discord.example/api/webhooks/1/abc`)).toBeNull();
    expect(readWebhookAddress('discord', `https://discord.com/api/webhooks/${WEBHOOK}`)).toBeNull();
  });

  it("THEN Slack's has to be one of its incoming webhooks", () => {
    expect(readWebhookAddress('slack', SLACK_WEBHOOK)).toBe(SLACK_WEBHOOK);
    expect(readWebhookAddress('slack', 'https://hooks.slack.com/workflows/T01/A01/1/abc')).toBe(
      null,
    );
    expect(
      readWebhookAddress('slack', 'https://hooks.slack.example/services/T0123ABCD/B0123ABCD/abc'),
    ).toBeNull();
  });

  it('THEN a JSON webhook can be anywhere that speaks HTTP, but never carry a password', () => {
    expect(readWebhookAddress('json', 'http://n8n.home:5678/webhook/lpm')).toBe(
      'http://n8n.home:5678/webhook/lpm',
    );
    expect(
      readWebhookAddress('json', 'https://hooks.zapier.com/hooks/catch/1/abc/'),
    ).not.toBeNull();
    expect(readWebhookAddress('json', 'ftp://files.home/drop')).toBeNull();
    expect(readWebhookAddress('json', 'https://jake:hunter2@n8n.home/webhook')).toBeNull();
    expect(readWebhookAddress('json', 'n8n.home/webhook')).toBeNull();
  });

  it('THEN each kind replies in the posts it can reach, and JSON is sent all of them', () => {
    expect(webhookReachesPlatform('discord', 'discord')).toBe(true);
    expect(webhookReachesPlatform('discord', 'slack')).toBe(false);
    expect(webhookReachesPlatform('slack', 'slack')).toBe(true);
    expect(webhookReachesPlatform('slack', 'discord')).toBe(false);
    expect(webhookReachesPlatform('json', 'discord')).toBe(true);
  });
});
