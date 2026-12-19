import { describe, expect, it } from 'vitest';

import { linkDiscordPostCommand } from '../board/commands/activity-commands.js';
import { connectDiscordCommand } from './commands/discord-commands.js';
import { readDiscordPost, readDiscordWebhook } from './discord-vocabulary.js';

const GUILD = '1100000000000000001';
const THREAD = '1200000000000000002';
const MESSAGE = '1300000000000000003';
const WEBHOOK = '1400000000000000004';
const TOKEN = 'aB3_dE-fG'.repeat(7);
const CARD_ID = '018f0000-0000-7000-8000-000000000000';

describe('GIVEN a link somebody copied from a Discord post', () => {
  describe('WHEN it is the post itself', () => {
    it('THEN it names the server and the post', () => {
      expect(readDiscordPost(`https://discord.com/channels/${GUILD}/${THREAD}`)).toEqual({
        guildId: GUILD,
        threadId: THREAD,
        url: `https://discord.com/channels/${GUILD}/${THREAD}`,
      });
    });
  });

  describe('WHEN it came from another build of the app, or is an old link', () => {
    it('THEN it names the same post, written the one way', () => {
      for (const host of [
        'ptb.discord.com',
        'canary.discord.com',
        'discordapp.com',
        'canary.discordapp.com',
      ]) {
        expect(readDiscordPost(`https://${host}/channels/${GUILD}/${THREAD}`)?.url).toBe(
          `https://discord.com/channels/${GUILD}/${THREAD}`,
        );
      }
    });
  });

  describe('WHEN it is a link to one message in the post', () => {
    it('THEN the message is let go and the post is what it names', () => {
      expect(readDiscordPost(`https://discord.com/channels/${GUILD}/${THREAD}/${MESSAGE}`)).toEqual(
        {
          guildId: GUILD,
          threadId: THREAD,
          url: `https://discord.com/channels/${GUILD}/${THREAD}`,
        },
      );
    });
  });

  describe('WHEN it was pasted without its https, or with a slash on the end', () => {
    it('THEN it is still read', () => {
      expect(readDiscordPost(`discord.com/channels/${GUILD}/${THREAD}`)?.threadId).toBe(THREAD);
      expect(
        readDiscordPost(`  https://discord.com/channels/${GUILD}/${THREAD}/  `)?.threadId,
      ).toBe(THREAD);
    });
  });

  describe('WHEN it is not a post', () => {
    it('THEN nothing is read out of it', () => {
      for (const wrong of [
        '',
        'not a link',
        `https://discord.com/channels/${GUILD}`,
        `https://discord.com/channels/@me/${THREAD}`,
        `https://discord.com/channels/${GUILD}/general`,
        `https://discord.com/channels/${GUILD}/${THREAD}/${MESSAGE}/more`,
        `https://discord.evil.example/channels/${GUILD}/${THREAD}`,
        `https://discord.com.evil.example/channels/${GUILD}/${THREAD}`,
        `http://discord.com/channels/${GUILD}/${THREAD}`,
        `https://discord.com/servers/${GUILD}/${THREAD}`,
      ]) {
        expect(readDiscordPost(wrong)).toBeNull();
      }
    });

    it('THEN linking a card to it is refused with what to paste instead', () => {
      const result = linkDiscordPostCommand.inputSchema.safeParse({
        cardId: CARD_ID,
        url: 'https://example.com/a-post',
      });

      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.message).toMatch(/Copy Link/);
    });
  });
});

describe("GIVEN a Discord webhook's URL", () => {
  describe('WHEN it is the address Discord gave', () => {
    it('THEN its id and token are read out of it', () => {
      expect(readDiscordWebhook(`https://discord.com/api/webhooks/${WEBHOOK}/${TOKEN}`)).toEqual({
        webhookId: WEBHOOK,
        token: TOKEN,
      });
    });

    it('THEN a versioned address, an old host or a query on the end reads the same', () => {
      for (const address of [
        `https://discord.com/api/v10/webhooks/${WEBHOOK}/${TOKEN}`,
        `https://discordapp.com/api/webhooks/${WEBHOOK}/${TOKEN}`,
        `https://canary.discord.com/api/webhooks/${WEBHOOK}/${TOKEN}?thread_id=${THREAD}`,
      ]) {
        expect(readDiscordWebhook(address)).toEqual({ webhookId: WEBHOOK, token: TOKEN });
      }
    });
  });

  describe('WHEN it is not one', () => {
    it('THEN nothing is read out of it', () => {
      for (const wrong of [
        '',
        `https://discord.com/api/webhooks/${WEBHOOK}`,
        `https://discord.com/api/webhooks/${WEBHOOK}/short`,
        `https://discord.com/api/webhooks/${WEBHOOK}/${TOKEN}/slack`,
        `https://discord.com/webhooks/${WEBHOOK}/${TOKEN}`,
        `https://hooks.example.com/api/webhooks/${WEBHOOK}/${TOKEN}`,
        `https://discord.com/channels/${GUILD}/${THREAD}`,
      ]) {
        expect(readDiscordWebhook(wrong)).toBeNull();
      }
    });

    it('THEN connecting it is refused, saying where the real one is', () => {
      const result = connectDiscordCommand.inputSchema.safeParse({
        projectId: CARD_ID,
        webhookUrl: 'https://example.com/hook',
      });

      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.message).toMatch(/Integrations/);
    });
  });
});
