// A write of a config file goes through the same gate as a database write, with its own checks left out.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, afterEach, describe, test } from 'node:test';
import * as z from 'zod/mini';
import { removeRoots } from './dashboard-fixtures.js';
import { WriteRefused, type ConfigWrite, type ConfigWriteCode } from './dashboard-write.js';
import { closeServices, createWriteStore, snapshot, startService, userConfigOf, type Editing } from './dashboard-write-fixtures.js';

after(async () => { await removeRoots(); });
afterEach(async () => { await closeServices(); });

const body = z.strictObject({ name: z.string() });

/** A config write that answers what a test says, and records what it got. */
const fake = (answer: (input: { name: string }) => Promise<{ code: ConfigWriteCode }> = async () => ({ code: 'written' })) => {
  const calls: Array<Parameters<ConfigWrite<{ name: string }>['run']>> = [];
  const write: ConfigWrite<{ name: string }> = { body, run: (...args) => { calls.push(args); return answer(args[0]); } };
  return { write, calls };
};

const setup = async (write: ConfigWrite, editing: Editing = {}) => {
  const store = await createWriteStore();
  const service = await startService(store, { writes: { setting: write }, ...editing });
  return { store, ...service };
};

describe('a write of a config file', () => {
  test('runs with the paths, one time, and the folder of the backups', async () => {
    const { write, calls } = fake();
    const before = Date.now();
    const service = await setup(write);
    assert.deepEqual(await service.write('setting', { name: 'a' }), { status: 200, body: { done: true } });
    const [input, context] = calls[0]!;
    assert.deepEqual(input, { name: 'a' });
    assert.equal(context.paths.magicContextUserConfig, userConfigOf(service.store));
    assert.equal(context.backupDir, path.join(service.store.data, 'config-backups'));
    assert.ok(context.now >= before && context.now <= Date.now());
  });

  test('needs no database and no SQLite that can write', async () => {
    const service = await setup(fake().write, { sqliteVersion: '3.40.0' });
    await fs.rm(service.store.file);
    assert.deepEqual(await service.write('setting', { name: 'a' }), { status: 200, body: { done: true } });
  });

  test('passes the checks of the setting, the method and the body', async () => {
    const { write, calls } = fake();
    const off = await setup(write, { readSettings: async () => ({}) });
    assert.deepEqual(await off.write('setting', { name: 'a' }), { status: 403, body: { error: 'editing-off' } });
    const unreadable = await setup(write, { readSettings: async () => { throw new Error('gone'); } });
    assert.deepEqual(await unreadable.write('setting', { name: 'a' }), { status: 503, body: { error: 'setting-unreadable' } });
    const on = await setup(write);
    for (const sent of [{}, { name: 1 }, { name: 'a', path: '/etc/passwd' }]) {
      assert.deepEqual(await on.write('setting', sent), { status: 400, body: { error: 'invalid-request' } });
    }
    assert.equal((await on.write('setting', { name: 'a' }, { 'content-type': 'text/plain' })).status, 415);
    assert.equal((await on.write('setting', { name: 'x'.repeat(70_000) })).status, 413);
    assert.equal((await on.send('GET', '/dashboard/write/setting')).status, 404);
    assert.equal(calls.length, 0);
  });

  test('answers with a code of the page for each answer of the config writer', async () => {
    const codes: Record<ConfigWriteCode, [number, object]> = {
      written: [200, { done: true }],
      unchanged: [200, { done: true }],
      invalid_request: [400, { error: 'invalid-request' }],
      key_refused: [409, { error: 'not-allowed' }],
      value_refused: [409, { error: 'not-allowed' }],
      changed: [409, { error: 'changed' }],
      unreadable: [409, { error: 'file-not-editable' }],
      too_large: [409, { error: 'file-not-editable' }],
      unparsable: [409, { error: 'file-not-editable' }],
      duplicate_key: [409, { error: 'file-not-editable' }],
      shape_mismatch: [409, { error: 'file-not-editable' }],
      link_refused: [409, { error: 'file-not-editable' }],
      legacy_config: [409, { error: 'file-not-editable' }],
      backup_failed: [500, { error: 'copy-failed' }],
      write_failed: [500, { error: 'write-failed' }],
    };
    const service = await setup(fake(async ({ name }) => ({ code: name as ConfigWriteCode })).write);
    for (const [name, [status, sent]] of Object.entries(codes)) {
      assert.deepEqual(await service.write('setting', { name }), { status, body: sent }, name);
    }
  });

  test('can refuse by itself, and does not claim that nothing changed when it breaks', async () => {
    const service = await setup(fake(async ({ name }) => {
      if (name === 'refuse') throw new WriteRefused('not-allowed');
      if (name === 'break') throw new Error('broken');
      return { code: 'a code of a later writer' as ConfigWriteCode };
    }).write);
    assert.deepEqual(await service.write('setting', { name: 'refuse' }), { status: 409, body: { error: 'not-allowed' } });
    // The page shows a text without a code as an unknown result.
    assert.deepEqual(await service.write('setting', { name: 'break' }), { status: 500, body: { error: 'result-unknown' } });
    assert.deepEqual(await service.write('setting', { name: 'other' }), { status: 500, body: { error: 'result-unknown' } });
  });

  test('is refused without a folder for its backup', async () => {
    const { write, calls } = fake();
    const service = await setup(write, { dataDirectory: undefined });
    assert.deepEqual(await service.write('setting', { name: 'a' }), { status: 500, body: { error: 'copy-failed' } });
    assert.equal(calls.length, 0);
  });

  test('keeps its backup until it is done: a clear waits', async () => {
    let release = () => {};
    const released = new Promise<void>((resolve) => { release = resolve; });
    let ran = false;
    let started = () => {};
    const running = new Promise<void>((resolve) => { started = () => { ran = true; resolve(); }; });
    let kept: boolean | null = null;
    const write: ConfigWrite<{ name: string }> = {
      body,
      run: async (_input, { backupDir }) => {
        await fs.mkdir(backupDir, { recursive: true });
        const backup = path.join(backupDir, 'one.bak');
        await fs.writeFile(backup, 'old');
        started();
        await released;
        kept = await fs.stat(backup).then(() => true, () => false);
        return { code: 'written' };
      },
    };
    const service = await setup(write);
    const writing = service.write('setting', { name: 'a' });
    await Promise.race([running, writing]);
    assert.equal(ran, true);
    let cleared = false;
    const clearing = service.write('recovery-clear', {}).then((answer) => { cleared = true; return answer; });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(cleared, false);
    release();
    assert.deepEqual(await writing, { status: 200, body: { done: true } });
    assert.deepEqual(await clearing, { status: 200, body: { done: true } });
    assert.equal(kept, true);
    assert.deepEqual(await snapshot(service.store.data), {});
  });
});
