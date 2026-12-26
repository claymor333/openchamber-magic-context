// U1 to U6 on the User Directives view: the rows that dashboard v0.21.7 makes, on a synthetic store.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, afterEach, describe, test } from 'node:test';
import { insert, removeRoots } from './dashboard-fixtures.js';
import { closeServices, createWriteStore, snapshot, startService } from './dashboard-write-fixtures.js';

after(async () => { await removeRoots(); });
afterEach(async () => { await closeServices(); });

const SECRET = 'ghp_0123456789abcdefghijklmnopqrstuvwxyz';

const directiveStore = async () => {
  const store = await createWriteStore();
  store.change((database) => {
    database.exec(`
      CREATE TABLE user_memories (id INTEGER PRIMARY KEY AUTOINCREMENT, content TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active',
        promoted_at INTEGER NOT NULL, source_candidate_ids TEXT DEFAULT '[]', source_candidate_provenance TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
      CREATE TABLE user_memory_candidates (id INTEGER PRIMARY KEY AUTOINCREMENT, content TEXT NOT NULL, session_id TEXT NOT NULL,
        source_compartment_start INTEGER, source_compartment_end INTEGER, created_at INTEGER NOT NULL);
      CREATE TABLE project_state (project_path TEXT PRIMARY KEY, project_memory_epoch INTEGER NOT NULL DEFAULT 0,
        project_user_profile_version INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0);
    `);
    const memory = (id: number, status: string, content: string) => insert(database, 'user_memories',
      { id, content, status, promoted_at: 1000, source_candidate_ids: '[7]', source_candidate_provenance: null, created_at: 1000, updated_at: 1000 });
    memory(1, 'active', 'keeps answers short');
    memory(2, 'dismissed', 'likes tables');
    memory(3, 'active', `uses the token ${SECRET}`);
    insert(database, 'user_memory_candidates', { id: 21, content: 'asks for tests first', session_id: 'ses_a', source_compartment_start: 4, source_compartment_end: 6, created_at: 2000 });
  });
  const rows = (table: string): Array<Record<string, unknown>> => {
    let found: Array<Record<string, unknown>> = [];
    store.change((database) => { found = database.prepare(`SELECT * FROM ${table} ORDER BY 1`).all().map((row) => ({ ...row })); });
    return found;
  };
  const service = await startService(store);
  /** The version that the page got with the entry. */
  const read = async () => (await service.send('GET', '/dashboard/directives')).body as unknown as {
    memories: Array<{ id: number; content: string; version: string; editable: boolean }>;
    candidates: Array<{ id: number; version: string }>;
  };
  const memory = async (id: number) => {
    const found = (await read()).memories.find((entry) => entry.id === id)!;
    return { id, version: found.version };
  };
  const candidate = async (id: number) => ({ id, version: (await read()).candidates.find((entry) => entry.id === id)!.version });
  return { ...store, ...service, rows, read, memory, candidate };
};
type Store = Awaited<ReturnType<typeof directiveStore>>;

const done = { status: 200, body: { done: true } };

/**
 * The bytes of the store and of the kept copies. A read leaves an empty WAL file, which the next
 * writer removes; it holds nothing.
 */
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

/** The one row that all sessions read to see that the profile changed. */
const profile = (store: Store) => store.rows('project_state').map(({ updated_at: _at, ...row }) => row);
const bumped = (version: number) => [{ project_path: '__global__', project_memory_epoch: 0, project_user_profile_version: version }];

const since = (before: number, value: unknown) => assert.ok(Number(value) >= before && Number(value) <= Date.now(), `${value} is not the time of the write`);

describe('the reader of the directives', () => {
  test('gives each entry a version, and says which text it has whole', async () => {
    const store = await directiveStore();
    const { memories, candidates } = await store.read();
    assert.ok([...memories, ...candidates].every((entry) => typeof entry.version === 'string' && entry.version.length > 20));
    assert.deepEqual(memories.map((entry) => [entry.id, entry.editable]).sort(), [[1, true], [2, true], [3, false]]);
    assert.equal(JSON.stringify(memories).includes(SECRET), false);
  });
});

describe('U1: edit a directive', () => {
  test('stores the trimmed text, tells all sessions, and keeps the old row', async () => {
    const store = await directiveStore();
    const start = Date.now();
    const sent = await store.memory(1);
    assert.deepEqual(await store.write('directive-edit', { ...sent, content: '  answers in one line \n' }), done);
    const row = store.rows('user_memories')[0]!;
    assert.deepEqual({ ...row, updated_at: 0 }, {
      id: 1, content: 'answers in one line', status: 'active', promoted_at: 1000, source_candidate_ids: '[7]', source_candidate_provenance: null, created_at: 1000, updated_at: 0,
    });
    since(start, row.updated_at);
    assert.deepEqual(profile(store), bumped(1));
    const [copy] = await copies(store);
    assert.equal(copy!.action, 'directive-edit');
    assert.equal(copy!.kept[0]!.rows[0]!.content, 'keeps answers short');
  });

  test('refuses an old version token and a second click', async () => {
    const store = await directiveStore();
    const sent = await store.memory(1);
    assert.deepEqual(await store.write('directive-edit', { ...sent, content: 'new text' }), done);
    await refused(store, 'changed', () => store.write('directive-edit', { ...sent, content: 'other text' }));
    await refused(store, 'changed', () => store.write('directive-edit', { id: 99, version: sent.version, content: 'text' }));
  });

  test('refuses to save over hidden text, to save a mark of hiding, and to save nothing', async () => {
    const store = await directiveStore();
    const hidden = await store.memory(3);
    await refused(store, 'text-not-editable', () => store.write('directive-edit', { ...hidden, content: 'no token' }));
    const plain = await store.memory(1);
    await refused(store, 'text-not-editable', () => store.write('directive-edit', { ...plain, content: 'uses <REDACTED>' }));
    await refused(store, 'invalid-request', () => store.write('directive-edit', { ...plain, content: ' \n ' }));
  });
});

