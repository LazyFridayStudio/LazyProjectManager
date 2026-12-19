/**
 * A description being changed in place, and what it was changed from.
 *
 * The click-to-edit half of the panel holds this rather than a bare string,
 * because the one thing it must never do is save over a change somebody else
 * made while it was open. The full Edit form keeps that promise by taking the
 * server's copy whenever the thing changes; this keeps the same promise for one
 * field, and keeps what this person had written so taking it back is a choice
 * they make rather than something that happened to them.
 */
export interface DescriptionDraft {
  /** What the server said, the last time this looked. */
  readonly base: string;
  /** What is in the box. */
  readonly text: string;
  /**
   * What this person had written when somebody else's change replaced it.
   *
   * Null when nothing of theirs was lost: they had not typed, or nobody else
   * has changed it. While it is set the panel says what happened.
   */
  readonly overtaken: string | null;
}

/** An empty description and a missing one are the same box. */
function asText(source: string | null): string {
  return source ?? '';
}

/** Opening the editor, on what the description says now. */
export function startDraft(source: string | null): DescriptionDraft {
  const text = asText(source);

  return { base: text, text, overtaken: null };
}

/**
 * The server's copy has arrived again, and may be somebody else's.
 *
 * Three cases. The same as before: nothing happened, and typing carries on.
 * The same as what is in the box: this person's own save coming back, or two
 * people making the same fix — nothing to argue about. Anything else is
 * somebody else's change, and the box takes it, as the full Edit form would;
 * what had been typed is kept aside rather than saved over theirs.
 */
export function reconcileDraft(draft: DescriptionDraft, source: string | null): DescriptionDraft {
  const incoming = asText(source);

  if (incoming === draft.base) {
    return draft;
  }

  // Compared without the space at either end, which the server trims off: a
  // save coming back tidied is still the save.
  if (incoming.trim() === draft.text.trim()) {
    return { ...draft, base: incoming };
  }

  // Untouched since the last time this happened, so what was lost then is
  // still the thing worth keeping.
  const typed = draft.text === draft.base ? draft.overtaken : draft.text;

  return { base: incoming, text: incoming, overtaken: typed };
}

/** Changing what is in the box. */
export function writeDraft(draft: DescriptionDraft, text: string): DescriptionDraft {
  return { ...draft, text };
}

/**
 * Putting back what this person had written, over the change that replaced it.
 *
 * Deliberately, having been told: that is the difference between this and a
 * save that silently wins.
 */
export function takeBackOvertaken(draft: DescriptionDraft): DescriptionDraft {
  return draft.overtaken === null ? draft : { ...draft, text: draft.overtaken, overtaken: null };
}

/** What saving sends: nothing written is no description, as the full form says. */
export function toSavedDescription(text: string): string | null {
  return text.trim() === '' ? null : text;
}

/** How a panel saves the description on its own, apart from every other field. */
export interface DescriptionSaver {
  readonly busy: boolean;
  /** What went wrong with the last save, said for a person, or null. */
  readonly problem: string | null;
  readonly save: (description: string | null, onSaved: () => void) => void;
  /** Forgets the last save's problem, so the next edit does not open with it. */
  readonly forget: () => void;
}
