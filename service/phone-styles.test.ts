// The rules that keep the panel and Work Status usable on a phone. A desktop must not change.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import fs from 'node:fs/promises';

const styles = async (file: string) => (await fs.readFile(new URL(`../${file}`, import.meta.url), 'utf8')).replace(/\s+/g, ' ');
const touch = (css: string) => css.slice(css.indexOf('@media (pointer: coarse) {'));

describe('phone layout', () => {
  test('wraps a session title without spaces instead of pushing the panel sideways', async () => {
    assert.match(await styles('panel/index.html'), /\.mc-card > \.mc-muted \{ overflow-wrap: anywhere; \}/);
  });

  test('keeps the Work Status width when its content overflows for a moment', async () => {
    // The height fit measures with every row shown. A scrollbar would narrow the text and change the height,
    // and the frame would change size without end.
    assert.match(await styles('status/index.html'), /html \{ scrollbar-width: none; \}/);
  });

  test('gives Open details a height that a finger can press', async () => {
    assert.match(touch(await styles('status/index.html')), /^@media \(pointer: coarse\) \{ \.mc-open \{ min-height: 40px; padding: 0 12px; \} \}/);
  });

  // At a large interface font, the line and the two columns of the card are wider than the section.
  test('lets the card wrap its lines and its legend when the text is large', async () => {
    const css = await styles('card-view.ts');
    assert.match(css, /\.mc-context \.mc-item \{ display: flex; flex-wrap: wrap;/);
    assert.match(css, /\.mc-context \.mc-legend \{ display: grid; grid-template-columns: repeat\(auto-fit, minmax\(min\(100%, max\(8em, 40%\)\), 1fr\)\);/);
  });

  // In German at the normal size, "Unterhaltung" and its tokens do not fit in half the width.
  test('puts the tokens of a part under its name instead of breaking the name', async () => {
    const css = await styles('card-view.ts');
    assert.match(css, /\.mc-context \.mc-key \{ display: flex; flex-wrap: wrap; align-content: flex-start;/);
    // The dot stays on the line of the name.
    assert.match(css, /\.mc-context \.mc-key-name \{ min-width: 0; max-width: calc\(100% - 1\.2em\);/);
  });

  // The text size comes from the host. A touch screen alone says nothing about the layout.
  for (const file of ['status/index.html', 'panel/index.html', 'card-view.ts']) {
    test(`takes every text size of ${file} from the host, not from the pointer`, async () => {
      const css = await styles(file);
      const sizes = [...css.matchAll(/font-size: ([^;}]+)/g)].map((match) => match[1]!);
      assert.ok(sizes.length > 0);
      assert.deepEqual(sizes.filter((size) => !/var\(--mc-(row|small), 1[0-4]px\)/.test(size)), []);
      for (const block of css.match(/@media \(pointer: coarse\) \{(?:[^{}]|\{[^{}]*\})*\}/g) ?? []) assert.ok(!/font-size|\.mc-icon/.test(block), block);
    });
  }
});
