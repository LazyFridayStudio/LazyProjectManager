import { describe, expect, it } from 'vitest';

import {
  boardNameSchema,
  cardTitleSchema,
  describeCardPriority,
  listColorSchema,
  wipLimitSchema,
  CARD_PRIORITIES,
} from './board-vocabulary.js';
import {
  cardTypeNameSchema,
  cardTypePrefixSchema,
  githubLabelSchema,
  SEEDED_CARD_TYPES,
} from './card-type-vocabulary.js';
import { createCardCommand, updateCardCommand } from './commands/card-commands.js';
import { boardViewQuery, cardChipSchema, MAXIMUM_CARDS_PER_LIST } from './queries/board-view.js';
import { cardDetailViewSchema, externalIssueSchema } from './queries/card-detail.js';
import { taskListQuery } from './queries/task-list.js';
import { MAXIMUM_TASK_SEARCH_LENGTH, taskSearchSchema } from './queries/task-search.js';

describe('GIVEN the card types every new project starts with', () => {
  describe('WHEN they are read', () => {
    it('THEN they are the four there always were, in the order they were offered', () => {
      expect(SEEDED_CARD_TYPES.map((type) => type.name)).toEqual(['Art', 'Task', 'Bug', 'Build']);
    });

    it('THEN exactly one is the default, and it is Task', () => {
      expect(SEEDED_CARD_TYPES.filter((type) => type.isDefault).map((type) => type.name)).toEqual([
        'Task',
      ]);
    });

    it('THEN each prefix is one a key can carry, and no two share one', () => {
      const prefixes = SEEDED_CARD_TYPES.map((type) => type.prefix);

      for (const prefix of prefixes) {
        expect(cardTypePrefixSchema.parse(prefix)).toBe(prefix);
      }

      expect(new Set(prefixes).size).toBe(prefixes.length);
    });

    it('THEN only Bug answers to a repository label, the one issues already used', () => {
      expect(
        SEEDED_CARD_TYPES.filter((type) => type.githubLabel !== null).map((type) => type.name),
      ).toEqual(['Bug']);
    });
  });
});

describe('GIVEN a card type being described', () => {
  describe('WHEN its prefix is typed in lower case with spaces round it', () => {
    it('THEN it is read as the uppercase prefix a key carries', () => {
      expect(cardTypePrefixSchema.parse(' story ')).toBe('STORY');
    });
  });

  describe('WHEN its prefix would make a key that cannot be read back', () => {
    it('THEN it is refused', () => {
      for (const candidate of ['', '1UP', 'QA-2', 'TOOLONGPREFIX', 'SPACE SHIP']) {
        expect(cardTypePrefixSchema.safeParse(candidate).success).toBe(false);
      }
    });
  });

  describe('WHEN it is named or given a label', () => {
    it('THEN the name is trimmed and an empty one is refused', () => {
      expect(cardTypeNameSchema.parse('  Story ')).toBe('Story');
      expect(cardTypeNameSchema.safeParse('   ').success).toBe(false);
    });

    it('THEN a label longer than a repository allows is refused', () => {
      expect(githubLabelSchema.safeParse('x'.repeat(50)).success).toBe(true);
      expect(githubLabelSchema.safeParse('x'.repeat(51)).success).toBe(false);
    });
  });
});

describe('GIVEN a card being written by an agent', () => {
  const ids = {
    projectId: '00000000-0000-4000-8000-000000000001',
    listId: '00000000-0000-4000-8000-000000000002',
    cardId: '00000000-0000-4000-8000-000000000003',
    cardTypeId: '00000000-0000-4000-8000-000000000004',
  };

  describe('WHEN it is created without a type', () => {
    it('THEN the command accepts it, and leaves the type to the project default', () => {
      const parsed = createCardCommand.inputSchema.parse({
        projectId: ids.projectId,
        listId: ids.listId,
        title: 'Harbour set',
      });

      expect(parsed.cardTypeId).toBeUndefined();
    });
  });

  describe('WHEN its type is set by id', () => {
    it('THEN the id is what is sent, and a name is not', () => {
      expect(
        updateCardCommand.inputSchema.safeParse({ cardId: ids.cardId, cardTypeId: ids.cardTypeId })
          .success,
      ).toBe(true);
      expect(
        updateCardCommand.inputSchema.safeParse({ cardId: ids.cardId, cardTypeId: 'bug' }).success,
      ).toBe(false);
    });
  });
});

