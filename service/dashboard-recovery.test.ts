// The copies that are kept before a delete or a change of stored text, and how they are cleared.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, afterEach, describe, test } from 'node:test';
import { removeRoots } from './dashboard-fixtures.js';
import type { DataWrite } from './dashboard-write.js';
import { closeServices, createWriteStore, editWrite, entryToken, markWrite, snapshot, startService, type Editing } from './dashboard-write-fixtures.js';

after(async () => { await removeRoots(); });
afterEach(async () => { await closeServices(); });

type Store = Awaited<ReturnType<typeof createWriteStore>>;
const writes = { 'entry-edit': editWrite, 'entry-mark': markWrite };
const service = (store: Store, editing: Editing = {}) => startService(store, { writes, ...editing });
const edit = (store: Store, content: string, id = 1) => ({ id, version: entryToken.of(store.entry(id)!), content });

const recovery = (store: Store) => path.join(store.data, 'recovery');
const names = (folder: string) => fs.readdir(folder).then((found) => found.sort(), () => [] as string[]);
const mode = async (file: string) => (await fs.stat(file)).mode & 0o777;
const copyOf = async (store: Store, name: string) => JSON.parse(await fs.readFile(path.join(recovery(store), name), 'utf8'));

describe('a recovery copy', () => {
  test('is one private file for each action, with the whole old rows', async () => {
    const store = await createWriteStore();
    const { write } = await service(store);
    assert.equal((await write('entry-edit', edit(store, 'new'))).status, 200);
    assert.equal(store.entry(1)!.content, 'new');
    const [name, ...others] = await names(recovery(store));
    assert.deepEqual(others, []);
    assert.equal(await mode(recovery(store)), 0o700);
    assert.equal(await mode(path.join(recovery(store), name!)), 0o600);
    const copy = await copyOf(store, name!);
    assert.equal(copy.action, 'entry-edit');
    assert.ok(!Number.isNaN(Date.parse(copy.time)));
    assert.deepEqual(copy.kept, [{ table: 'entries', rows: [{ id: 1, project_path: 'git:aaaa', session_id: null, content: 'first', status: 'active' }] }]);
  });

  test('keeps a bytes column as base64', async () => {
    const store = await createWriteStore();
    const bytes: DataWrite<{ id: number; version: string }> = {
      ...markWrite,
      recovery: (database) => [{ table: 'entries', rows: database.all("SELECT X'00ff10' AS vector") }],
    };
    const { write } = await startService(store, { writes: { bytes } });
    await write('bytes', { id: 1, version: entryToken.of(store.entry(1)!) });
    const [name] = await names(recovery(store));
    assert.deepEqual((await copyOf(store, name!)).kept[0].rows, [{ vector: { base64: 'AP8Q' } }]);
  });

  test('is on disk before the database changes', async () => {
    const store = await createWriteStore();
    let kept: string[] = [];
    const watched: DataWrite<{ id: number; version: string }> = {
      ...markWrite,
      recovery: editWrite.recovery as DataWrite<{ id: number; version: string }>['recovery'],
      apply: (database, input) => {
        kept = readdirSync(recovery(store));
        markWrite.apply(database, input);
      },
    };
    const { write } = await startService(store, { writes: { watched } });
    await write('watched', { id: 1, version: entryToken.of(store.entry(1)!) });
    assert.equal(kept.length, 1);
  });

  test('is not made by a write that keeps nothing', async () => {
    const store = await createWriteStore();
    const { write } = await service(store);
    await write('entry-mark', { id: 1, version: entryToken.of(store.entry(1)!) });
    assert.deepEqual(await names(recovery(store)), []);
  });

  test('is removed when the write fails after it', async () => {
    const store = await createWriteStore();
    const orphan: DataWrite<{ id: number; version: string; content: string }> = {
      ...editWrite,
      // A reference that SQLite checks at the commit.
      apply: (database, input) => {
        editWrite.apply(database, input);
        database.run('INSERT INTO links (entry_id) VALUES (999)');
      },
    };
    const failing: DataWrite<{ id: number; version: string; content: string }> = {
      ...editWrite,
      apply: (database) => database.run('UPDATE nothing SET x = 1'),
    };
    const { write } = await startService(store, { writes: { orphan, failing } });
    for (const name of ['orphan', 'failing']) {
      const before = await snapshot(store.store);
      assert.deepEqual(await write(name, edit(store, 'new')), { status: 500, body: { error: 'write-failed' } });
      assert.deepEqual(await snapshot(store.store), before);
      assert.deepEqual(await names(recovery(store)), []);
    }
  });

  test('is kept for the last 100 actions only, and other files stay', async () => {
    const store = await createWriteStore();
    const { write } = await service(store);
    await fs.mkdir(recovery(store), { mode: 0o700 });
    await fs.writeFile(path.join(recovery(store), 'notes.txt'), 'mine');
    for (let action = 1; action <= 103; action += 1) {
      assert.equal((await write('entry-edit', edit(store, `text ${action}`))).status, 200);
    }
    const found = (await names(recovery(store))).filter((name) => name !== 'notes.txt');
    assert.equal(found.length, 100);
    const olds = await Promise.all(found.map(async (name) => (await copyOf(store, name)).kept[0].rows[0].content as string));
    // The three oldest are gone: they kept `first`, `text 1` and `text 2`.
    assert.deepEqual(olds, Array.from({ length: 100 }, (_, index) => `text ${index + 3}`));
    assert.equal(await fs.readFile(path.join(recovery(store), 'notes.txt'), 'utf8'), 'mine');
  });

  test('is not written through a link, and the write is refused', async () => {
    const store = await createWriteStore();
    const elsewhere = path.join(store.root, 'elsewhere');
    await fs.mkdir(elsewhere);
    await fs.symlink(elsewhere, recovery(store));
    const { write } = await service(store);
    const before = await snapshot(store.store);
    assert.deepEqual(await write('entry-edit', edit(store, 'new')), { status: 500, body: { error: 'copy-failed' } });
    assert.deepEqual(await snapshot(store.store), before);
    assert.deepEqual(await names(elsewhere), []);
  });
});

