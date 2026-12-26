// The section tabs of a narrow page are a strip that scrolls sideways. Such a box also cuts off what
// reaches above and below it, such as the focus ring of a tab.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { configStyles } from '../dashboard/styles-config.js';
import { configEditStyles } from '../dashboard/styles-config-edit.js';
import { sharedStyles } from '../dashboard/styles-shared.js';

describe('dashboard config section tabs', () => {
  test('have room for the focus ring inside the strip that scrolls', () => {
    const ring = /:focus-visible \{ outline: (\d+)px [^;]*; outline-offset: (\d+)px; \}/.exec(sharedStyles)!;
    const strip = /\.mc-config \.config-section-index \{([^}]*)\}/.exec(configStyles)![1]!;
    assert.match(strip, /overflow-x: auto/);
    assert.ok(Number(/padding: (\d+)px;/.exec(strip)?.[1] ?? 0) >= Number(ring[1]) + Number(ring[2]));
  });
});

// With editing on, the rows of a setting are those of dashboard v0.21.7 (config-editor.css).
describe('dashboard config rows with editing on', () => {
  const rule = (css: string, selector: string) => new RegExp(`${selector.replace(/[.[\]()*+?^$|\\]/g, '\\$&')} \\{([^}]*)\\}`).exec(css)?.[1] ?? '';
  const container = (css: string, query: string) => css.slice(css.indexOf(`@container config-section (${query})`)).split('\n@')[0]!.split('\n}')[0]!;

  test('put the name and the description on the left, the control on the right, and a line between rows', () => {
    const row = rule(configEditStyles, '.mc-config .config-editing .config-field');
    assert.match(row, /grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1\.3fr\);/);
    assert.match(row, /gap: 4px 24px;/);
    assert.match(row, /padding: 14px 0;/);
    assert.match(row, /border-bottom: 1px solid var\(--border\);/);
    assert.match(rule(configEditStyles, '.mc-config .config-editing .config-field > .config-field-header'), /grid-column: 1; grid-row: 1;/);
    assert.match(rule(configEditStyles, '.mc-config .config-editing .config-field > .config-field-desc'), /grid-column: 1; grid-row: 2;/);
    assert.match(rule(configEditStyles, '.mc-config .config-editing .config-field > .config-control'), /grid-column: 2; grid-row: 1 \/ span 3;/);
  });

  test('take the widths of v0.21.7 where the panel has the room for them', () => {
    assert.match(container(configEditStyles, 'min-width: 640px'), /grid-template-columns: minmax\(0, 1fr\) minmax\(320px, 1\.3fr\);/);
    assert.match(configEditStyles, /\.mc-config \.config-editing \.config-field > :is\(\.config-switched, \.config-numeric\) \{[^}]*width: 156px; justify-self: end;/);
  });

  test('put the control below the text on a narrow panel, so that nothing is cut', () => {
    const narrow = container(configEditStyles, 'max-width: 440px');
    assert.match(narrow, /\.mc-config \.config-editing \.config-field \{ grid-template-columns: minmax\(0, 1fr\); \}/);
    assert.match(narrow, /grid-column: 1; grid-row: auto;/);
    assert.match(narrow, /width: 100%; justify-self: stretch;/);
    // The control comes after the name and the description, although the page has it between them.
    assert.match(narrow, /\.config-field > \.config-control \{ order: 1; \}/);
  });

  test('stack the task table on a narrow panel, so that nothing is cut', () => {
    // Beside the menu of OpenChamber the panel is 520 px wide on a 1280 px screen: the table stays there.
    assert.doesNotMatch(configEditStyles, /max-width: 560px/);
    const narrow = container(configEditStyles, 'max-width: 440px');
    assert.match(narrow, /\.config-task-table :is\(tbody, tr, td\) \{ display: block; \}/);
    assert.match(narrow, /\.config-task-table thead \{ display: none; \}/);
    assert.match(rule(configEditStyles, '.mc-config .config-editing .config-task-table'), /width: 100%;/);
    assert.match(configEditStyles, /\.config-task-table tr\[hidden\] \{ display: none; \}/);
  });

  test('keep a switch that cannot be changed beside its word, and a list in a task detail at its own height', () => {
    assert.match(configEditStyles, /\.config-field > \.config-switched:has\(> \.toggle-slider\) \{ flex-direction: row; gap: 8px; \}/);
    // `flex-basis` of a field would be its height in the column of the detail.
    assert.match(rule(configEditStyles, '.mc-config .config-editing .config-task-param > .config-edit'), /flex: none;/);
  });

  test('leave the raw keys hidden until Show config keys is on', () => {
    // A rule for every `code` of the table would show the keys although the switch is off.
    for (const [, selectors, body] of configEditStyles.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/display:/.test(body!)) continue;
      assert.doesNotMatch(selectors!, /(?:^|[\s>])code(?![\w-])|\.config-field-key/, selectors);
    }
  });

  test('change nothing of the page with editing off', () => {
    for (const found of configEditStyles.matchAll(/^\s*([^@{}\n][^{}\n]*)\{/gm)) {
      for (const selector of found[1]!.split(/,(?![^()]*\))/)) assert.match(selector.trim(), /^\.mc-config \.config-editing\b/, selector);
    }
  });
});
