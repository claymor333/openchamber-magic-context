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

  test('does not print the panel footer below 11px on a phone', async () => {
    assert.match(touch(await styles('panel/index.html')), /^@media \(pointer: coarse\) \{ \.mc-footer \{ font-size: 11px; \} \}/);
  });
});
