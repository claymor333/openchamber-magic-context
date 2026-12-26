import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, afterEach, describe, test } from 'node:test';
import { promisify } from 'node:util';
import * as z from 'zod/mini';
import { removeRoots } from './dashboard-fixtures.js';
import { WriteRefused, type DataWrite } from './dashboard-write.js';
import { closeServices, createWriteStore, editWrite, entryToken, markWrite, snapshot, startService, TEXT_LIMIT, type Editing } from './dashboard-write-fixtures.js';

after(async () => { await removeRoots(); });
afterEach(async () => { await closeServices(); });

type Store = Awaited<ReturnType<typeof createWriteStore>>;
const writes = { 'entry-edit': editWrite, 'entry-mark': markWrite };
const version = (store: Store, id = 1) => entryToken.of(store.entry(id)!);
const mark = (store: Store, id = 1) => ({ id, version: version(store, id) });

/** The write is refused with this status and code, and neither the store nor the data folder changes. */
const refused = async (store: Store, status: number, code: string, run: () => Promise<{ status: number; body: object }>): Promise<void> => {
  const before = { store: await snapshot(store.store), data: await snapshot(store.data) };
  assert.deepEqual(await run(), { status, body: { error: code } });
  assert.deepEqual({ store: await snapshot(store.store), data: await snapshot(store.data) }, before);
};

const service = (store: Store, editing: Editing = {}) => startService(store, { writes, ...editing });

describe('a dashboard write', () => {
  test('changes the entry that the page read, while editing is allowed', async () => {
    const store = await createWriteStore();
    const { write } = await service(store);
    assert.deepEqual(await write('entry-mark', mark(store)), { status: 200, body: { done: true } });
    assert.equal(store.entry(1)!.status, 'dismissed');
  });

  test('closes its connection at once', async () => {
    const store = await createWriteStore();
    const { write } = await service(store);
    await write('entry-mark', mark(store));
    // Only the last connection can change the journal mode.
    store.change((database) => assert.equal((database.prepare('PRAGMA journal_mode = DELETE').get() as { journal_mode: string }).journal_mode, 'delete'));
  });

  test('takes the write lock before it checks the entry, so no other write comes in between', async () => {
    const store = await createWriteStore();
    let other = '';
    const watched: DataWrite<{ id: number; version: string }> = {
      ...markWrite,
      entries: (database, input) => {
        const second = new DatabaseSync(store.file);
        try {
          second.exec('BEGIN IMMEDIATE');
          other = 'locked';
          second.exec('ROLLBACK');
        } catch (error) {
          other = (error as { errstr?: string }).errstr ?? 'error';
        } finally {
          second.close();
        }
        return markWrite.entries(database, input);
      },
    };
    const { write } = await startService(store, { writes: { watched } });
    await write('watched', mark(store));
    assert.equal(other, 'database is locked');
  });
});

