import { describe, expect, it } from 'vitest';

import { cardTypeForIssue, type CardTypeForLabels } from './card-type-for-issue.js';

const FOUR: readonly CardTypeForLabels[] = [
  { id: 'art', githubLabel: null, isDefault: false, retired: false },
  { id: 'task', githubLabel: null, isDefault: true, retired: false },
  { id: 'bug', githubLabel: 'bug', isDefault: false, retired: false },
  { id: 'build', githubLabel: null, isDefault: false, retired: false },
];

describe('GIVEN a project with the four types it starts with', () => {
  describe('WHEN an issue is labelled bug', () => {
    it('THEN it becomes a Bug, as it always has', () => {
      expect(cardTypeForIssue(['bug'], FOUR)).toBe('bug');
    });

    it('THEN the label is matched without case, as GitHub matches it', () => {
      expect(cardTypeForIssue(['Needs triage', 'BUG'], FOUR)).toBe('bug');
    });
  });

  describe('WHEN an issue carries no label any type answers to', () => {
    it('THEN it becomes the default type, a Task', () => {
      expect(cardTypeForIssue(['enhancement'], FOUR)).toBe('task');
    });
  });

  describe('WHEN an issue carries no labels at all', () => {
    it('THEN it becomes the default type as well', () => {
      expect(cardTypeForIssue([], FOUR)).toBe('task');
    });
  });
});

describe('GIVEN a project that has named labels of its own', () => {
  const STORIES: readonly CardTypeForLabels[] = [
    { id: 'story', githubLabel: 'story', isDefault: true, retired: false },
    { id: 'chore', githubLabel: 'chore', isDefault: false, retired: false },
    { id: 'defect', githubLabel: 'defect', isDefault: false, retired: false },
  ];

  describe('WHEN an issue carries two labels that each name a type', () => {
    it('THEN it becomes the one that comes first in the project, not the first label', () => {
      expect(cardTypeForIssue(['defect', 'chore'], STORIES)).toBe('chore');
    });
  });

  describe('WHEN the default type answers to a label too', () => {
    it('THEN an issue with no recognised label still becomes the default', () => {
      expect(cardTypeForIssue(['question'], STORIES)).toBe('story');
    });
  });
});

describe('GIVEN a type that has been retired', () => {
  const RETIRED_BUG = FOUR.map((type) => (type.id === 'bug' ? { ...type, retired: true } : type));

  describe('WHEN an issue carries its label', () => {
    it('THEN it becomes the default instead, because nothing new is made a retired type', () => {
      expect(cardTypeForIssue(['bug'], RETIRED_BUG)).toBe('task');
    });
  });
});

describe('GIVEN a project with no type it could use', () => {
  describe('WHEN an issue arrives', () => {
    it('THEN there is no type to give it, and the caller is told so', () => {
      expect(cardTypeForIssue(['bug'], [])).toBeNull();
    });
  });
});
