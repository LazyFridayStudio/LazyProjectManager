import { webhookRuleInputSchema } from '@lpm/shared';
import { describe, expect, it } from 'vitest';

import {
  emptyRuleForm,
  previewRule,
  ruleFormFrom,
  splitNames,
  toggle,
  toRuleInput,
  type RuleForm,
} from './webhook-rule-form.js';

const CONTEXT = {
  kind: 'discord',
  projectName: 'Saltmarsh',
  cardUrl: 'https://lpm.test/c',
} as const;

describe('GIVEN a webhook rule being written in its editor', () => {
  describe('WHEN it is sent', () => {
    it('THEN a new one is a finished card telling its posts, in the usual words', () => {
      expect(toRuleInput(emptyRuleForm())).toEqual({
        event: 'card.finished',
        target: 'posts',
        filters: {
          boardIds: null,
          cardTypeIds: null,
          fromLists: null,
          toLists: null,
          fields: null,
        },
        template: null,
        enabled: true,
        closePost: false,
      });
    });

    it("THEN closing posts goes only on a rule that tells a finished card's posts", () => {
      const closing: RuleForm = { ...emptyRuleForm(), closePost: true };

      expect(toRuleInput(closing).closePost).toBe(true);
      expect(toRuleInput({ ...closing, target: 'postsElseChannel' }).closePost).toBe(true);

      // Left over from before the event or target changed, and dropped rather
      // than refused by the server.
      for (const leftOver of [
        { ...closing, target: 'channel' as const },
        { ...closing, event: 'card.moved' as const },
      ]) {
        const rule = toRuleInput(leftOver);

        expect(rule.closePost).toBe(false);
        expect(webhookRuleInputSchema.safeParse(rule).success).toBe(true);
      }
    });

    it('THEN only the filters its event has go, so a leftover is not refused by the server', () => {
      const form: RuleForm = {
        ...emptyRuleForm(),
        event: 'card.created',
        fromLists: 'Backlog',
        fields: ['title'],
        template: '   ',
      };

      const rule = toRuleInput(form);

      expect(rule.filters).toMatchObject({ fromLists: null, fields: null });
      expect(rule.template).toBeNull();
      expect(webhookRuleInputSchema.safeParse(rule).success).toBe(true);
    });

    it('THEN list names typed with commas are names, trimmed and once each', () => {
      expect(splitNames(' Backlog, In progress ,,Backlog')).toEqual(['Backlog', 'In progress']);
      expect(splitNames('  ')).toBeNull();
    });

    it('THEN a choice emptied is every value again', () => {
      expect(toggle(null, 'a')).toEqual(['a']);
      expect(toggle(['a'], 'a')).toBeNull();
    });

    it('THEN a saved rule reads back into the editor as it was written', () => {
      const form = ruleFormFrom({
        id: '018f8888-0000-7000-8000-000000000001',
        event: 'card.moved',
        filters: {
          boardIds: null,
          cardTypeIds: null,
          fromLists: ['Backlog'],
          toLists: ['Done', 'Shipped'],
          fields: null,
        },
        target: 'channel',
        template: '{{card.key}} moved',
        enabled: false,
        closePost: false,
      });

      expect(form).toMatchObject({
        fromLists: 'Backlog',
        toLists: 'Done, Shipped',
        enabled: false,
      });
      expect(toRuleInput(form).filters?.toLists).toEqual(['Done', 'Shipped']);
    });
  });

  describe('WHEN what it would say is previewed', () => {
    it('THEN the usual words for a finished card in a post count its parts', () => {
      expect(previewRule(emptyRuleForm(), CONTEXT)).toBe(
        '✅ **Done:** Gulls steal the bread\n1 of 2 parts of this post is done. Still to do:\n• Bread respawns',
      );
    });

    it('THEN a template of its own is filled in, in the platform’s markup', () => {
      const form = {
        ...emptyRuleForm(),
        event: 'card.moved',
        template: '{{card.link}} → {{list.to}}',
      } as const;

      expect(previewRule(form, CONTEXT)).toBe('[SLTM-TASK-12](https://lpm.test/c) → In progress');
      expect(previewRule(form, { ...CONTEXT, kind: 'slack' })).toBe(
        '<https://lpm.test/c|SLTM-TASK-12> → In progress',
      );
    });
  });
});
