// The style sheets of all project tabs are on the page together. A rule of one tab must therefore name
// something that only that tab draws; a rule that several tabs need belongs to styles-project.ts.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { projectTabs } from '../dashboard/project-tabs.js';
import { dreamerStyles } from '../dashboard/styles-dreamer.js';
import { memoryStyles } from '../dashboard/styles-memories.js';
import { primerStyles } from '../dashboard/styles-primers.js';
import { sessionStyles } from '../dashboard/styles-sessions.js';

/** Each tab's sheet, and the files that draw its elements. */
const TABS: Record<string, { styles: string; files: RegExp }> = {
  sessions: { styles: sessionStyles, files: /^(controller-sessions?|view-sessions|session-.*)\.ts$/ },
  memories: { styles: memoryStyles, files: /^(controller-memories|view-memories|memory-.*)\.ts$/ },
  dreamer: { styles: dreamerStyles, files: /^(controller-dreamer|view-dreamer|dreamer-rules|dreamer-editing)\.ts$/ },
  primers: { styles: primerStyles, files: /^(controller-primers|view-primers)\.ts$/ },
};
/** Files whose elements any tab can have on screen. */
const PAGE_FILES = /^(project-page|dom|view-badges|icons)\.ts$/;

const folder = new URL('../dashboard/', import.meta.url);

/** The words of the string literals in the files: more than the class names that they give, never fewer. */
const words = (files: RegExp): Set<string> => new Set(readdirSync(folder).filter((file) => files.test(file)).flatMap((file) =>
  [...readFileSync(new URL(file, folder), 'utf8').matchAll(/'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)]
    .flatMap((literal) => (literal[1] ?? literal[2] ?? '').replace(/\$\{[^}]*\}/g, ' ').split(/[\s.]+/))));

const selectors = (styles: string): string[] => [...styles.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)]
  .map((match) => match[1]!.trim())
  .filter((head) => !head.startsWith('@'))
  .flatMap((head) => head.split(/,(?![^()]*\))/).map((selector) => selector.trim()));

describe('dashboard project tab styles', () => {
  test('cover every tab of the project page', () => {
    const page = { locale: () => 'en' as const } as never;
    Object.assign(globalThis, { document: { createElement: () => ({ setAttribute: () => undefined, addEventListener: () => undefined, append: () => undefined }) } });
    const project = { identity: 'git:aaaa' } as never;
    assert.deepEqual(projectTabs.map((create) => create(page, project).id), Object.keys(TABS));
  });

  for (const [tab, { styles, files }] of Object.entries(TABS)) {
    test(`no rule of the ${tab} tab changes an element of another tab`, () => {
      const own = words(files);
      const others = [...Object.entries(TABS).filter(([name]) => name !== tab).map(([, other]) => words(other.files)), words(PAGE_FILES)];
      const open = selectors(styles).filter((selector) => ![...selector.replace(/:not\([^)]*\)/g, '').matchAll(/\.([A-Za-z_][\w-]*)/g)]
        .some(([, name]) => own.has(name!) && !others.some((other) => other.has(name!))));
      assert.ok(selectors(styles).length > 0, 'the sheet has rules');
      assert.deepEqual(open, [], 'rules that can match another tab');
    });
  }
});
