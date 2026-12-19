import type { ProjectCardType } from '@lpm/shared';
import { describe, expect, it } from 'vitest';

import { cardTypeOptions, defaultCardTypeId, filterableCardTypes } from './card-type-options.js';

function type(name: string, over: Partial<ProjectCardType> = {}): ProjectCardType {
  return {
    id: `id-${name.toLowerCase()}`,
    name,
    color: '#63aeeb',
    prefix: name.toUpperCase(),
    githubLabel: null,
    isDefault: false,
    retired: false,
    cardCount: 0,
    ...over,
  };
}

const TYPES = [
  type('Art'),
  type('Task', { isDefault: true }),
  type('Bug'),
  type('Build', { retired: true, cardCount: 3 }),
  type('Spike', { retired: true }),
];

describe('GIVEN a project with a type it has retired', () => {
  describe('WHEN a new card is being made', () => {
    it('THEN the picker offers only the types still in use, in the project order', () => {
      expect(cardTypeOptions(TYPES, null).map((option) => option.label)).toEqual([
        'Art',
        'Task',
        'Bug',
      ]);
    });

    it('THEN it starts on the default type', () => {
      expect(defaultCardTypeId(TYPES)).toBe('id-task');
    });
  });

  describe('WHEN a card that is already the retired type is opened', () => {
    it('THEN the picker still shows what it is, marked as retired', () => {
      expect(cardTypeOptions(TYPES, 'id-build')).toContainEqual({
        value: 'id-build',
        label: 'Build (retired)',
      });
    });

    it('THEN the other retired types stay out of it', () => {
      expect(cardTypeOptions(TYPES, 'id-build').map((option) => option.value)).not.toContain(
        'id-spike',
      );
    });
  });

  describe('WHEN the board is filtered', () => {
    it('THEN a retired type is offered while cards still are it, and not once none are', () => {
      expect(filterableCardTypes(TYPES).map((each) => each.name)).toEqual([
        'Art',
        'Task',
        'Bug',
        'Build',
      ]);
    });
  });
});

describe('GIVEN the project types have not arrived yet', () => {
  describe('WHEN a new card asks what it starts as', () => {
    it('THEN there is no answer yet, rather than a guess', () => {
      expect(defaultCardTypeId(undefined)).toBeNull();
    });
  });
});
