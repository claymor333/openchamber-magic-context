// The Cache view takes the colours and controls of styles-shared.ts and has its own sheet. All sheets of
// the page are on the page together, so neither may change what the other draws for its views.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { cacheStyles } from '../dashboard/styles-cache.js';
import { sharedStyles } from '../dashboard/styles-shared.js';

const folder = new URL('../dashboard/', import.meta.url);
const files = readdirSync(folder).filter((file) => file.endsWith('.ts'));
/** The files that draw the elements of the Cache view. */
const CACHE_FILES = /^(controller-cache|view-cache|cache-.*|dom)\.ts$/;

/** The words of the string literals in the files: more than the class names that they give, never fewer. */
const words = (names: string[]): Set<string> => new Set(names.flatMap((file) =>
  [...readFileSync(new URL(file, folder), 'utf8').matchAll(/'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)]
    .flatMap((literal) => (literal[1] ?? literal[2] ?? '').replace(/\$\{[^}]*\}/g, ' ').split(/[\s.]+/))));

type Rule = { selector: string; media: boolean; properties: string[] };

const rules = (styles: string): Rule[] => {
  const found: Rule[] = [];
  const stack: string[] = [];
  let text = '';
  for (const character of styles.replace(/\/\*[\s\S]*?\*\//g, '')) {
    if (character === '{') {
      stack.push(text.trim());
      text = '';
    } else if (character === '}') {
      const head = stack.pop()!;
      if (!head.startsWith('@')) {
        const properties = text.split(';').map((declaration) => declaration.split(':')[0]!.trim()).filter(Boolean);
        for (const selector of head.split(/,(?![^()]*\))/)) found.push({ selector: selector.trim(), media: stack.some((outer) => outer.startsWith('@')), properties });
      }
      text = '';
    } else text += character;
  }
  return found;
};

describe('dashboard Cache view styles', () => {
  test('stay inside the Cache view, which alone has its class', () => {
    assert.ok(rules(cacheStyles).length > 50, 'the sheet has rules');
    assert.deepEqual(rules(cacheStyles).filter((rule) => !/^\.mcd(?![\w-])/.test(rule.selector)).map((rule) => rule.selector), []);
    assert.deepEqual(files.filter((file) => !file.startsWith('styles-') && words([file]).has('mcd')), ['controller-cache.ts']);
  });

  test('are changed by no sheet but the shared one', async () => {
    const drawn = words(files.filter((file) => CACHE_FILES.test(file)));
    const open: string[] = [];
    let sheets = 0;
    for (const file of files.filter((name) => /^styles-(?!cache|shared)/.test(name))) {
      const sheet = await import(new URL(file.replace(/\.ts$/, '.js'), folder).href) as Record<string, unknown>;
      for (const styles of Object.values(sheet).filter((value): value is string => typeof value === 'string')) {
        sheets += 1;
        // A rule cannot reach the view when it asks for a class that the view does not draw.
        open.push(...rules(styles).map((rule) => rule.selector)
          .filter((selector) => selector !== 'body' && selector !== '#root' && (selector.includes('.mcd')
            || ![...selector.replace(/:(not|is)\([^)]*\)/g, '').matchAll(/\.([A-Za-z_][\w-]*)/g)].some(([, name]) => !drawn.has(name!))))
          .map((selector) => `${file}: ${selector}`));
      }
    }
    assert.ok(sheets >= 8, `${sheets} sheets`);
    assert.deepEqual(open, []);
  });

  test('set nothing that a shared rule of the same element already sets', () => {
    // Every shared rule that reaches the Cache view names it in `:is(…)`; every other one asks for another view.
    const shared = rules(sharedStyles);
    assert.deepEqual(shared.filter((rule) => !/^(:root|:is\([^)]*\)|\.mc[sp](?![\w-]))/.test(rule.selector)).map((rule) => rule.selector), []);
    const own = rules(cacheStyles).filter((rule) => !rule.media);
    const twice = shared.filter((rule) => /^:is\([^)]*\.mcd[,)]/.test(rule.selector)).flatMap((rule) => {
      const selector = rule.selector.replace(/^:is\([^)]*\)/, '.mcd');
      return own.filter((other) => other.selector === selector)
        .flatMap((other) => other.properties.filter((property) => rule.properties.includes(property)).map((property) => `${selector} { ${property} }`));
    });
    assert.deepEqual(twice, []);
  });
});
