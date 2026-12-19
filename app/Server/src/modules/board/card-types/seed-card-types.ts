import type { DatabaseTransaction } from '@lpm/database';
import { SEEDED_CARD_TYPES } from '@lpm/shared';

import { POSITION_STEP } from '../../../domain/index.js';

export interface NewProject {
  readonly accountId: string;
  readonly projectId: string;
}

/**
 * Gives a new project the four card types every project starts with, and the
 * counters their keys are taken from.
 *
 * Art, Task, Bug and Build, in that order, with Task the default and Bug
 * answering to the `bug` label: what every project had before it could name its
 * own, so a new one is what an old one was until somebody changes it.
 *
 * The counters are made here rather than on a type's first card so a project's
 * first key of each kind is 1 however it is reached. A prefix added later makes
 * its own counter when its first card is keyed.
 */
export async function giveProjectItsCardTypes(
  transaction: DatabaseTransaction,
  project: NewProject,
): Promise<void> {
  await transaction
    .insertInto('cardType')
    .values(
      SEEDED_CARD_TYPES.map((type, index) => ({
        accountId: project.accountId,
        projectId: project.projectId,
        name: type.name,
        prefix: type.prefix,
        color: type.color,
        githubLabel: type.githubLabel,
        isDefault: type.isDefault,
        position: POSITION_STEP * (index + 1),
      })),
    )
    .execute();

  await transaction
    .insertInto('cardSequence')
    .values(
      SEEDED_CARD_TYPES.map((type) => ({ projectId: project.projectId, prefix: type.prefix })),
    )
    .execute();
}
