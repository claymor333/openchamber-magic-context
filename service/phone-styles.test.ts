// The rules that keep the panel and Work Status usable on a phone. A desktop must not change.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import fs from 'node:fs/promises';
import { GUEST_SCROLLBAR_CSS } from '@openchamber/sdk';

const styles = async (file: string) => (await fs.readFile(new URL(`../${file}`, import.meta.url), 'utf8')).replace(/\s+/g, ' ');
const touch = (css: string) => css.slice(css.indexOf('@media (pointer: coarse) {'));

// What Chromium gives the root element of a frame for one property. OpenChamber puts its stylesheet after the page,
// so a host rule wins a tie. Rules inside @supports and @media count as applying.
function onRoot(css: string, property: string, states: string[]) {
  let winner = { value: '', weight: -1 };
  for (const [, selectors, body] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const value = new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`).exec(body!)?.[1]?.trim();
    if (!value) continue;
    for (const selector of selectors!.split(',').map((part) => part.trim())) {
      const parts = /^(\*|html)?((?::root|:hover|\[data-oc-scrolling\])*)$/.exec(selector);
      assert.ok(parts, `the test cannot tell whether "${selector}" matches the root element`);
      const wanted = parts[2]!.match(/:root|:hover|\[data-oc-scrolling\]/g) ?? [];
      if (!wanted.every((part) => part === ':root' || states.includes(part))) continue;
      const weight = wanted.length * 10 + (parts[1] === 'html' ? 1 : 0);
      if (weight >= winner.weight) winner = { value, weight };
    }
  }
  return winner.value;
}

describe('phone layout', () => {
  test('wraps a session title without spaces instead of pushing the panel sideways', async () => {
    assert.match(await styles('panel/index.html'), /\.mc-card > \.mc-muted \{ overflow-wrap: anywhere; \}/);
  });

  // The height fit measures with every row shown. A scrollbar would narrow the text and change the height,
  // and the frame would change size without end. The host style brings one back on hover and during a scroll.
  for (const states of [[], [':hover'], ['[data-oc-scrolling]'], [':hover', '[data-oc-scrolling]']]) {
    test(`keeps the Work Status section without a scrollbar ${states.length ? `with ${states.join(' and ')}` : 'at rest'}`, async () => {
      const page = await fs.readFile(new URL('../status/index.html', import.meta.url), 'utf8');
      const own = [...page.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((match) => match[1]).join('\n');
      assert.equal(onRoot(`${own}\n${GUEST_SCROLLBAR_CSS}`, 'scrollbar-width', states), 'none');
    });
  }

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
