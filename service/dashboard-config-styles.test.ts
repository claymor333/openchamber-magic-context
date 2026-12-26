// The section tabs of a narrow page are a strip that scrolls sideways. Such a box also cuts off what
// reaches above and below it, such as the focus ring of a tab.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { configStyles } from '../dashboard/styles-config.js';
import { sharedStyles } from '../dashboard/styles-shared.js';

describe('dashboard config section tabs', () => {
  test('have room for the focus ring inside the strip that scrolls', () => {
    const ring = /:focus-visible \{ outline: (\d+)px [^;]*; outline-offset: (\d+)px; \}/.exec(sharedStyles)!;
    const strip = /\.mc-config \.config-section-index \{([^}]*)\}/.exec(configStyles)![1]!;
    assert.match(strip, /overflow-x: auto/);
    assert.ok(Number(/padding: (\d+)px;/.exec(strip)?.[1] ?? 0) >= Number(ring[1]) + Number(ring[2]));
  });
});
