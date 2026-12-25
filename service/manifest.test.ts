import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import fs from 'node:fs/promises';
import { parseManifestJson } from '@openchamber/sdk/schemas';

const root = new URL('../', import.meta.url);
const json = async (relative: string) => JSON.parse(await fs.readFile(new URL(relative, root), 'utf8'));

describe('extension manifest and SDK contract', () => {
  test('is built with the current plugin SDK', async () => {
    assert.equal((await json('package.json')).devDependencies['@openchamber/sdk'], '2.12.0');
    assert.equal((await json('node_modules/@openchamber/sdk/package.json')).version, '2.12.0');
  });

  test('declares a manifest that the pinned SDK accepts', async () => {
    const result = parseManifestJson(await fs.readFile(new URL('package.json', root), 'utf8'));
    assert.equal(result.ok, true, JSON.stringify(result));
  });
});
