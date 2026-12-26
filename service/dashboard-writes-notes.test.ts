// N1 to N3 in the session view: the rows that dashboard v0.21.7 makes, on synthetic stores.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, afterEach, describe, test } from 'node:test';
import { defaultDataPaths } from './config.js';
import { insert, removeRoots } from './dashboard-fixtures.js';
import { closeServices, createWriteStore, snapshot, startService } from './dashboard-write-fixtures.js';

after(async () => { await removeRoots(); });
afterEach(async () => { await closeServices(); });

const SECRET = 'ghp_0123456789abcdefghijklmnopqrstuvwxyz';
const GIT = `git:${'a'.repeat(40)}`;
const OTHER = `git:${'b'.repeat(40)}`;

const noteStore = async () => {
  const store = await createWriteStore();
  const openCodeFile = defaultDataPaths(store.root, store.root).openCodeDatabase;
  await fs.mkdir(path.dirname(openCodeFile), { recursive: true });
  const openCode = new DatabaseSync(openCodeFile);
  openCode.exec(`CREATE TABLE session_v2 (id TEXT PRIMARY KEY, project_id TEXT, parent_id TEXT, title TEXT, directory TEXT,
    time_updated INTEGER, time_archived INTEGER)`);
  insert(openCode, 'session_v2', { id: 'ses_a', title: 'first', directory: '/srv/alpha', time_updated: 10 });
  openCode.close();
  store.change((database) => {
    database.exec(`
      CREATE TABLE session_meta (session_id TEXT PRIMARY KEY, harness TEXT, is_subagent INTEGER);
      CREATE TABLE notes (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL DEFAULT 'session', status TEXT NOT NULL DEFAULT 'active',
        content TEXT NOT NULL, session_id TEXT, project_path TEXT, surface_condition TEXT, created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL, last_checked_at INTEGER, ready_at INTEGER, ready_reason TEXT);
    `);
    insert(database, 'session_projects', { session_id: 'ses_a', harness: 'opencode2', project_path: GIT });
    const note = (id: number, over: Record<string, string | number | null>) => insert(database, 'notes', {
      id, type: 'session', status: 'active', content: `note ${id}`, session_id: 'ses_a', project_path: null, created_at: id, updated_at: id, ...over,
    });
    note(1, {});
    note(2, { content: `token ${SECRET}` });
    note(3, { content: 'x'.repeat(16_001) });
    note(4, { status: 'dismissed' });
    note(5, { type: 'smart', status: 'ready', project_path: GIT, surface_condition: 'the release is out', ready_reason: 'tagged' });
    note(6, { type: 'smart', status: 'pending', project_path: GIT, surface_condition: 'the file exists', content: `wait ${SECRET}` });
    note(7, { type: 'smart', status: 'dismissed', project_path: GIT, surface_condition: 'never' });
  });
  const rows = (): Array<Record<string, unknown>> => {
    let found: Array<Record<string, unknown>> = [];
    store.change((database) => { found = database.prepare('SELECT * FROM notes ORDER BY id').all().map((row) => ({ ...row })); });
    return found;
  };
  const row = (id: number) => rows().find((entry) => entry.id === id);
  const service = await startService(store);
  type Listed = { id: number; version: string; editable: boolean; cut: boolean };
  const list = async (smart: boolean): Promise<Listed[]> =>
    ((await service.send('GET', `/dashboard/sessions/notes?session=ses_a${smart ? '&smart=1' : ''}`)).body as unknown as { notes: Listed[] }).notes;
  const note = async (id: number) => {
    const found = [...await list(false), ...await list(true)].find((entry) => entry.id === id)!;
    return { id, version: found.version };
  };
  return { ...store, ...service, rows, row, list, note };
};
type Store = Awaited<ReturnType<typeof noteStore>>;

const done = { status: 200, body: { done: true } };

/** A read leaves an empty WAL file, which the next writer removes; it holds nothing. */
const bytes = async (store: Store) => ({
  store: Object.fromEntries(Object.entries(await snapshot(store.store)).filter(([, hash]) => hash !== createHash('sha256').digest('hex'))),
  data: await snapshot(store.data),
});

const refused = async (store: Store, code: string, run: () => Promise<{ status: number; body: object }>): Promise<void> => {
  const before = await bytes(store);
  assert.deepEqual((await run()).body, { error: code });
  assert.deepEqual(await bytes(store), before);
};

const copies = async (store: Store): Promise<Array<{ action: string; kept: Array<{ table: string; rows: Array<Record<string, unknown>> }> }>> => {
  const folder = path.join(store.data, 'recovery');
  const names = (await fs.readdir(folder).catch(() => [] as string[])).sort();
  return Promise.all(names.map(async (name) => JSON.parse(await fs.readFile(path.join(folder, name), 'utf8'))));
};

const since = (before: number, value: unknown) => assert.ok(Number(value) >= before && Number(value) <= Date.now(), `${value} is not the time of the write`);

describe('the reader of the notes', () => {
  test('gives each note a version, and says which text it has whole', async () => {
    const store = await noteStore();
    const all = [...await store.list(false), ...await store.list(true)];
    assert.ok(all.every((entry) => typeof entry.version === 'string' && entry.version.length > 20));
    assert.deepEqual(all.map((entry) => [entry.id, entry.editable]), [[3, false], [2, false], [1, true], [5, true], [6, false]]);
    assert.equal(JSON.stringify(all).includes(SECRET), false);
  });
});

