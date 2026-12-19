import { readWorkshopAnswer, type WorkshopAnswer, type WorkshopItem } from '../../domain/index.js';
import type { FetchLike } from '../scm/forge/github-app.js';

/**
 * Asking Steam about Workshop items, and whether it accepts a key.
 *
 * The answer itself is read in `domain`; this is only the asking, and turning
 * Steam not answering into words. Nothing here ever puts a key in an error: the
 * keyed endpoints take it in the address, and an address in a log line is a key
 * in a log line.
 */

const STEAM_API = 'https://api.steampowered.com';

/** The most ids Steam is asked about in one request. */
const IDS_PER_REQUEST = 100;

/** Long enough for Steam on a slow day, short enough that a hung request does not hold the worker. */
const STEAM_TIMEOUT_MS = 15_000;

/**
 * Steam did not answer in a way that can be read.
 *
 * `keyRefused` is the one worth acting on — the project's key has been revoked
 * or was never right — and is said so. Anything else is Steam being down or
 * busy, which the next hour usually fixes.
 */
export class SteamUnavailableError extends Error {
  readonly keyRefused: boolean;

  constructor(message: string, keyRefused = false) {
    super(message);
    this.name = 'SteamUnavailableError';
    this.keyRefused = keyRefused;
  }
}

export interface WorkshopQuestion {
  readonly fetch: FetchLike;
  readonly ids: readonly string[];
  /** The project's key, or null to ask the endpoint anybody may. */
  readonly key: string | null;
}

/**
 * What Steam says about these items, in as few requests as it takes.
 *
 * Throws `SteamUnavailableError` when any request goes unanswered: an answer
 * about some of the items is not a reason to call the rest gone.
 */
export async function askSteamAboutItems(question: WorkshopQuestion): Promise<WorkshopAnswer> {
  const answers = new Map<string, WorkshopItem | null>();

  for (let start = 0; start < question.ids.length; start += IDS_PER_REQUEST) {
    const ids = question.ids.slice(start, start + IDS_PER_REQUEST);
    const answer = await askOnce({ ...question, ids });

    for (const [id, item] of answer) {
      answers.set(id, item);
    }
  }

  return answers;
}

async function askOnce(question: WorkshopQuestion): Promise<WorkshopAnswer> {
  const response = await send(question.fetch, requestFor(question));

  if (response.status === 401 || response.status === 403) {
    throw new SteamUnavailableError(
      question.key === null
        ? `Steam refused to answer (HTTP ${String(response.status)}).`
        : "Steam did not accept the project's Steam key. Set it again on Settings, or remove it.",
      question.key !== null,
    );
  }

  if (!response.ok) {
    throw new SteamUnavailableError(
      `Steam did not answer (HTTP ${String(response.status)}). It is asked again within the hour.`,
    );
  }

  const answer = readWorkshopAnswer({
    body: await readJson(response),
    asked: question.ids,
    keyed: question.key !== null,
  });

  if (answer === null) {
    throw new SteamUnavailableError(
      'Steam answered with something that is not an answer. It is asked again within the hour.',
    );
  }

  return answer;
}

/**
 * The request to make: the keyed endpoint when there is a key, which says
 * everything the open one does and votes, comments and awards besides.
 */
function requestFor(question: WorkshopQuestion): { url: string; init: RequestInit } {
  const ids = new URLSearchParams();

  question.ids.forEach((id, index) => {
    ids.set(`publishedfileids[${String(index)}]`, id);
  });

  if (question.key === null) {
    ids.set('itemcount', String(question.ids.length));

    return {
      url: `${STEAM_API}/ISteamRemoteStorage/GetPublishedFileDetails/v1/`,
      init: {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: ids.toString(),
      },
    };
  }

  ids.set('key', question.key);
  ids.set('includevotes', 'true');
  ids.set('includereactions', 'true');
  // The description is the longest thing in the answer and nothing here reads it.
  ids.set('short_description', 'true');

  return {
    url: `${STEAM_API}/IPublishedFileService/GetDetails/v1/?${ids.toString()}`,
    init: { method: 'GET' },
  };
}

/**
 * Whether Steam accepts a key, asked before it is kept.
 *
 * `GetSupportedAPIList` rather than an item, because it needs nothing but the
 * key and answers a key Steam does not know with a 403. Throws
 * `SteamUnavailableError`, saying which of the two it was.
 */
export async function checkSteamKey(fetchImpl: FetchLike, key: string): Promise<void> {
  const query = new URLSearchParams({ key });
  const response = await send(fetchImpl, {
    url: `${STEAM_API}/ISteamWebAPIUtil/GetSupportedAPIList/v1/?${query.toString()}`,
    init: { method: 'GET' },
  });

  if (response.status === 401 || response.status === 403) {
    throw new SteamUnavailableError(
      'Steam did not accept that key. Copy it again from steamcommunity.com/dev/apikey.',
      true,
    );
  }

  if (!response.ok) {
    throw new SteamUnavailableError(
      `Steam could not be asked about the key (HTTP ${String(response.status)}). Try again in a minute.`,
    );
  }
}

/** Sends a request, turning no answer at all into the same error as a bad one. */
async function send(
  fetchImpl: FetchLike,
  request: { url: string; init: RequestInit },
): Promise<Response> {
  try {
    return await fetchImpl(request.url, {
      ...request.init,
      signal: AbortSignal.timeout(STEAM_TIMEOUT_MS),
    });
  } catch {
    // The cause is not kept: a network error can quote the address, and the
    // keyed address has the key in it.
    throw new SteamUnavailableError(
      'Steam could not be reached. It is asked again within the hour.',
    );
  }
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown;
  } catch {
    return null;
  }
}