describe('a refused write leaves every byte as it was', () => {
  test('while editing is off, which is the default', async () => {
    const store = await createWriteStore();
    for (const settings of [{ 'allow-editing': 'false' }, {}, { 'allow-editing': '1' }]) {
      const { write } = await service(store, { readSettings: async () => settings as Record<string, string> });
      await refused(store, 403, 'editing-off', () => write('entry-mark', mark(store)));
    }
  });

  test('when the setting cannot be read', async () => {
    const store = await createWriteStore();
    const failing = [
      async () => { throw new Error('host away'); },
      () => new Promise<Record<string, string>>(() => undefined),
      undefined,
    ];
    for (const readSettings of failing) {
      const { write } = await service(store, { readSettings, settingTimeoutMs: 50 });
      await refused(store, 503, 'setting-unreadable', () => write('entry-mark', mark(store)));
    }
  });

  test('without the service token', async () => {
    const store = await createWriteStore();
    const { write } = await service(store);
    for (const authorization of ['Bearer wrong', 'Bearer synthetic-service-tokeX', '']) {
      await refused(store, 401, 'unauthorized', () => write('entry-mark', mark(store), { authorization }));
    }
  });

  test('when the entry changed after the page read it, or is gone', async () => {
    const store = await createWriteStore();
    const { write } = await service(store);
    const old = version(store);
    store.change((database) => database.exec("UPDATE entries SET content = 'changed by an agent' WHERE id = 1"));
    await refused(store, 409, 'changed', () => write('entry-mark', { id: 1, version: old }));
    await refused(store, 409, 'changed', () => write('entry-mark', { id: 1, version: 'x'.repeat(old.length) }));
    await refused(store, 409, 'changed', () => write('entry-mark', { id: 1, version: '' }));
    await refused(store, 409, 'changed', () => write('entry-mark', { id: 9, version: old }));
    // The token of one entry is not good for another.
    await refused(store, 409, 'changed', () => write('entry-mark', { id: 2, version: version(store) }));
  });

  test('when the entry is gone, before the write looks for the projects that it touches', async () => {
    const store = await createWriteStore();
    const strict: DataWrite<{ id: number; version: string }> = {
      ...markWrite,
      touches: (database, input) => ({ projects: [String(database.get('SELECT project_path FROM entries WHERE id = ?', input.id)!.project_path)] }),
    };
    const { write } = await service(store, { writes: { 'entry-mark': strict } });
    await refused(store, 409, 'changed', () => write('entry-mark', { id: 9, version: version(store) }));
  });

  test('on a schema that was not tested', async () => {
    for (const schema of [94, 96]) {
      const store = await createWriteStore(schema);
      const { write } = await service(store);
      await refused(store, 409, 'schema-unsupported', () => write('entry-mark', mark(store)));
    }
  });

  test('when a column that the statements use is missing, or a table of the checks', async () => {
    for (const break_ of ['ALTER TABLE entries DROP COLUMN session_id', 'DROP TABLE authority_managed', 'DROP TABLE schema_migrations']) {
      const store = await createWriteStore();
      const old = version(store);
      store.change((database) => database.exec(break_));
      const { write } = await service(store);
      await refused(store, 409, 'schema-unsupported', () => write('entry-mark', { id: 1, version: old }));
    }
  });

  test('to a project that the Rust module of Magic Context manages', async () => {
    const cases = [
      { table: 'authority_managed', project: 'git:aaaa', id: 1 },
      { table: 'authority_repair_pending', project: 'git:aaaa', id: 1 },
      // The entry of a session, through the project of that session.
      { table: 'authority_managed', project: 'git:bbbb', id: 2 },
    ];
    for (const { table, project, id } of cases) {
      const store = await createWriteStore();
      store.change((database) => database.prepare(`INSERT INTO ${table} (project_path) VALUES (?)`).run(project));
      const { write } = await service(store);
      await refused(store, 409, 'managed-project', () => write('entry-mark', mark(store, id)));
    }
  });

  test('to a managed project that the entry names by its folder', async () => {
    const store = await createWriteStore();
    const { directoryIdentity } = await import('./dashboard-fixtures.js');
    store.change((database) => {
      database.exec("UPDATE entries SET project_path = '/work/one' WHERE id = 1");
      database.prepare('INSERT INTO authority_managed (project_path) VALUES (?)').run(directoryIdentity('/work/one'));
    });
    const { write } = await service(store);
    await refused(store, 409, 'managed-project', () => write('entry-mark', mark(store)));
  });

  test('when a trigger of Magic Context refuses it', async () => {
    const store = await createWriteStore();
    store.change((database) => database.exec(`CREATE TRIGGER guard BEFORE UPDATE ON entries
      BEGIN SELECT RAISE(ABORT, 'context.db memory writes are managed by the Rust module'); END`));
    const { write } = await service(store);
    await refused(store, 409, 'managed-project', () => write('entry-mark', mark(store)));
  });

  test('while another process writes, after a short wait', async () => {
    const store = await createWriteStore();
    const request = mark(store);
    const holder = new DatabaseSync(store.file);
    try {
      holder.exec("BEGIN IMMEDIATE; UPDATE entries SET content = 'not committed' WHERE id = 2");
      const { write } = await service(store);
      const started = performance.now();
      await refused(store, 503, 'busy', () => write('entry-mark', request));
      const took = performance.now() - started;
      assert.ok(took >= 150 && took < 2_000, `took ${took} ms`);
    } finally {
      holder.exec('ROLLBACK');
      holder.close();
    }
  });

  test('keeps the bytes of a log that Magic Context still has open', async () => {
    const store = await createWriteStore();
    const holder = new DatabaseSync(store.file);
    try {
      holder.exec("UPDATE entries SET content = 'in the log only' WHERE id = 2");
      assert.ok((await snapshot(store.store))['context.db-wal']);
      const { write } = await service(store);
      await refused(store, 409, 'changed', () => write('entry-mark', { id: 1, version: 'old' }));
    } finally {
      holder.close();
    }
  });

  test('with a body over 64 KiB, announced or not', async () => {
    const store = await createWriteStore();
    const { send } = await service(store);
    const big = JSON.stringify({ id: 1, version: version(store), content: 'x'.repeat(65_536) });
    const json = { 'content-type': 'application/json' };
    await refused(store, 413, 'too-large', () => send('POST', '/dashboard/write/entry-edit', big, json));
    await refused(store, 413, 'too-large', () => send('POST', '/dashboard/write/entry-edit', big, { ...json, 'transfer-encoding': 'chunked' }));
    // A body of exactly 64 KiB is read.
    const request = JSON.stringify(mark(store));
    await refused(store, 413, 'too-large', () => send('POST', '/dashboard/write/entry-mark', request.padEnd(65_537), json));
    assert.equal((await send('POST', '/dashboard/write/entry-mark', request.padEnd(65_536), json)).status, 200);
  });

  test('with a body that is not the JSON that the write expects', async () => {
    const store = await createWriteStore();
    const { send, write } = await service(store);
    const good = JSON.stringify(mark(store));
    for (const type of ['text/plain', 'application/octet-stream', 'application/x-www-form-urlencoded', '']) {
      await refused(store, 415, 'invalid-request', () => send('POST', '/dashboard/write/entry-mark', good, type ? { 'content-type': type } : {}));
    }
    for (const text of ['', 'not json', '[1]', 'null', '"x"', `${good}x`]) {
      await refused(store, 400, 'invalid-request', () => send('POST', '/dashboard/write/entry-mark', text, { 'content-type': 'application/json' }));
    }
    await refused(store, 400, 'invalid-request', () => send('POST', '/dashboard/write/entry-mark', Buffer.from([0x7b, 0xff, 0x7d]), { 'content-type': 'application/json' }));
    for (const body of [{ id: '1', version: 'v' }, { id: 1.5, version: 'v' }, { id: 1 }, { ...mark(store), sql: 'DELETE FROM entries' }]) {
      await refused(store, 400, 'invalid-request', () => write('entry-mark', body));
    }
    await refused(store, 400, 'invalid-request', () => send('POST', '/dashboard/write/entry-mark?id=1', good, { 'content-type': 'application/json' }));
  });

  test('on a route that is not a registered write', async () => {
    const store = await createWriteStore();
    const { send, write } = await service(store);
    for (const name of ['entry-drop', 'constructor', '__proto__', 'entry-mark/x', 'entry-mark%2F..']) {
      await refused(store, 404, 'not-found', () => write(name, mark(store)));
    }
    for (const method of ['PUT', 'PATCH', 'DELETE', 'GET']) {
      await refused(store, 404, 'not-found', () => send(method, '/dashboard/write/entry-mark', undefined, {}));
    }
    await refused(store, 404, 'not-found', () => send('POST', '/dashboard/status', '{}', { 'content-type': 'application/json' }));
  });

  test('when the old values cannot be kept', async () => {
    const store = await createWriteStore();
    // A file in the place of the recovery folder.
    await fs.writeFile(path.join(store.data, 'recovery'), 'in the way');
    for (const dataDirectory of [store.data, undefined]) {
      const { write } = await service(store, { dataDirectory });
      await refused(store, 500, 'copy-failed', () => write('entry-edit', { ...mark(store), content: 'new' }));
    }
  });

  test('when the commit fails', async () => {
    const store = await createWriteStore();
    const orphan: DataWrite<{ id: number; version: string }> = {
      ...markWrite,
      // A reference that SQLite checks at the commit.
      apply: (database, input) => {
        markWrite.apply(database, input);
        database.run('INSERT INTO links (entry_id) VALUES (999)');
      },
    };
    const { write } = await startService(store, { writes: { orphan } });
    await refused(store, 500, 'write-failed', () => write('orphan', mark(store)));
  });

  test('when a statement fails, controls the transaction, or waits', async () => {
    const store = await createWriteStore();
    const after_ = (more: (database: Parameters<typeof markWrite.apply>[0]) => unknown): DataWrite<{ id: number; version: string }> => ({
      ...markWrite,
      apply: (database, input) => {
        markWrite.apply(database, input);
        return more(database) as void;
      },
    });
    const broken = {
      bad: after_((database) => database.run('UPDATE nothing SET x = 1')),
      commit: after_((database) => database.run('  -- then\n  COMMIT')),
      hidden: after_((database) => database.run('/* a */ ROLLBACK')),
      pragma: after_((database) => database.run('PRAGMA foreign_keys = OFF')),
      attach: after_((database) => database.run("ATTACH DATABASE ':memory:' AS other")),
      later: after_(async () => undefined),
    };
    const { write } = await startService(store, { writes: broken });
    for (const name of Object.keys(broken)) await refused(store, 500, 'write-failed', () => write(name, mark(store)));
  });

  test('when a statement would end the transaction by itself and the write goes on', async () => {
    const store = await createWriteStore();
    const swallowed: DataWrite<{ id: number; version: string }> = {
      ...markWrite,
      apply: (database, input) => {
        try {
          database.run('INSERT OR ROLLBACK INTO entries (id) VALUES (1)');
        } catch {
          // Without a transaction, the next statement would be committed by itself.
        }
        markWrite.apply(database, input);
        database.run('INSERT INTO links (entry_id) VALUES (999)');
      },
    };
    const { write } = await startService(store, { writes: { swallowed } });
    await refused(store, 500, 'write-failed', () => write('swallowed', mark(store)));
  });

  test('with an SQLite that can lose a part of a commit', async () => {
    const store = await createWriteStore();
    for (const sqliteVersion of ['3.51.2', '3.45.0']) {
      const { write } = await service(store, { sqliteVersion });
      await refused(store, 409, 'sqlite-unsupported', () => write('entry-mark', mark(store)));
    }
    const { write } = await service(store, { sqliteVersion: '3.51.3' });
    assert.equal((await write('entry-mark', mark(store))).status, 200);
  });

  test('when there is no database, and makes none', async () => {
    const store = await createWriteStore();
    const request = mark(store);
    await fs.rm(store.file);
    const { write } = await service(store);
    await refused(store, 409, 'database-missing', () => write('entry-mark', request));
    assert.deepEqual(await fs.readdir(store.store), []);
  });
});

