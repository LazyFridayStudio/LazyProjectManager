import type { DatabaseTransaction } from '@lpm/database';
import type { WebhookKind, WebhookRule } from '@lpm/shared';

import { WebhookRefusedError } from '../../../domain/index.js';

/**
 * What a rule is checked for against the webhook and project it is on, beyond
 * what its schema already said.
 *
 * Each of these would otherwise be a rule that is kept and then never sends
 * anything, found out the day somebody wonders why nothing arrived.
 */
export interface RuleFit {
  readonly database: DatabaseTransaction;
  readonly projectId: string;
  readonly kind: WebhookKind;
  /** The Slack channel the webhook posts in, when it has been told. */
  readonly channelId: string | null;
  readonly rule: WebhookRule;
  /** Where on the request the rule is, for the field an error names: `rule`, `rules.2`. */
  readonly field: string;
}

export async function assertRuleFits(fit: RuleFit): Promise<void> {
  const { kind, channelId, rule, field } = fit;

  if (kind === 'slack' && channelId === null && rule.target === 'posts') {
    throw new WebhookRefusedError(
      "A Slack webhook only replies in threads in its own channel, so it needs to be told which channel that is first. Give it the channel's id, or send this rule to the channel.",
      `${field}.target`,
    );
  }

  await assertInProject(fit, 'board', rule.filters.boardIds);
  await assertInProject(fit, 'cardType', rule.filters.cardTypeIds);
}

async function assertInProject(
  fit: RuleFit,
  table: 'board' | 'cardType',
  ids: readonly string[] | null,
): Promise<void> {
  if (ids === null) {
    return;
  }

  const found = await fit.database
    .selectFrom(table)
    .select('id')
    .where('projectId', '=', fit.projectId)
    .where('id', 'in', [...ids])
    .execute();

  if (found.length < new Set(ids).size) {
    const what = table === 'board' ? 'boardIds' : 'cardTypeIds';
    const words = table === 'board' ? 'a board' : 'a card type';

    throw new WebhookRefusedError(
      `One of those is not ${words} in this project.`,
      `${fit.field}.filters.${what}`,
    );
  }
}

/** A rule as it is written into its table. */
export function ruleRow(rule: WebhookRule): {
  event: WebhookRule['event'];
  filters: string;
  target: WebhookRule['target'];
  template: string | null;
  enabled: boolean;
} {
  return {
    event: rule.event,
    filters: JSON.stringify(rule.filters),
    target: rule.target,
    template: rule.template,
    enabled: rule.enabled,
  };
}
