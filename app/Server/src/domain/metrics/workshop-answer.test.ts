import { describe, expect, it } from 'vitest';

import { readWorkshopAnswer } from './workshop-answer.js';

const MAIN_BAR = '3826865706';
const CORE = '3832843406';

/** As the keyless endpoint answered for UI Rethemed - Main Bar, trimmed to what is read. */
const OPEN_DETAIL = {
  publishedfileid: MAIN_BAR,
  result: 1,
  title: '[LFS] UI Rethemed - Main Bar',
  preview_url: 'https://images.steamusercontent.com/ugc/14683232685468885301/9169F6CD/',
  file_size: '1595624',
  banned: 0,
  subscriptions: 28_953,
  favorited: 277,
  lifetime_subscriptions: 37_107,
  lifetime_favorited: 313,
  views: 14_299,
};

function answer(...details: readonly unknown[]): unknown {
  return { response: { result: 1, resultcount: details.length, publishedfiledetails: details } };
}

describe('GIVEN Steam answering without a key', () => {
  describe('WHEN it knows the item', () => {
    it('THEN its title, picture and every open figure are read', () => {
      const read = readWorkshopAnswer({
        body: answer(OPEN_DETAIL),
        asked: [MAIN_BAR],
        keyed: false,
      });

      expect(read?.get(MAIN_BAR)).toEqual({
        title: '[LFS] UI Rethemed - Main Bar',
        pictureUrl: OPEN_DETAIL.preview_url,
        figures: {
          subscribers: 28_953,
          lifetimeSubscribers: 37_107,
          favourites: 277,
          lifetimeFavourites: 313,
          visitors: 14_299,
        },
      });
    });

    it('THEN no figure a key would add is claimed, not even as nought', () => {
      const figures = readWorkshopAnswer({
        body: answer({ ...OPEN_DETAIL, num_comments_public: 19 }),
        asked: [MAIN_BAR],
        keyed: false,
      })?.get(MAIN_BAR)?.figures;

      expect(figures).not.toHaveProperty('likes');
      expect(figures).not.toHaveProperty('comments');
      expect(figures).not.toHaveProperty('awards');
    });
  });

  describe('WHEN it does not know one of the items, or will not show it', () => {
    it('THEN that item is null and the others are read', () => {
      const read = readWorkshopAnswer({
        body: answer({ publishedfileid: CORE, result: 9 }, OPEN_DETAIL),
        asked: [CORE, MAIN_BAR],
        keyed: false,
      });

      expect(read?.get(CORE)).toBeNull();
      expect(read?.get(MAIN_BAR)?.title).toBe('[LFS] UI Rethemed - Main Bar');
    });

    it('THEN a banned item, and one left out of the answer, are null too', () => {
      const read = readWorkshopAnswer({
        body: answer({ ...OPEN_DETAIL, banned: 1 }),
        asked: [MAIN_BAR, CORE],
        keyed: false,
      });

      expect(read?.get(MAIN_BAR)).toBeNull();
      expect(read?.get(CORE)).toBeNull();
    });
  });

  describe('WHEN its preview is not on https', () => {
    it('THEN the item has no picture rather than an insecure one', () => {
      const read = readWorkshopAnswer({
        body: answer({ ...OPEN_DETAIL, preview_url: 'http://images.example/a.png' }),
        asked: [MAIN_BAR],
        keyed: false,
      });

      expect(read?.get(MAIN_BAR)?.pictureUrl).toBeNull();
    });
  });

  describe('WHEN the answer is not one of Steam’s at all', () => {
    it('THEN nothing is read, which is Steam unreachable rather than every item gone', () => {
      for (const body of [
        null,
        '<html>',
        { error: 'busy' },
        { response: { publishedfiledetails: 4 } },
      ]) {
        expect(readWorkshopAnswer({ body, asked: [MAIN_BAR], keyed: false })).toBeNull();
      }
    });
  });
});

describe('GIVEN Steam answering a request with a key', () => {
  describe('WHEN the item has votes, comments and awards', () => {
    it('THEN they are read beside the open figures, the awards added up', () => {
      const figures = readWorkshopAnswer({
        body: answer({
          ...OPEN_DETAIL,
          subscriptions: '28953',
          num_comments_public: 19,
          vote_data: { score: 0.81, votes_up: 34, votes_down: 7 },
          reactions: [
            { reactionid: 5, count: 1 },
            { reactionid: 18, count: 2 },
          ],
        }),
        asked: [MAIN_BAR],
        keyed: true,
      })?.get(MAIN_BAR)?.figures;

      expect(figures).toEqual({
        subscribers: 28_953,
        lifetimeSubscribers: 37_107,
        favourites: 277,
        lifetimeFavourites: 313,
        visitors: 14_299,
        likes: 34,
        dislikes: 7,
        comments: 19,
        awards: 3,
      });
    });
  });

  describe('WHEN the item has never been given an award', () => {
    it('THEN it has nought awards, because they were asked for', () => {
      const figures = readWorkshopAnswer({
        body: answer(OPEN_DETAIL),
        asked: [MAIN_BAR],
        keyed: true,
      })?.get(MAIN_BAR)?.figures;

      expect(figures?.awards).toBe(0);
      expect(figures).not.toHaveProperty('likes');
    });
  });
});
