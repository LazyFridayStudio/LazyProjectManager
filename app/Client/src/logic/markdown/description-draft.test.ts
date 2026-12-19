import { describe, expect, it } from 'vitest';

import {
  reconcileDraft,
  startDraft,
  takeBackOvertaken,
  toSavedDescription,
  writeDraft,
} from './description-draft.js';

describe('GIVEN a description opened for editing in place', () => {
  describe('WHEN it is opened', () => {
    it('THEN the box holds what the description says', () => {
      expect(startDraft('The roof reads as a hat.')).toEqual({
        base: 'The roof reads as a hat.',
        text: 'The roof reads as a hat.',
        overtaken: null,
      });
    });

    it('THEN no description is an empty box rather than the word null', () => {
      expect(startDraft(null).text).toBe('');
    });
  });

  describe('WHEN the same copy arrives again while somebody is typing', () => {
    it('THEN what they typed stays, because nothing happened', () => {
      const typing = writeDraft(startDraft('Hat.'), 'Flat roof.');

      expect(reconcileDraft(typing, 'Hat.')).toBe(typing);
    });
  });

  describe('WHEN their own save comes back', () => {
    it('THEN nothing is said about it, because it is theirs', () => {
      const saved = reconcileDraft(writeDraft(startDraft('Hat.'), 'Flat roof.'), 'Flat roof.');

      expect(saved).toEqual({ base: 'Flat roof.', text: 'Flat roof.', overtaken: null });
    });

    it('THEN a save the server tidied the ends of is still theirs', () => {
      const saved = reconcileDraft(writeDraft(startDraft('Hat.'), 'Flat roof.\n\n'), 'Flat roof.');

      expect(saved.overtaken).toBeNull();
    });

    it('THEN emptying it is still theirs, though it comes back as no description', () => {
      const saved = reconcileDraft(writeDraft(startDraft('Hat.'), '  '), null);

      expect(saved.overtaken).toBeNull();
    });
  });

  describe('WHEN somebody else changes it while they are typing', () => {
    const typing = writeDraft(startDraft('Hat.'), 'Flat roof.');
    const overtaken = reconcileDraft(typing, 'Hat, but smaller.');

    it('THEN the box takes their change, so saving cannot silently write over it', () => {
      expect(overtaken.text).toBe('Hat, but smaller.');
      expect(overtaken.base).toBe('Hat, but smaller.');
    });

    it('THEN what this person had written is kept aside, and the panel says so', () => {
      expect(overtaken.overtaken).toBe('Flat roof.');
    });

    it('THEN they can take theirs back, knowingly', () => {
      const back = takeBackOvertaken(overtaken);

      expect(back).toEqual({ base: 'Hat, but smaller.', text: 'Flat roof.', overtaken: null });
    });

    it('THEN a second change arriving before they type again keeps what they had', () => {
      expect(reconcileDraft(overtaken, 'Hat, smaller again.').overtaken).toBe('Flat roof.');
    });
  });

  describe('WHEN somebody else changes it before they have typed anything', () => {
    it('THEN the box simply shows the new words, with nothing of theirs to keep', () => {
      const untouched = reconcileDraft(startDraft('Hat.'), 'Hat, but smaller.');

      expect(untouched).toEqual({
        base: 'Hat, but smaller.',
        text: 'Hat, but smaller.',
        overtaken: null,
      });
    });
  });

  describe('WHEN it is saved', () => {
    it('THEN nothing written is no description, as the full form says', () => {
      expect(toSavedDescription('   \n ')).toBeNull();
      expect(toSavedDescription('Flat roof.')).toBe('Flat roof.');
    });
  });
});
