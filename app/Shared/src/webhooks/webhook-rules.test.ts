import { describe, expect, it } from 'vitest';

import { createWebhookCommand, updateWebhookCommand } from './webhook-commands.js';
import { webhookRuleInputSchema } from './webhook-rules.js';

const PROJECT = '018f8888-0000-7000-8000-000000000001';
const WEBHOOK = '018f8888-0000-7000-8000-000000000002';
const DISCORD_URL = `https://discord.com/api/webhooks/1400000000000000004/${'tok3n_SECRET-'.repeat(6)}`;
// Built from parts, and nothing like a real one: three parts with dots between.
const BOT_TOKEN = ['test-bot', 'not-real', 'x'.repeat(30)].join('.');

describe('GIVEN a rule that closes the posts it tells', () => {
  describe('WHEN it is read', () => {
    it('THEN a rule tells nothing to close unless it says so', () => {
      expect(webhookRuleInputSchema.parse({ event: 'card.finished' }).closePost).toBe(false);
    });

    it("THEN a finished card's posts can be closed, or its posts else the channel", () => {
      for (const target of ['posts', 'postsElseChannel']) {
        expect(
          webhookRuleInputSchema.safeParse({ event: 'card.finished', target, closePost: true })
            .success,
        ).toBe(true);
      }
    });

    it('THEN a rule for anything else, or only for the channel, is refused on closePost', () => {
      for (const rule of [
        { event: 'card.moved', target: 'posts', closePost: true },
        { event: 'card.finished', target: 'channel', closePost: true },
      ]) {
        const parsed = webhookRuleInputSchema.safeParse(rule);

        expect(parsed.success).toBe(false);
        expect(parsed.error?.issues[0]?.path).toEqual(['closePost']);
      }
    });
  });
});

describe('GIVEN a webhook given a bot token', () => {
  describe('WHEN it is made or changed', () => {
    it('THEN a Discord webhook takes one, trimmed', () => {
      const parsed = createWebhookCommand.inputSchema.parse({
        commandId: WEBHOOK,
        projectId: PROJECT,
        name: 'Forum',
        kind: 'discord',
        url: DISCORD_URL,
        botToken: `  ${BOT_TOKEN} `,
      });

      expect(parsed.botToken).toBe(BOT_TOKEN);
    });

    it('THEN no other kind of webhook does', () => {
      const parsed = createWebhookCommand.inputSchema.safeParse({
        commandId: WEBHOOK,
        projectId: PROJECT,
        name: 'Hooks',
        kind: 'json',
        url: 'https://hooks.example.test/lpm',
        botToken: BOT_TOKEN,
      });

      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues[0]?.path).toEqual(['botToken']);
    });

    it('THEN something that is not a token is refused with where to find one', () => {
      const parsed = updateWebhookCommand.inputSchema.safeParse({
        commandId: WEBHOOK,
        webhookId: WEBHOOK,
        botToken: 'Bot hunter2',
      });

      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues[0]?.message).toMatch(/Developer Portal/);
    });

    it('THEN null takes it away, and leaving it out leaves it', () => {
      expect(
        updateWebhookCommand.inputSchema.parse({
          commandId: WEBHOOK,
          webhookId: WEBHOOK,
          botToken: null,
        }).botToken,
      ).toBeNull();
      expect(
        updateWebhookCommand.inputSchema.parse({ commandId: WEBHOOK, webhookId: WEBHOOK }).botToken,
      ).toBeUndefined();
    });
  });
});