describe('GIVEN a priority', () => {
  describe('WHEN it is written on screen', () => {
    it('THEN it has a label, so no screen renders the stored value', () => {
      for (const priority of CARD_PRIORITIES) {
        expect(describeCardPriority(priority)).not.toBe('');
      }
    });
  });

  describe('WHEN priorities are offered as a filter', () => {
    it('THEN they run most to least urgent', () => {
      expect([...CARD_PRIORITIES]).toEqual(['highest', 'high', 'medium', 'low']);
    });
  });
});

describe('GIVEN a list being described', () => {
  describe('WHEN its colour is given in mixed case', () => {
    it('THEN it is accepted as the lower-case hex the column stores', () => {
      expect(listColorSchema.parse('#ADADAD')).toBe('#adadad');
    });
  });

  describe('WHEN its colour is not a six-digit hex', () => {
    it('THEN it is refused', () => {
      for (const candidate of ['adadad', '#fff', 'red', '#12345g']) {
        expect(listColorSchema.safeParse(candidate).success).toBe(false);
      }
    });
  });

  describe('WHEN its work-in-progress limit is zero', () => {
    it('THEN it is refused, because that is a list nobody could use', () => {
      expect(wipLimitSchema.safeParse(0).success).toBe(false);
      expect(wipLimitSchema.safeParse(1).success).toBe(true);
    });
  });
});

describe('GIVEN a board being named', () => {
  describe('WHEN the name has spaces around it', () => {
    it('THEN they are trimmed, so `Sprint 4 ` and `Sprint 4` are one name', () => {
      expect(boardNameSchema.parse('  Sprint 4 ')).toBe('Sprint 4');
    });
  });

  describe('WHEN it is blank or longer than a picker can show', () => {
    it('THEN it is refused', () => {
      expect(boardNameSchema.safeParse('   ').success).toBe(false);
      expect(boardNameSchema.safeParse('x'.repeat(61)).success).toBe(false);
    });
  });
});

describe('GIVEN a card title', () => {
  describe('WHEN it is blank or only spaces', () => {
    it('THEN it is refused', () => {
      expect(cardTitleSchema.safeParse('').success).toBe(false);
      expect(cardTitleSchema.safeParse('   ').success).toBe(false);
    });
  });

  describe('WHEN it has spaces around it', () => {
    it('THEN they are trimmed', () => {
      expect(cardTitleSchema.parse('  Harbour crane retopo  ')).toBe('Harbour crane retopo');
    });
  });
});