describe('clearing the copies', () => {
  const clear = 'recovery-clear';
  const filled = async () => {
    const store = await createWriteStore();
    await fs.mkdir(path.join(store.data, 'config-backups', 'user'), { recursive: true, mode: 0o700 });
    await fs.writeFile(path.join(store.data, 'config-backups', 'user', 'one.jsonc'), '{}');
    await fs.writeFile(path.join(store.data, 'config-backups', 'two.jsonc'), '{}');
    await fs.writeFile(path.join(store.data, 'other.json'), 'stays');
    const first = await service(store);
    await first.write('entry-edit', edit(store, 'new'));
    return store;
  };
  const count = async (send: Awaited<ReturnType<typeof service>>['send']) => (await send('GET', '/dashboard/editing')).body.copies;

  test('counts the copies and the config backups for the page', async () => {
    const empty = await createWriteStore();
    assert.equal(await count((await service(empty)).send), 0);
    assert.equal(await count((await service(empty, { dataDirectory: undefined })).send), 0);
    const store = await filled();
    assert.equal(await count((await service(store)).send), 3);
  });

  test('removes both, also while editing is off or the setting cannot be read, and changes no data', async () => {
    for (const readSettings of [async () => ({ 'allow-editing': 'false' }), async () => { throw new Error('host away'); }]) {
      const store = await filled();
      const { write, send } = await service(store, { readSettings });
      const before = await snapshot(store.store);
      assert.deepEqual(await write(clear, {}), { status: 200, body: { done: true } });
      assert.equal(await count(send), 0);
      assert.deepEqual(Object.keys(await snapshot(store.data)), ['other.json']);
      assert.deepEqual(await snapshot(store.store), before);
    }
  });

  test('removes a link, not what it points to', async () => {
    const store = await createWriteStore();
    const elsewhere = path.join(store.root, 'elsewhere');
    await fs.mkdir(elsewhere);
    await fs.writeFile(path.join(elsewhere, 'mine.txt'), 'mine');
    await fs.symlink(elsewhere, recovery(store));
    await fs.mkdir(path.join(store.data, 'config-backups'));
    await fs.symlink(elsewhere, path.join(store.data, 'config-backups', 'link'));
    const { write } = await service(store);
    assert.equal((await write(clear, {})).status, 200);
    assert.deepEqual(await names(elsewhere), ['mine.txt']);
    assert.deepEqual(await names(store.data), []);
  });

  test('needs the token and an empty JSON object, and a data folder', async () => {
    const store = await filled();
    const { write, send } = await service(store);
    const before = await snapshot(store.data);
    assert.equal((await write(clear, {}, { authorization: 'Bearer wrong' })).status, 401);
    assert.deepEqual(await write(clear, { folder: '/' }), { status: 400, body: { error: 'invalid-request' } });
    assert.equal((await send('POST', `/dashboard/write/${clear}`, '{}', { 'content-type': 'text/plain' })).status, 415);
    assert.equal((await send('GET', `/dashboard/write/${clear}`)).status, 404);
    assert.deepEqual(await snapshot(store.data), before);
    const without = await service(store, { dataDirectory: undefined });
    assert.deepEqual(await without.write(clear, {}), { status: 409, body: { error: 'unavailable' } });
  });

  test('says so when something could not be removed', async () => {
    const store = await filled();
    const { write } = await service(store);
    await fs.chmod(recovery(store), 0o500);
    try {
      assert.deepEqual(await write(clear, {}), { status: 500, body: { error: 'clear-failed' } });
    } finally {
      await fs.chmod(recovery(store), 0o700);
    }
  });
});