describe('what a write reads outside the database', () => {
  type Seen = { now: number; prepared: { folder: string } };
  const outside = (seen: Seen[], lock: () => void): DataWrite<{ id: number; version: string }, Seen['prepared']> => ({
    ...markWrite,
    prepare: async (input, { paths, now }) => {
      lock();
      await new Promise((resolve) => setImmediate(resolve));
      seen.push({ now, prepared: { folder: paths.magicContextDatabase } });
      return seen[0]!.prepared;
    },
    entries: (database, input, context) => { seen.push(context); return markWrite.entries(database, input, context); },
    touches: (database, input, context) => { seen.push(context); return markWrite.touches(database, input, context); },
    text: (database, input, context) => { seen.push(context); return []; },
    recovery: (database, input, context) => { seen.push(context); return []; },
    apply: (database, input, context) => { seen.push(context); database.run('UPDATE entries SET content = ? WHERE id = ?', `${context.prepared.folder} ${context.now}`, input.id); },
  });

  test('is read before the database is locked, and each part gets it with one time', async () => {
    const store = await createWriteStore();
    const seen: Seen[] = [];
    // Another program can still write while prepare waits.
    const lock = () => store.change((database) => database.exec('BEGIN IMMEDIATE; ROLLBACK'));
    const before = Date.now();
    const { write } = await startService(store, { writes: { outside: outside(seen, lock) } });
    assert.deepEqual(await write('outside', mark(store)), { status: 200, body: { done: true } });
    const [first] = seen;
    assert.ok(first!.now >= before && first!.now <= Date.now());
    assert.equal(first!.prepared.folder, store.file);
    assert.ok(seen.slice(1).every((context) => context.now === first!.now && context.prepared === first!.prepared));
    // prepare and the five parts.
    assert.equal(seen.length, 6);
    assert.equal(store.entry(1)!.content, `${store.file} ${first!.now}`);
  });

  test('can refuse the write, which changes nothing', async () => {
    const store = await createWriteStore();
    const failing = (error: Error): DataWrite<{ id: number; version: string }> => ({ ...markWrite, prepare: async () => { throw error; } });
    const { write } = await startService(store, { writes: { refuses: failing(new WriteRefused('not-allowed')), breaks: failing(new Error('broken')) } });
    await refused(store, 409, 'not-allowed', () => write('refuses', mark(store)));
    await refused(store, 500, 'write-failed', () => write('breaks', mark(store)));
  });
});

