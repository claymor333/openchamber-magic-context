// The words of the Work Status card in every locale.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { cardText, countText } from '../card-copy.js';
import { supportedLocales } from '../command-view.js';

const english = cardText('en');
// Words that a language takes over from English.
const same: Record<string, string[]> = {
  de: ['system', 'dreamer', 'cache', 'tools'], es: ['dreamer'], fr: ['conversation', 'dreamer', 'cache', 'sections', 'notes'], ja: ['dreamer'], ko: ['dreamer'],
  pl: ['system', 'dreamer'], 'pt-BR': ['dreamer', 'cache'], tr: ['dreamer'], uk: ['dreamer'], 'zh-CN': ['dreamer'], 'zh-TW': ['dreamer'],
};

describe('Work Status card copy', () => {
  test('has every text in every locale', () => {
    for (const locale of supportedLocales) {
      const text = cardText(locale);
      assert.deepEqual(Object.keys(text).sort(), Object.keys(english).sort(), locale);
      for (const [key, value] of Object.entries(text)) {
        assert.ok(JSON.stringify(value).length > 2, `${locale} ${key}`);
        if (locale !== 'en' && !same[locale]!.includes(key)) assert.notDeepEqual(value, english[key as keyof typeof english], `${locale} ${key}`);
      }
    }
  });

  test('counts in the plural form of the language', () => {
    assert.equal(countText('en', 'sections', 1), '1 section');
    assert.equal(countText('en', 'sections', 38), '38 sections');
    assert.equal(countText('en', 'memories', 1), '1 memory');
    assert.equal(countText('en', 'notes', 0), '0 notes');
    assert.equal(countText('uk', 'notes', 2), '2 нотатки');
    assert.equal(countText('uk', 'notes', 5), '5 нотаток');
    assert.equal(countText('pl', 'sections', 22), '22 sekcje');
    for (const locale of supportedLocales) {
      for (const kind of ['sections', 'memories', 'notes'] as const) {
        for (const count of [0, 1, 2, 5, 22]) assert.ok(countText(locale, kind, count).includes(String(count)), `${locale} ${kind} ${count}`);
      }
    }
  });
});
