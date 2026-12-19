import { sql } from '@lpm/database';
import { cardTypesQuery, type CardTypesView } from '@lpm/shared';

import { defineQueryHandler } from '../../../cqrs/query-registry.js';
import { requireActor } from '../../../cqrs/request-context.js';
import { ProjectNotFoundError } from '../../../domain/index.js';
import {
  assertProjectPermission,
  canReachProject,
  loadMembershipRole,
} from '../../projects/project-access.js';

/**
 * Every card type one project has, in its order, retired ones included.
 *
 * Asks `card.view`: anybody who can see a card can see what it could be, and
 * the picker on a card and the filter over the task list are built from this.
 * The counts are every card, finished ones too, because they are what deleting
 * a type would have to move.
 */
export const cardTypesHandler = defineQueryHandler({
  definition: cardTypesQuery,

  async execute(params: { slug: string }, context): Promise<CardTypesView> {
    const actor = requireActor(context, cardTypesQuery.name);
    const role = await loadMembershipRole(context.database, actor);

    assertProjectPermission({ actor, role, action: 'card.view' });

    const project = await context.database
      .selectFrom('project')
      .select('project.id')
      .where('project.slug', '=', params.slug)
      .where('project.accountId', '=', actor.accountId)
      .where(canReachProject({ actor, role }))
      .executeTakeFirst();

    if (project === undefined) {
      // Also what another account's project looks like, and one this actor was
      // never added to. Nobody learns a project exists by guessing at its slug.
      throw new ProjectNotFoundError();
    }

    const types = await context.database
      .selectFrom('cardType')
      .select([
        'cardType.id as id',
        'cardType.name as name',
        'cardType.color as color',
        'cardType.prefix as prefix',
        'cardType.githubLabel as githubLabel',
        'cardType.isDefault as isDefault',
        'cardType.retiredAt as retiredAt',
        sql<number>`(
          select count(*)::int from card where card.card_type_id = card_type.id
        )`.as('cardCount'),
      ])
      .where('cardType.projectId', '=', project.id)
      .orderBy('cardType.position')
      .orderBy('cardType.createdAt')
      .execute();

    return {
      projectId: project.id,
      cardTypes: types.map(({ retiredAt, ...type }) => ({ ...type, retired: retiredAt !== null })),
    };
  },
});