describe('a write that would make a second entry with the same key', () => {
  test('is refused as a duplicate, also when the database finds it', async () => {
    const store = await createWriteStore();
    store.change((database) => database.exec('CREATE UNIQUE INDEX entries_content ON entries(content)'));
    const content = String(store.entry(2)!.content);
    const own: DataWrite<{ id: number; version: string }> = { ...markWrite, apply: () => { throw new WriteRefused('duplicate'); } };
    const { write } = await startService(store, { writes: { ...writes, own } });
    await refused(store, 409, 'duplicate', () => write('entry-edit', { ...mark(store), content }));
    await refused(store, 409, 'duplicate', () => write('own', mark(store)));
  });

  test('is the only failure of the database that gets this code', async () => {
    const store = await createWriteStore();
    const broken: DataWrite<{ id: number; version: string }> = { ...markWrite, apply: (database) => { database.run('UPDATE entries SET content = NULL WHERE id = 1'); } };
    store.change((database) => database.exec(`CREATE TRIGGER entries_filled BEFORE UPDATE ON entries WHEN new.content IS NULL
      BEGIN SELECT RAISE(ABORT, 'content is needed'); END`));
    const { write } = await startService(store, { writes: { broken } });
    await refused(store, 500, 'write-failed', () => write('broken', mark(store)));
  });
});

