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

  test('declares the Allow editing setting, off by default, on a host that has settings', async () => {
    const { openchamber } = await json('package.json');
    // OpenChamber 2.11.1 is the first host with contributes.settings. An older one drops it.
    assert.equal(openchamber.engines.openchamber, '>=2.11.1');
    const result = parseManifestJson(await fs.readFile(new URL('package.json', root), 'utf8'));
    assert.ok(result.ok);
    const fields = result.manifest.contributes.settings?.flatMap((section) => section.fields);
    assert.deepEqual(fields?.map(({ id, type, default: value }: { id: string; type: string; default?: unknown }) => ({ id, type, default: value })),
      [{ id: 'allow-editing', type: 'boolean', default: false }]);
  });

  test('names the Work Status section Magic Context and keeps its place', async () => {
    const manifest = JSON.parse(await fs.readFile(new URL('../package.json', import.meta.url), 'utf8'));
    assert.deepEqual(manifest.openchamber.contributes.statusSection, { entry: 'status/index.html', title: 'Magic Context', height: 160 });
  });

  test('opens the panel on a phone too', async () => {
    // Without panel.mobile the phone shows no panel tab and openSurface rejects.
    const { openchamber } = await json('package.json');
    assert.equal(openchamber.contributes.panel.mobile, true);
  });

  test('declares a manifest that the pinned SDK accepts', async () => {
    const result = parseManifestJson(await fs.readFile(new URL('package.json', root), 'utf8'));
    assert.equal(result.ok, true, JSON.stringify(result));
  });
});
