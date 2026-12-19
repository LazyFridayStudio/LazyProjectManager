/** What an issue needs to know of a project's card type to become one. */
export interface CardTypeForLabels {
  readonly id: string;
  /** The repository label that means this type, or null for none. */
  readonly githubLabel: string | null;
  readonly isDefault: boolean;
  readonly retired: boolean;
}

const carriesLabel = (labels: readonly string[], wanted: string | null): boolean =>
  wanted !== null &&
  labels.some((label) => label.trim().toLowerCase() === wanted.trim().toLowerCase());

/**
 * Which of the project's card types an issue with these labels becomes.
 *
 * The first type in the project's order whose label the issue carries, matched
 * as GitHub matches labels, without regard to case. A retired type is never
 * chosen, because nothing new is made one. An issue whose labels name no type
 * becomes the project's default, as one with no labels at all does.
 *
 * `types` is in the project's order. Returns null only when the project has no
 * type it could be, which a project with a default never is.
 */
export const cardTypeForIssue = (
  labels: readonly string[],
  types: readonly CardTypeForLabels[],
): string | null => {
  const usable = types.filter((type) => !type.retired);
  const named = usable.find((type) => carriesLabel(labels, type.githubLabel));

  return (named ?? usable.find((type) => type.isDefault))?.id ?? null;
};
