/**
 * What a Discord post is told when a card that answers it is finished.
 *
 * Somebody asked for something in a forum post, and the work became one card or
 * several, sometimes on different boards. Each finished card says which part is
 * done and what is left, so whoever asked can see how far along it is without
 * asking, and the last one says the whole post is done.
 */

/** One card a post is about, as the message names it. */
export interface PostPart {
  readonly title: string;
  readonly boardName: string;
  readonly done: boolean;
}

export interface FinishedMessage {
  /** The card that was just finished. */
  readonly finished: { readonly title: string; readonly boardName: string };
  /**
   * Every card the post is about, the finished one included, in the order the
   * board shows them.
   */
  readonly parts: readonly PostPart[];
  /**
   * Whether the project has more than one board, so a board's name tells the
   * reader something. On a project with one it is the same word on every line.
   */
  readonly namesBoards: boolean;
}

/**
 * Discord's limit is 2,000 characters. This stays well under it, because a
 * message Discord refuses for its length is a message that never arrives.
 */
export const DISCORD_MESSAGE_LIMIT = 1_900;

/** How many parts still to do are named before the rest are counted. */
export const MOST_PARTS_NAMED = 10;

const LONGEST_TITLE = 150;
const LONGEST_BOARD_NAME = 60;

/** Characters Discord reads as formatting, which a title should never be. */
const MARKDOWN = /[\\*_~`|<>[\]]/g;

/**
 * The message, in Discord's markdown.
 *
 * Titles are written by people and copied from posts, so everything in them that
 * Discord would read as formatting or a link is escaped, and each one is held to
 * a line. Pings are stopped where the message is sent rather than here: nothing
 * typed into a title should be able to wake a whole server.
 */
export function writeFinishedMessage(message: FinishedMessage): string {
  const name = (part: { title: string; boardName: string }) => nameAPart(part, message.namesBoards);
  const firstLine = `✅ **Done:** ${name(message.finished)}`;
  const total = Math.max(message.parts.length, 1);
  const stillToDo = message.parts.filter((part) => !part.done);

  if (stillToDo.length === 0) {
    return total === 1
      ? `${firstLine}\nThat's everything in this post done.`
      : `${firstLine}\nThat was the last part: all ${String(total)} parts of this post are done.`;
  }

  const doneCount = total - stillToDo.length;
  const summary = `${String(doneCount)} of ${String(total)} parts of this post ${doneCount === 1 ? 'is' : 'are'} done. Still to do:`;

  return [
    firstLine,
    summary,
    ...listWhatIsLeft(`${firstLine}\n${summary}`, stillToDo.map(name)),
  ].join('\n');
}

/**
 * As many of the parts still to do as fit, then how many more there are.
 *
 * Ten at most, because a post that became thirty cards is better told the
 * count than handed a wall; fewer when long titles would take the message past
 * Discord's limit.
 */
function listWhatIsLeft(above: string, names: readonly string[]): string[] {
  const lines: string[] = [];
  let length = above.length;

  for (const [index, name] of names.entries()) {
    const line = `• ${name}`;
    const remaining = names.length - index - 1;
    const roomForTheRest = remaining > 0 ? andMore(remaining).length + 1 : 0;

    if (
      index >= MOST_PARTS_NAMED ||
      length + 1 + line.length + roomForTheRest > DISCORD_MESSAGE_LIMIT
    ) {
      lines.push(andMore(names.length - index));
      break;
    }

    lines.push(line);
    length += 1 + line.length;
  }

  return lines;
}

function andMore(count: number): string {
  return `…and ${String(count)} more`;
}

function nameAPart(part: { title: string; boardName: string }, namesBoards: boolean): string {
  const title = asOneLine(part.title, LONGEST_TITLE);

  return namesBoards ? `${title} (${asOneLine(part.boardName, LONGEST_BOARD_NAME)})` : title;
}

/** Text held to one line and a length, with Discord's formatting taken out of it. */
function asOneLine(text: string, longest: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const clipped = flat.length > longest ? `${flat.slice(0, longest - 1).trimEnd()}…` : flat;

  return clipped.replace(MARKDOWN, '\\$&');
}
