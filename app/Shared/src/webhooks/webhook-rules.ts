import { z } from 'zod';

import { findUnknownPlaceholders } from './webhook-message.js';
import {
  CARD_FIELDS,
  webhookEventSchema,
  webhookTargetSchema,
  type WebhookEvent,
} from './webhook-vocabulary.js';

/** A list's name as a rule matches it: trimmed, and compared ignoring case. */
const listNameSchema = z.string().trim().min(1, 'Name the list.').max(100);

/**
 * Which of a project's cards a rule is about.
 *
 * Null means every one: every board, every type, any list, any field. A list
 * is named rather than chosen by id, ignoring case, because a project with
 * twenty boards that all have a Done list wants one rule for all of them, not
 * twenty — and a board made next month should be covered without anybody
 * remembering to add it.
 */
export const webhookRuleFiltersSchema = z.object({
  boardIds: z.array(z.string().uuid()).min(1).max(200).nullable().default(null),
  cardTypeIds: z.array(z.string().uuid()).min(1).max(100).nullable().default(null),
  /** For `card.moved`: the lists it may have come from. */
  fromLists: z.array(listNameSchema).min(1).max(50).nullable().default(null),
  /**
   * For `card.moved`: the lists it may have gone to. For `card.finished`: the
   * lists it may have closed in, so a rule can hear about Done and not Won't do.
   */
  toLists: z.array(listNameSchema).min(1).max(50).nullable().default(null),
  /** For `card.updated`: the fields that count as a change worth saying. */
  fields: z.array(z.enum(CARD_FIELDS)).min(1).nullable().default(null),
});

export type WebhookRuleFilters = z.infer<typeof webhookRuleFiltersSchema>;

/** A rule's template, checked for placeholders that are not ones. */
export const webhookTemplateSchema = z
  .string()
  .trim()
  .min(1, 'Write the message, or leave it out for the default.')
  .max(2_000)
  .superRefine((template, context) => {
    const unknown = findUnknownPlaceholders(template);

    if (unknown.length > 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: `${unknown.map((name) => `{{${name}}}`).join(', ')} ${unknown.length === 1 ? 'is not a placeholder' : 'are not placeholders'}.`,
      });
    }
  });

/**
 * One thing a webhook is told about, and how.
 *
 * An event, which of the project's cards it is about, where the message goes,
 * and what it says. A template left out is the event's default, so a rule can
 * be one line: `{ "event": "card.finished", "target": "posts" }`.
 */
export const webhookRuleInputSchema = z
  .object({
    event: webhookEventSchema,
    filters: webhookRuleFiltersSchema.default({}),
    target: webhookTargetSchema.default('channel'),
    template: webhookTemplateSchema.nullable().default(null),
    enabled: z.boolean().default(true),
  })
  .superRefine((rule, context) => {
    for (const problem of filtersThatDoNotApply(rule.event, rule.filters)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['filters', problem.path],
        message: problem.message,
      });
    }
  });

export type WebhookRuleInput = z.input<typeof webhookRuleInputSchema>;

export type WebhookRule = z.output<typeof webhookRuleInputSchema>;

/**
 * Filters that mean nothing for the event they are on.
 *
 * Refused rather than ignored: a rule about finishing with "from Backlog" on it
 * reads as though it narrows something, and a filter that silently does nothing
 * is the hardest kind of wrong to find.
 */
function filtersThatDoNotApply(
  event: WebhookEvent,
  filters: WebhookRuleFilters,
): { path: string; message: string }[] {
  const problems: { path: string; message: string }[] = [];

  if (event !== 'card.moved' && filters.fromLists !== null) {
    problems.push({
      path: 'fromLists',
      message: 'Only a rule about a card moving can name the lists it came from.',
    });
  }

  if (event !== 'card.moved' && event !== 'card.finished' && filters.toLists !== null) {
    problems.push({
      path: 'toLists',
      message: 'Only a rule about a card moving or closing can name lists.',
    });
  }

  if (event !== 'card.updated' && filters.fields !== null) {
    problems.push({
      path: 'fields',
      message: 'Only a rule about a card changing can name fields.',
    });
  }

  return problems;
}