describe('N1: edit a note', () => {
  test('stores the text as typed and the update time, and keeps the old row', async () => {
    const store = await noteStore();
    const before = store.row(1)!;
    const start = Date.now();
    assert.deepEqual(await store.write('note-edit', { ...await store.note(1), content: ' new text\n' }), done);
    const after = store.row(1)!;
    assert.deepEqual({ ...after, updated_at: 0 }, { ...before, content: ' new text\n', updated_at: 0 });
    since(start, after.updated_at);
    const [copy] = await copies(store);
    assert.deepEqual([copy!.action, copy!.kept[0]!.table, copy!.kept[0]!.rows[0]!.content], ['note-edit', 'notes', 'note 1']);
  });

  test('refuses an old version token, a second click, and a note that is not listed as a session note', async () => {
    const store = await noteStore();
    const sent = await store.note(1);
    assert.deepEqual(await store.write('note-edit', { ...sent, content: 'new' }), done);
    await refused(store, 'changed', () => store.write('note-edit', { ...sent, content: 'other' }));
    await refused(store, 'changed', async () => store.write('note-edit', { ...await store.note(5), content: 'other' }));
    store.change((database) => database.exec("UPDATE notes SET status = 'dismissed' WHERE id = 1"));
    await refused(store, 'changed', () => store.write('note-edit', { ...sent, content: 'other' }));
  });

  test('is not stopped by a check that moved only the times', async () => {
    const store = await noteStore();
    const sent = await store.note(1);
    store.change((database) => database.exec('UPDATE notes SET updated_at = 99, last_checked_at = 99 WHERE id = 1'));
    assert.deepEqual(await store.write('note-edit', { ...sent, content: 'new' }), done);
  });

  test('refuses to save over hidden or cut text, to save a mark of hiding, and to save nothing', async () => {
    const store = await noteStore();
    for (const id of [2, 3]) {
      const sent = await store.note(id);
      await refused(store, 'text-not-editable', () => store.write('note-edit', { ...sent, content: 'short' }));
    }
    const plain = await store.note(1);
    await refused(store, 'text-not-editable', () => store.write('note-edit', { ...plain, content: 'uses <REDACTED>' }));
    await refused(store, 'invalid-request', () => store.write('note-edit', { ...plain, content: ' \n ' }));
  });
});

describe('N2: delete a note or a smart note', () => {
  test('removes the row and keeps it, also when its text is hidden or cut', async () => {
    const store = await noteStore();
    for (const id of [1, 3, 6]) {
      const sent = await store.note(id);
      assert.deepEqual(await store.write('note-delete', sent), done);
      await refused(store, 'changed', () => store.write('note-delete', sent));
    }
    assert.deepEqual(store.rows().map((entry) => entry.id), [2, 4, 5, 7]);
    const kept = await copies(store);
    assert.deepEqual(kept.map((copy) => [copy.action, copy.kept[0]!.rows[0]!.id]), [['note-delete', 1], ['note-delete', 3], ['note-delete', 6]]);
  });

  test('refuses a note that changed after the read', async () => {
    const store = await noteStore();
    const sent = await store.note(5);
    store.change((database) => database.exec("UPDATE notes SET surface_condition = 'another' WHERE id = 5"));
    await refused(store, 'changed', () => store.write('note-delete', sent));
  });
});

describe('N3: dismiss a smart note', () => {
  test('sets the status and the update time, and keeps the old row', async () => {
    const store = await noteStore();
    const before = store.row(5)!;
    const start = Date.now();
    const sent = await store.note(5);
    assert.deepEqual(await store.write('note-dismiss', sent), done);
    const after = store.row(5)!;
    assert.deepEqual({ ...after, updated_at: 0 }, { ...before, status: 'dismissed', updated_at: 0 });
    since(start, after.updated_at);
    assert.equal((await copies(store))[0]!.kept[0]!.rows[0]!.status, 'ready');
    await refused(store, 'changed', () => store.write('note-dismiss', sent));
  });

  test('refuses a session note', async () => {
    const store = await noteStore();
    const sent = await store.note(1);
    await refused(store, 'changed', () => store.write('note-dismiss', sent));
  });
});

describe('a write of a note in a managed project', () => {
  test('is refused for the project of the note and for the project of its session', async () => {
    for (const [table, project] of [['authority_managed', GIT], ['authority_repair_pending', GIT]] as const) {
      const store = await noteStore();
      // The smart note was written by no session, so only its own project can refuse it.
      store.change((database) => database.exec('UPDATE notes SET session_id = NULL WHERE id = 5'));
      const session = await store.note(1);
      const smart = await store.note(5);
      store.change((database) => insert(database, table, { project_path: project }));
      // The session note has no project of its own; its session has one.
      await refused(store, 'managed-project', () => store.write('note-edit', { ...session, content: 'new' }));
      await refused(store, 'managed-project', () => store.write('note-delete', session));
      await refused(store, 'managed-project', () => store.write('note-delete', smart));
      await refused(store, 'managed-project', () => store.write('note-dismiss', smart));
    }
  });

  test('is not refused for another project', async () => {
    const store = await noteStore();
    store.change((database) => insert(database, 'authority_managed', { project_path: OTHER }));
    assert.deepEqual(await store.write('note-delete', await store.note(1)), done);
  });
});