describe('GIVEN the board view contract', () => {
  const ART = { id: '018f0000-0000-7000-8000-0000000000a1', name: 'Art', color: '#eda363' };
  const TASK = { id: '018f0000-0000-7000-8000-0000000000a2', name: 'Task', color: '#63aeeb' };
  const BUG = { id: '018f0000-0000-7000-8000-0000000000a3', name: 'Bug', color: '#eb7d73' };

  describe('WHEN a chip comes back from the server', () => {
    it('THEN an unassigned card is accepted, because most cards start that way', () => {
      const chip = {
        id: '018f0000-0000-7000-8000-00000000000a',
        cardKey: 'DRCH-ART-1',
        type: ART,
        title: 'Leviathan phase-2 silhouette',
        priority: null,
        points: null,
        dueOn: null,
        blocked: false,
        estimateMinutes: null,
        loggedMinutes: 0,
        closed: false,
        assignee: null,
        isLegend: false,
        gathers: [],
      };

      expect(cardChipSchema.safeParse(chip).success).toBe(true);
    });

    it('THEN a legend carries what is under it, and an ordinary card carries none', () => {
      const chip = {
        id: '018f0000-0000-7000-8000-00000000000a',
        cardKey: 'DRCH-TASK-1',
        type: TASK,
        title: 'Harbour set: second pass',
        priority: null,
        points: null,
        dueOn: null,
        blocked: false,
        estimateMinutes: null,
        loggedMinutes: 0,
        closed: false,
        assignee: null,
        isLegend: true,
        gathers: [
          {
            id: '018f0000-0000-7000-8000-00000000000b',
            cardKey: 'DRCH-BUG-4',
            type: BUG,
            title: 'Wet timber decking tiling fix',
            closed: false,
            // Only the id, and only so a filter that asks who the work is on
            // can judge the legend above it.
            assigneeId: '018f0000-0000-7000-8000-00000000000c',
          },
        ],
      };

      // On the chip rather than fetched when the card is opened out: the board
      // draws a legend as its own card, and a spinner inside a card on a board
      // is a worse answer than the rows it is hiding.
      expect(cardChipSchema.safeParse(chip).success).toBe(true);

      // And the absence is a fact, not a maybe: every chip says which it is.
      expect(cardChipSchema.safeParse({ ...chip, isLegend: undefined }).success).toBe(false);
    });

    it('THEN a type named rather than carried whole is refused at the boundary', () => {
      // The chip draws the type from what it carries, so a bare name would be a
      // chip with no colour and an id no filter could match.
      const chip = {
        id: '018f0000-0000-7000-8000-00000000000a',
        cardKey: 'DRCH-XXX-1',
        type: 'epic',
        title: 'Something new',
        priority: null,
        points: null,
        dueOn: null,
        blocked: false,
        estimateMinutes: null,
        loggedMinutes: 0,
        closed: false,
        assignee: null,
        isLegend: false,
        gathers: [],
      };

      expect(cardChipSchema.safeParse(chip).success).toBe(false);
    });
  });

  describe('WHEN the board is asked for', () => {
    it('THEN it is addressed by the same slug the project is', () => {
      expect(boardViewQuery.paramsSchema.parse({ slug: 'drowned-reach' })).toEqual({
        slug: 'drowned-reach',
      });
      expect(boardViewQuery.paramsSchema.safeParse({ slug: 'Drowned Reach' }).success).toBe(false);
    });

    it('THEN a board can be named, or left out for the main one', () => {
      const boardId = '00000000-0000-4000-8000-00000000b0a2';

      expect(boardViewQuery.paramsSchema.parse({ slug: 'drowned-reach', boardId })).toEqual({
        slug: 'drowned-reach',
        boardId,
      });
      // An address is not a place to put anything but an id.
      expect(
        boardViewQuery.paramsSchema.safeParse({ slug: 'drowned-reach', boardId: 'QOL sprint' })
          .success,
      ).toBe(false);
    });

    it('THEN a list returns a bounded number of cards', () => {
      // An unbounded board query is how one enormous backlog takes the screen
      // down for everybody looking at that project.
      expect(MAXIMUM_CARDS_PER_LIST).toBeGreaterThan(0);
      expect(MAXIMUM_CARDS_PER_LIST).toBeLessThanOrEqual(500);
    });
  });

  describe('WHEN the board and the list are searched', () => {
    it('THEN both take the same search, with the spaces around it trimmed', () => {
      expect(
        boardViewQuery.paramsSchema.parse({ slug: 'drowned-reach', search: '  winch ' }),
      ).toEqual({ slug: 'drowned-reach', search: 'winch' });
      expect(taskListQuery.paramsSchema.parse({ slug: 'drowned-reach', search: '31' })).toEqual({
        slug: 'drowned-reach',
        search: '31',
      });
    });

    it('THEN no search at all is every card, as it always was', () => {
      expect(taskSearchSchema.parse(undefined)).toBeUndefined();
      expect(taskSearchSchema.parse('   ')).toBe('');
    });

    it('THEN a search longer than anybody types to find a card is refused', () => {
      expect(taskSearchSchema.safeParse('x'.repeat(MAXIMUM_TASK_SEARCH_LENGTH)).success).toBe(true);
      expect(taskSearchSchema.safeParse('x'.repeat(MAXIMUM_TASK_SEARCH_LENGTH + 1)).success).toBe(
        false,
      );
    });
  });
});

describe('GIVEN the card panel contract', () => {
  describe('WHEN a card is synced with a GitHub issue', () => {
    it('THEN the issue is carried as the number people say and the page to open', () => {
      expect(
        externalIssueSchema.parse({ ref: '41', url: 'https://github.com/northwind/saltmarsh/41' }),
      ).toEqual({ ref: '41', url: 'https://github.com/northwind/saltmarsh/41' });
    });
  });

  describe('WHEN a card has no issue', () => {
    it('THEN the panel is told so in so many words, rather than left to guess', () => {
      expect(cardDetailViewSchema.shape.externalIssue.safeParse(null).success).toBe(true);
      expect(cardDetailViewSchema.shape.externalIssue.safeParse(undefined).success).toBe(false);
    });
  });
});