describe('the state of editing', () => {
  const state = async (editing: Editing) => {
    const store = await createWriteStore();
    const { send } = await startService(store, editing);
    const { status, body } = await send('GET', '/dashboard/editing');
    assert.equal(status, 200);
    assert.equal(body.state, 'ready');
    return body.editing;
  };

  test('is on only when the setting says so', async () => {
    assert.equal(await state({}), true);
    assert.equal(await state({ readSettings: async () => ({ 'allow-editing': 'false' }) }), false);
    assert.equal(await state({ readSettings: async () => ({}) }), false);
    assert.equal(await state({ readSettings: async () => { throw new Error('host away'); } }), false);
    assert.equal(await state({ readSettings: undefined }), false);
  });
});

describe('the version token', () => {
  const row = { id: 1, content: 'a', status: 'active', project_path: 'git:aaaa' };

  test('covers the fields that the page saw, and no others', () => {
    const token = entryToken.of(row);
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(entryToken.of({ ...row }), token);
    assert.equal(entryToken.of({ ...row, updated_at: 5 }), token);
    for (const change of [{ content: 'b' }, { status: 'archived' }, { id: 2 }, { project_path: null }]) {
      assert.notEqual(entryToken.of({ ...row, ...change }), token);
    }
  });

  test('is the same on both threads of one service, and another after a restart', async () => {
    const script = "import('./service/write-version.ts').then((m) => process.stdout.write(m.entryVersion('a', ['id']).of({ id: 1 })))";
    const run = async (serviceToken: string) => (await promisify(execFile)(process.execPath, ['--import', 'tsx', '-e', script],
      { env: { ...process.env, OPENCHAMBER_SERVICE_TOKEN: serviceToken } })).stdout;
    const first = await run('one');
    assert.equal(await run('one'), first);
    assert.notEqual(await run('two'), first);
  });
});

describe('text that the page did not get whole', () => {
  const secret = `token ghp_${'a'.repeat(36)}`;
  const holding = async (content: string) => {
    const store = await createWriteStore();
    store.change((database) => database.prepare('UPDATE entries SET content = ? WHERE id = 1').run(content));
    const { write } = await service(store);
    return { store, edit: (next: string) => write('entry-edit', { ...mark(store), content: next }) };
  };

  test('is not saved over: hidden, with a mark of hiding, or cut by the reader', async () => {
    for (const [stored, next] of [
      [secret, 'new'],
      ['plain', 'now <GITHUB_TOKEN_REDACTED>'],
      ['plain', 'now <REDACTED:password>'],
      ['x'.repeat(TEXT_LIMIT + 1), 'new'],
      ['\u{1F600}'.repeat(TEXT_LIMIT + 1), 'new'],
    ]) {
      const { store, edit } = await holding(stored!);
      await refused(store, 409, 'text-not-editable', () => edit(next!));
    }
  });

  test('is saved over when the reader sends it whole, counted as characters', async () => {
    for (const [stored, next] of [['x'.repeat(TEXT_LIMIT), 'new'], ['\u{1F600}'.repeat(TEXT_LIMIT), 'new'], ['plain', 'new text with <b>markup</b>']]) {
      const { store, edit } = await holding(stored!);
      assert.deepEqual(await edit(next!), { status: 200, body: { done: true } });
      assert.equal(store.entry(1)!.content, next);
    }
  });

  test('is checked after the entry, so a change by another is reported as a change', async () => {
    const { store, edit } = await holding(secret);
    const stale = mark(store);
    store.change((database) => database.exec("UPDATE entries SET status = 'archived' WHERE id = 1"));
    const { write } = await service(store);
    await refused(store, 409, 'changed', () => write('entry-edit', { ...stale, content: 'new' }));
    await refused(store, 409, 'text-not-editable', () => edit('new'));
  });

  test('does not hold back a write that saves no text', async () => {
    const { store } = await holding(secret);
    const { write } = await service(store);
    assert.deepEqual(await write('entry-mark', mark(store)), { status: 200, body: { done: true } });
  });
});

describe('a registered write', () => {
  test('can only be a strict object body', () => {
    assert.throws(() => z.parse(editWrite.body, { id: 1, version: 'v', content: 'c', extra: true }));
  });
});