describe('U2 and U3: dismiss and restore a directive', () => {
  test('change the status, tell all sessions, and keep no copy', async () => {
    const store = await directiveStore();
    const start = Date.now();
    assert.deepEqual(await store.write('directive-dismiss', await store.memory(1)), done);
    let row = store.rows('user_memories')[0]!;
    assert.equal(row.status, 'dismissed');
    since(start, row.updated_at);
    assert.deepEqual(profile(store), bumped(1));
    assert.deepEqual(await store.write('directive-restore', await store.memory(1)), done);
    row = store.rows('user_memories')[0]!;
    assert.equal(row.status, 'active');
    assert.equal(row.content, 'keeps answers short');
    assert.deepEqual(profile(store), bumped(2));
    assert.deepEqual(await copies(store), []);
  });

  test('refuse a second click, and a status that the action does not fit', async () => {
    const store = await directiveStore();
    const sent = await store.memory(1);
    assert.deepEqual(await store.write('directive-dismiss', sent), done);
    await refused(store, 'changed', () => store.write('directive-dismiss', sent));
    await refused(store, 'changed', async () => store.write('directive-dismiss', await store.memory(2)));
    await refused(store, 'changed', async () => store.write('directive-restore', await store.memory(3)));
  });
});

describe('U4: delete a directive', () => {
  test('removes the row, tells all sessions, and keeps the old row', async () => {
    const store = await directiveStore();
    const sent = await store.memory(3);
    assert.deepEqual(await store.write('directive-delete', sent), done);
    assert.deepEqual(store.rows('user_memories').map((row) => row.id), [1, 2]);
    assert.deepEqual(profile(store), bumped(1));
    const [copy] = await copies(store);
    assert.equal(copy!.action, 'directive-delete');
    assert.equal(copy!.kept[0]!.rows[0]!.content, `uses the token ${SECRET}`);
    await refused(store, 'changed', () => store.write('directive-delete', sent));
  });
});

describe('U5: promote a candidate', () => {
  test('makes the directive of the dashboard with the provenance of the plugin', async () => {
    const store = await directiveStore();
    const start = Date.now();
    const sent = await store.candidate(21);
    assert.deepEqual(await store.write('candidate-promote', sent), done);
    const row = store.rows('user_memories').at(-1)!;
    assert.deepEqual({ ...row, promoted_at: 0, created_at: 0, updated_at: 0 }, {
      id: 4, content: 'asks for tests first', status: 'active', promoted_at: 0, source_candidate_ids: '[21]',
      source_candidate_provenance: '[{"candidate_id":21,"session_id":"ses_a","source_compartment_start":4,"source_compartment_end":6}]',
      created_at: 0, updated_at: 0,
    });
    since(start, row.promoted_at);
    assert.equal(row.created_at, row.promoted_at);
    assert.equal(row.updated_at, row.promoted_at);
    assert.deepEqual(store.rows('user_memory_candidates'), []);
    assert.deepEqual(profile(store), bumped(1));
    const [copy] = await copies(store);
    assert.deepEqual([copy!.action, copy!.kept[0]!.table, copy!.kept[0]!.rows[0]!.content], ['candidate-promote', 'user_memory_candidates', 'asks for tests first']);
    await refused(store, 'changed', () => store.write('candidate-promote', sent));
  });

  test('refuses a candidate that changed after the read', async () => {
    const store = await directiveStore();
    const sent = await store.candidate(21);
    store.change((database) => database.exec("UPDATE user_memory_candidates SET content = 'something else' WHERE id = 21"));
    await refused(store, 'changed', () => store.write('candidate-promote', sent));
  });
});

describe('U6: delete a candidate', () => {
  test('removes the row, keeps it, and tells no session', async () => {
    const store = await directiveStore();
    const sent = await store.candidate(21);
    assert.deepEqual(await store.write('candidate-delete', sent), done);
    assert.deepEqual(store.rows('user_memory_candidates'), []);
    assert.deepEqual(profile(store), []);
    assert.equal((await copies(store))[0]!.action, 'candidate-delete');
    await refused(store, 'changed', () => store.write('candidate-delete', sent));
  });
});

describe('a write of a directive', () => {
  test('takes only its own fields', async () => {
    const store = await directiveStore();
    const sent = await store.memory(1);
    for (const name of ['directive-dismiss', 'directive-restore', 'directive-delete']) {
      await refused(store, 'invalid-request', () => store.write(name, { ...sent, content: 'x' }));
    }
    await refused(store, 'invalid-request', () => store.write('directive-delete', { id: 1 }));
    await refused(store, 'invalid-request', () => store.write('candidate-delete', { id: '21', version: 'v' }));
  });
});
