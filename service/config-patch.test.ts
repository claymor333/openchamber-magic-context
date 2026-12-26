import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { patchConfig } from './config-patch.js';
import { parseJsonc } from './dashboard-config.js';

describe('config patch: speed', () => {
  test('removes the last setting of a line in linear time after a long run of spaces', () => {
    const spaces = ' '.repeat(100_000);
    const started = performance.now();
    const result = patchConfig(`{ "unlisted":${spaces}1, "language": "de" }\n`, parseJsonc, [{ path: ['language'], remove: true }]);
    const took = performance.now() - started;
    assert.deepEqual(result, { text: `{ "unlisted":${spaces}1 }\n` });
    assert.ok(took < 1000, `took ${Math.round(took)} ms`);
  });
});
