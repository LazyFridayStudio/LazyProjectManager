import { describe, expect, it } from 'vitest';

import { trackMetricsCommand } from './metric-commands.js';
import {
  METRIC_SOURCES,
  figureNeedsSteamKey,
  figuresOf,
  headlineFigureOf,
  metricFiguresSchema,
  readWorkshopItemId,
  splitPastedItems,
  steamKeySchema,
  workshopItemUrl,
} from './metric-vocabulary.js';

const ITEM = '3826865706';

describe('GIVEN something pasted to be tracked', () => {
  describe('WHEN it is a Workshop id on its own', () => {
    it('THEN it is the item', () => {
      expect(readWorkshopItemId(ITEM)).toBe(ITEM);
      expect(readWorkshopItemId(`  ${ITEM}\n`)).toBe(ITEM);
    });

    it('THEN leading zeros are not part of it', () => {
      expect(readWorkshopItemId(`000${ITEM}`)).toBe(ITEM);
    });
  });

  describe('WHEN it is a link to the item on Steam', () => {
    it('THEN the page, its change notes, its comments and a missing scheme all name it', () => {
      for (const pasted of [
        `https://steamcommunity.com/sharedfiles/filedetails/?id=${ITEM}`,
        `https://steamcommunity.com/sharedfiles/filedetails/?id=${ITEM}&searchtext=rethemed`,
        `https://steamcommunity.com/sharedfiles/filedetails/changelog/${ITEM}?id=${ITEM}`,
        `https://steamcommunity.com/workshop/filedetails/?id=${ITEM}`,
        `http://www.steamcommunity.com/sharedfiles/filedetails/?id=${ITEM}`,
        `steamcommunity.com/sharedfiles/filedetails/?id=${ITEM}`,
      ]) {
        expect(readWorkshopItemId(pasted)).toBe(ITEM);
      }
    });
  });

  describe('WHEN it is anything else', () => {
    it('THEN it is not an item', () => {
      for (const pasted of [
        '',
        '0',
        'era looks',
        '12345678901234567890123',
        `https://steamcommunity.example/sharedfiles/filedetails/?id=${ITEM}`,
        'https://steamcommunity.com/sharedfiles/filedetails/',
        `ftp://steamcommunity.com/sharedfiles/filedetails/?id=${ITEM}`,
        'https://steamcommunity.com/sharedfiles/filedetails/?id=rethemed',
      ]) {
        expect(readWorkshopItemId(pasted)).toBeNull();
      }
    });
  });

  describe('WHEN several are pasted at once', () => {
    it('THEN a column, a line and a comma-separated list all split into items', () => {
      expect(splitPastedItems(`${ITEM}\n3832843406\r\n\n`)).toEqual([ITEM, '3832843406']);
      expect(splitPastedItems(`${ITEM}, 3832843406 3830054994`)).toEqual([
        ITEM,
        '3832843406',
        '3830054994',
      ]);
    });
  });

  describe('WHEN metrics.track is given one that is not an item', () => {
    it('THEN it is refused on that item, naming it', () => {
      const parsed = trackMetricsCommand.inputSchema.safeParse({
        commandId: '018f8888-0000-7000-8000-000000000001',
        projectId: '018f8888-0000-7000-8000-000000000002',
        items: [ITEM, 'era looks'],
      });

      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues).toEqual([
        expect.objectContaining({
          path: ['items', 1],
          message: 'era looks is not a Workshop link or id.',
        }),
      ]);
    });
  });
});

describe('GIVEN the Workshop as a source', () => {
  describe('WHEN its figures are listed', () => {
    it('THEN subscribers come first, as the headline', () => {
      expect(headlineFigureOf('steamWorkshop')).toBe('subscribers');
      expect(figuresOf('steamWorkshop')[0]).toBe('subscribers');
    });

    it('THEN only likes, dislikes, comments and awards need a key', () => {
      expect(figuresOf('steamWorkshop').filter(figureNeedsSteamKey)).toEqual([
        'likes',
        'dislikes',
        'comments',
        'awards',
      ]);
    });

    it('THEN every source has a headline', () => {
      for (const source of METRIC_SOURCES) {
        expect(figuresOf(source).length).toBeGreaterThan(0);
      }
    });
  });

  describe('WHEN an item is linked to', () => {
    it('THEN the link is its page on Steam', () => {
      expect(workshopItemUrl(ITEM)).toBe(
        `https://steamcommunity.com/sharedfiles/filedetails/?id=${ITEM}`,
      );
    });
  });

  describe('WHEN a stored reading carries a figure this version does not know', () => {
    it('THEN the figure is dropped and the rest are read', () => {
      expect(metricFiguresSchema.parse({ subscribers: 10, stars: 4 })).toEqual({
        subscribers: 10,
      });
    });
  });
});

describe('GIVEN a Steam Web API key being pasted', () => {
  describe('WHEN it is 32 letters and digits', () => {
    it('THEN it is taken, without the space around it', () => {
      expect(steamKeySchema.parse(' 0123456789ABCDEF0123456789abcdef ')).toBe(
        '0123456789ABCDEF0123456789abcdef',
      );
    });
  });

  describe('WHEN it is anything else', () => {
    it('THEN it is refused, saying where a key comes from', () => {
      const parsed = steamKeySchema.safeParse('not a key');

      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues[0]?.message).toContain('steamcommunity.com/dev/apikey');
    });
  });
});
