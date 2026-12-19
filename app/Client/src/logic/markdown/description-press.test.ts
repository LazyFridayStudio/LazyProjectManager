// @vitest-environment jsdom
//
// A DOM, because what a click means is read off what it landed on, and the
// description it lands in is the HTML `renderMarkdown` makes — the same one
// the panel draws.

import { describe, expect, it } from 'vitest';

import { readDescriptionPress } from './description-press.js';
import { renderMarkdown } from './render-markdown.js';

/** A description as the panel draws it, and the first element matching a selector in it. */
function drawn(source: string): { readonly within: Element; find: (selector: string) => Element } {
  const within = document.createElement('div');
  within.innerHTML = renderMarkdown(source);

  return {
    within,
    find: (selector) => {
      const found = within.querySelector(selector);

      if (found === null) {
        throw new Error(`Nothing matching ${selector} in the description.`);
      }

      return found;
    },
  };
}

describe('GIVEN a description that may be changed by clicking it', () => {
  describe('WHEN the words themselves are clicked', () => {
    it('THEN it opens for editing', () => {
      const { within, find } = drawn('The roof reads as a **hat**.');

      expect(readDescriptionPress({ target: find('strong'), within, selected: '' })).toEqual({
        kind: 'edit',
      });
    });
  });

  describe('WHEN a link in it is clicked', () => {
    it('THEN the link is followed, and nothing starts editing', () => {
      const { within, find } = drawn('See [the brief](https://docs.example.test/brief).');

      expect(readDescriptionPress({ target: find('a'), within, selected: '' })).toEqual({
        kind: 'follow',
      });
    });

    it('THEN a press on something inside the link is still the link', () => {
      const { within, find } = drawn('See [the **whole** brief](https://docs.example.test/brief).');

      expect(readDescriptionPress({ target: find('a strong'), within, selected: '' })).toEqual({
        kind: 'follow',
      });
    });

    it('THEN a picture that is a link is the link', () => {
      const { within, find } = drawn(
        '[![Sheet](/api/f/018f "center 1")](https://depot.example.test)',
      );

      expect(readDescriptionPress({ target: find('img'), within, selected: '' })).toEqual({
        kind: 'follow',
      });
    });
  });

  describe('WHEN a picture in it is clicked', () => {
    it('THEN the picture opens, and nothing starts editing', () => {
      const { within, find } = drawn('![Silhouette](/api/f/018f "left 0.5")');

      expect(readDescriptionPress({ target: find('img'), within, selected: '' })).toEqual({
        kind: 'open',
        url: '/api/f/018f',
      });
    });
  });

  describe('WHEN somebody has just selected some of it to copy', () => {
    it('THEN the click that ended the selection does not start editing', () => {
      const { within, find } = drawn('The roof reads as a hat.');

      expect(readDescriptionPress({ target: find('p'), within, selected: 'roof' })).toEqual({
        kind: 'nothing',
      });
    });
  });

  describe('WHEN the click landed outside the description', () => {
    it('THEN it is not the description’s to answer', () => {
      const { within } = drawn('The roof reads as a hat.');
      const elsewhere = document.createElement('a');

      elsewhere.href = 'https://example.test';

      expect(readDescriptionPress({ target: elsewhere, within, selected: '' })).toEqual({
        kind: 'nothing',
      });
    });
  });
});
