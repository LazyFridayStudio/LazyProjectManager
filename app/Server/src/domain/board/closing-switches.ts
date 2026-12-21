/**
 * The two switches on a list: whether it closes the cards that land on it, and
 * whether the cards it closes are done.
 *
 * Done is a kind of closed — Done closes cards and they are done, Won't do
 * closes them and they are not — so a list that finishes cards it leaves open is
 * not a list anybody could have meant. The switches move together instead of
 * refusing: asking for done switches closing on, and switching closing off
 * switches done off with it. Said both ways at once, closing off wins, because
 * that is the switch that changes what happens to the cards.
 */
export interface ClosingSwitches {
  readonly closesCards: boolean;
  readonly finishesCards: boolean;
}

/** What a list's switches become, from what was asked and what they were. */
export function closingSwitchesFor(
  asked: { readonly closesCards?: boolean; readonly finishesCards?: boolean },
  current: ClosingSwitches,
): ClosingSwitches {
  const closesCards = asked.closesCards ?? (asked.finishesCards === true || current.closesCards);

  return {
    closesCards,
    finishesCards: closesCards && (asked.finishesCards ?? current.finishesCards),
  };
}
