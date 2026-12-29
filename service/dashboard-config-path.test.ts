// The config writer behind the gate, on a synthetic file, through a write that only this test
// registers. The routes of the settings page are tested in dashboard-settings.test.ts.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, afterEach, describe, test } from 'node:test';
import * as z from 'zod/mini';
import { configToken, writeConfig } from './config-writer.js';
import { removeRoots } from './dashboard-fixtures.js';
import type { ConfigWrite } from './dashboard-write.js';
import { closeServices, createWriteStore, snapshot, startService, userConfigOf, type Editing } from './dashboard-write-fixtures.js';

after(async () => { await removeRoots(); });
afterEach(async () => { await closeServices(); });

const TEXT = '{\n  // kept as it is\n  "sqlite": { "mmap_size_mb": 32 }\n}\n';
type Input = { token: string; key: string; value: number };

const setup = async (editing: Editing = {}) => {
  const store = await createWriteStore();
  const file = userConfigOf(store);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, TEXT, { mode: 0o600 });
  const target = (configPath: string) => ({ scope: 'user' as const, path: configPath, home: store.root });
  const setting: ConfigWrite<Input> = {
    body: z.strictObject({ token: z.string(), key: z.string(), value: z.number() }),
    run: ({ token, key, value }, { paths, backupDir }) => writeConfig({ target: target(paths.magicContextUserConfig!), token, changes: [{ path: key.split('.'), value }], backupDir }),
  };
  const { write, send } = await startService(store, { writes: { setting }, ...editing });
  const taken = await configToken(target(file));
  assert.equal(taken.code, 'ok');
  const change = (key = 'sqlite.mmap_size_mb', value = 64) => write('setting', { token: (taken as { token: string }).token, key, value });
  const copies = async () => (await send('GET', '/dashboard/editing')).body.copies;
  return { store, file, change, write, copies, backups: path.join(store.data, 'config-backups') };
};

describe('a config write through the gate', () => {
  test('changes the one setting, keeps the old file, and counts and clears that copy', async () => {
    const { file, change, write, copies, backups, store } = await setup();
    assert.equal(await copies(), 0);
    assert.deepEqual(await change(), { status: 200, body: { done: true } });
    assert.equal(await fs.readFile(file, 'utf8'), TEXT.replace('32', '64'));
    const kept = await fs.readdir(backups, { recursive: true, withFileTypes: true });
    const files = kept.filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name));
    assert.equal(files.length, 1);
    assert.equal(await fs.readFile(files[0]!, 'utf8'), TEXT);
    assert.equal((await fs.stat(files[0]!)).mode & 0o777, 0o600);
    assert.equal(await copies(), 1);
    assert.deepEqual(await write('recovery-clear', {}), { status: 200, body: { done: true } });
    assert.equal(await copies(), 0);
    assert.deepEqual(await snapshot(store.data), {});
  });
});
