// The writes of memories against the rows that dashboard v0.21.7 makes (src-tauri/src/db.rs,
// update_memory_status and bulk_update_memory_status), with the differences that the protection adds.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, afterEach, describe, test } from 'node:test';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { insert, removeRoots } from './dashboard-fixtures.js';
import { closeServices } from './dashboard-write-fixtures.js';
import {
  createMemoryStore, DAY, hashOf, PROJECT, RAW_IDENTITY, RAW_PATH, startMemoryService, type MemoryStore,
} from './dashboard-memory-write-fixtures.js';

after(async () => { await removeRoots(); });
afterEach(async () => { await closeServices(); });

const done = { status: 200, body: { done: true } };

/** The write is refused with this status and code, and neither the store nor the data folder changes a byte. */
const refused = async (store: MemoryStore, status: number, code: string, run: () => Promise<{ status: number; body: object }>): Promise<void> => {
  const { snapshot } = await import('./dashboard-write-fixtures.js');
  const before = { store: await store.bytes(), data: await snapshot(store.data) };
  assert.deepEqual(await run(), { status, body: { error: code } });
  assert.deepEqual({ store: await store.bytes(), data: await snapshot(store.data) }, before);
};

/** Magic Context's triggers refuse a write of a managed project too; this lets it past them, to the gate's own check. */
const pastTriggers = (store: MemoryStore) => store.change((database) => database.exec('INSERT INTO context_privilege_state (id, enabled) VALUES (1, 1)'));

describe('the memories that the page reads for editing', () => {
  test('name the memory that replaced a merged one, which a restore leaves as it is', async () => {
    const store = await createMemoryStore();
    const kept = store.memory();
    const merged = store.memory({ status: 'archived', superseded_by_memory_id: kept });
    const service = await startMemoryService(store);
    const listed = await service.listed();
    assert.deepEqual([listed.get(kept)!.supersededBy, listed.get(merged)!.supersededBy], [null, kept]);
    assert.deepEqual(await service.write('memory-status', { status: 'active', entries: await service.seen(merged) }), done);
    assert.equal(store.row(merged)!.superseded_by_memory_id, kept);
  });

  test('each has a version, which no read changes and every shown field does, and says when a part is hidden', async () => {
    const store = await createMemoryStore();
    const plain = store.memory();
    const secret = store.memory({ content: 'token: ghp_abcdefghijklmnopqrstuvwxyz0123456789' });
    const service = await startMemoryService(store);
    const first = await service.listed();
    assert.match(first.get(plain)!.version, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(first.get(plain)!.textHidden, false);
    assert.equal(first.get(secret)!.textHidden, true);
    store.change((database) => database.exec('UPDATE memories SET retrieval_count = 9, updated_at = 99999'));
    assert.equal((await service.listed()).get(plain)!.version, first.get(plain)!.version);
    for (const set of ["content = 'other'", "category = 'NAMING'", "status = 'archived'", 'expires_at = 5', "project_path = 'git:other'"]) {
      const before = (await service.listed()).get(plain)!.version;
      store.change((database) => database.exec(`UPDATE memories SET ${set} WHERE id = ${plain}`));
      assert.notEqual((await service.listed()).get(plain)!.version, before, set);
    }
  });
});

describe('the version of a text', () => {
  test('changes with the text and the project, and with nothing else that a write changes', async () => {
    const store = await createMemoryStore();
    const id = store.memory();
    const service = await startMemoryService(store);
    const version = async () => (await service.listed()).get(id)!.textVersion;
    const first = await version();
    assert.match(String(first), /^[A-Za-z0-9_-]{43}$/);
    store.change((database) => database.exec("UPDATE memories SET category = 'NAMING', status = 'archived', expires_at = 5, updated_at = 99999"));
    assert.equal(await version(), first);
    for (const set of ["content = 'other'", "project_path = 'git:other'"]) {
      const before = await version();
      store.change((database) => database.exec(`UPDATE memories SET ${set} WHERE id = ${id}`));
      assert.notEqual(await version(), before, set);
    }
  });
});

describe('the status of memories', () => {
  const setStatus = async (service: Awaited<ReturnType<typeof startMemoryService>>, status: string, ...ids: number[]) =>
    service.write('memory-status', { status, entries: await service.seen(...ids) });
  const state = (store: MemoryStore, id: number) => {
    const row = store.row(id)!;
    return [row.status, row.expires_at, Number(row.updated_at) > 1_000_000];
  };

  test('permanent removes every expiry date and rebuilds the block of the project', async () => {
    const store = await createMemoryStore();
    const id = store.memory({ expires_at: Date.now() + DAY });
    const service = await startMemoryService(store);
    const before = store.row(id)!;
    assert.deepEqual(await setStatus(service, 'permanent', id), done);
    assert.deepEqual(state(store, id), ['permanent', null, true]);
    assert.deepEqual(store.epochs(), { [PROJECT]: 1 });
    assert.deepEqual(store.log(), []);
    // Nothing else of the memory changes.
    const after = store.row(id)!;
    assert.deepEqual({ ...after, status: 0, expires_at: 0, updated_at: 0 }, { ...before, status: 0, expires_at: 0, updated_at: 0 });
    assert.equal(store.rows('memory_embeddings').length, 1);
    assert.equal(store.rows('memory_verifications').length, 1);
  });

  test('active removes a date that has passed and keeps one that has not', async () => {
    const store = await createMemoryStore();
    const later = Date.now() + DAY;
    const passed = store.memory({ status: 'archived', expires_at: 5 });
    const coming = store.memory({ status: 'archived', expires_at: later });
    const service = await startMemoryService(store);
    assert.deepEqual(await setStatus(service, 'active', passed), done);
    assert.deepEqual(await setStatus(service, 'active', coming), done);
    assert.deepEqual(state(store, passed), ['active', null, true]);
    assert.deepEqual(state(store, coming), ['active', later, true]);
    assert.deepEqual(store.epochs(), { [PROJECT]: 2 });
  });

  test('the epoch changes only on a real change', async () => {
    const store = await createMemoryStore();
    const same = store.memory();
    const expired = store.memory({ expires_at: 5 });
    const service = await startMemoryService(store);
    assert.deepEqual(await setStatus(service, 'active', same), done);
    assert.deepEqual(store.epochs(), {}, 'active to active');
    assert.deepEqual(await setStatus(service, 'active', expired), done);
    assert.deepEqual(store.epochs(), { [PROJECT]: 1 }, 'an expired memory comes back');
    assert.equal(store.row(expired)!.expires_at, null);
  });

  test('archived keeps the date, writes one log entry, and writes none for an archived memory', async () => {
    const store = await createMemoryStore();
    const id = store.memory({ expires_at: 5, category: 'NAMING' });
    const service = await startMemoryService(store);
    assert.deepEqual(await setStatus(service, 'archived', id), done);
    assert.deepEqual(state(store, id), ['archived', 5, true]);
    assert.deepEqual(store.log(), [[PROJECT, 'archive', id, null, 'NAMING', null]]);
    assert.deepEqual(await setStatus(service, 'archived', id), done);
    assert.equal(store.log().length, 1);
    assert.deepEqual(store.epochs(), {});
  });

  test('rebuilds the block of every project of the workspace', async () => {
    const store = await createMemoryStore();
    const id = store.memory({ status: 'archived' });
    store.workspace([PROJECT, 'git:def5678']);
    const service = await startMemoryService(store);
    assert.deepEqual(await setStatus(service, 'active', id), done);
    assert.deepEqual(store.epochs(), { [PROJECT]: 1, 'git:def5678': 1 });
  });

  test('keeps the stored path on the row and uses the identity for the log and the epoch', async () => {
    const store = await createMemoryStore();
    const archive = store.memory({ project_path: RAW_PATH });
    const pin = store.memory({ project_path: RAW_PATH });
    const service = await startMemoryService(store);
    assert.deepEqual(await setStatus(service, 'archived', archive), done);
    assert.deepEqual(await setStatus(service, 'permanent', pin), done);
    assert.equal(store.row(pin)!.project_path, RAW_PATH);
    assert.deepEqual(store.log().map((entry) => entry[0]), [RAW_IDENTITY]);
    assert.deepEqual(store.epochs(), { [RAW_IDENTITY]: 1 });
  });

  test('of several memories follows the same rules for each, in one transaction', async () => {
    const store = await createMemoryStore();
    const active = store.memory();
    const pinned = store.memory({ status: 'permanent', project_path: 'git:def5678' });
    const gone = store.memory({ status: 'archived', expires_at: 5 });
    const untouched = store.memory();
    const service = await startMemoryService(store);
    const before = store.row(untouched);
    assert.deepEqual(await setStatus(service, 'archived', gone, pinned, active), done);
    assert.deepEqual(store.log().map((entry) => [entry[0], entry[2]]), [['git:def5678', pinned], [PROJECT, active]]);
    assert.deepEqual(store.epochs(), {});
    assert.deepEqual(await setStatus(service, 'active', active, pinned, gone), done);
    assert.deepEqual([active, pinned, gone].map((id) => [store.row(id)!.status, store.row(id)!.expires_at]),
      [['active', null], ['active', null], ['active', null]]);
    // Once for each project, however many of its memories changed.
    assert.deepEqual(store.epochs(), { [PROJECT]: 1, 'git:def5678': 1 });
    assert.deepEqual(store.row(untouched), before);
  });

  test('keeps a recovery copy of the rows that lose an expiry date, and of no others', async () => {
    const store = await createMemoryStore();
    const later = Date.now() + DAY;
    const dated = store.memory({ expires_at: later });
    const open = store.memory();
    const service = await startMemoryService(store);
    assert.deepEqual(await setStatus(service, 'archived', dated, open), done);
    assert.deepEqual(await store.copies(), []);
    const before = store.row(dated)!;
    assert.deepEqual(await setStatus(service, 'permanent', dated, open), done);
    assert.deepEqual((await store.copies()).map(({ action, kept }) => [action, kept]), [['memory-status', [{ table: 'memories', rows: [before] }]]]);
  });

  test('refuses a memory that changed after the read, and then changes none of the others', async () => {
    const store = await createMemoryStore();
    const first = store.memory();
    const second = store.memory();
    const service = await startMemoryService(store);
    const entries = await service.seen(first, second);
    store.change((database) => database.exec(`UPDATE memories SET content = 'by an agent' WHERE id = ${second}`));
    await refused(store, 409, 'changed', () => service.write('memory-status', { status: 'archived', entries }));
    await refused(store, 409, 'changed', () => service.write('memory-status', { status: 'archived', entries: [{ ...entries[0]!, id: 999 }] }));
  });

  test('refuses the second of two clicks', async () => {
    const store = await createMemoryStore();
    const id = store.memory();
    const service = await startMemoryService(store);
    const body = { status: 'permanent', entries: await service.seen(id) };
    assert.deepEqual(await service.write('memory-status', body), done);
    await refused(store, 409, 'changed', () => service.write('memory-status', body));
  });

  test('refuses the whole action when one of several memories belongs to a managed project', async () => {
    const store = await createMemoryStore();
    const normal = store.memory();
    const managed = store.memory({ project_path: 'git:managed1' });
    store.manage('git:managed1');
    pastTriggers(store);
    const service = await startMemoryService(store);
    // The normal one is named first. Archived builds no block, so only the rows name the projects.
    const body = { status: 'archived', entries: await service.seen(normal, managed) };
    await refused(store, 409, 'managed-project', () => service.write('memory-status', body));
  });

  test('refuses a project that Magic Context manages, also as a member of the workspace', async () => {
    const store = await createMemoryStore();
    const own = store.memory({ project_path: 'git:managed1' });
    const member = store.memory();
    store.manage('git:managed1');
    store.manage('git:def5678');
    store.workspace([PROJECT, 'git:def5678']);
    pastTriggers(store);
    const service = await startMemoryService(store);
    const ownBody = { status: 'archived', entries: await service.seen(own) };
    const memberBody = { status: 'permanent', entries: await service.seen(member) };
    await refused(store, 409, 'managed-project', () => service.write('memory-status', ownBody));
    await refused(store, 409, 'managed-project', () => service.write('memory-status', memberBody));
  });

  test('takes 200 memories and no more, each once, with a status of the dashboard', async () => {
    const store = await createMemoryStore();
    const ids = Array.from({ length: 201 }, () => store.memory());
    const service = await startMemoryService(store);
    // The page of the list holds the 200 newest.
    const all = await service.seen(...ids.slice(1));
    assert.equal(all.length, 200);
    const entry = all[0]!;
    for (const body of [
      { status: 'archived', entries: [] },
      { status: 'archived', entries: [...all, { id: ids[0], version: entry.version }] },
      { status: 'archived', entries: [entry, entry] },
      { status: 'deleted', entries: [entry] },
      { status: 'archived', entries: [entry], extra: 1 },
    ]) await refused(store, 400, 'invalid-request', () => service.write('memory-status', body));
    assert.deepEqual(await service.write('memory-status', { status: 'archived', entries: all }), done);
    assert.equal(store.rows('memories').filter((row) => row.status === 'archived').length, 200);
    assert.equal(store.log().length, 200);
  });

  test('changes nothing while editing is off', async () => {
    const store = await createMemoryStore();
    const id = store.memory();
    const service = await startMemoryService(store, { readSettings: async () => ({ 'allow-editing': 'false' }) });
    const entries = await service.seen(id);
    await refused(store, 403, 'editing-off', () => service.write('memory-status', { status: 'archived', entries }));
  });
});

describe('the text of a memory', () => {
  const save = async (service: Awaited<ReturnType<typeof startMemoryService>>, id: number, content: string) =>
    service.write('memory-content', { ...await service.seenText(id), content });
  const found = (store: MemoryStore, word: string) =>
    store.change((database) => database.prepare('SELECT rowid AS id FROM memories_fts WHERE memories_fts MATCH ?').all(word).map((row) => row.id));

  test('is saved trimmed, and what was made from the old text is dropped', async () => {
    const store = await createMemoryStore();
    const id = store.memory({ content: 'The old words', expires_at: 5 });
    const service = await startMemoryService(store);
    const before = store.row(id)!;
    assert.deepEqual(await save(service, id, '  New   Words here \n'), done);
    const after = store.row(id)!;
    assert.equal(after.content, 'New   Words here');
    assert.equal(after.normalized_hash, hashOf('new words here'));
    assert.deepEqual([after.shareable, after.classified_at, after.mural_cue, after.mural_cue_hash, after.mural_cue_at, after.mural_cue_rejection_count],
      [0, null, null, null, null, 0]);
    assert.ok(Number(after.updated_at) > 1_000_000);
    for (const kept of ['project_path', 'category', 'status', 'expires_at', 'importance', 'created_at']) assert.equal(after[kept], before[kept], kept);
    assert.deepEqual(store.rows('memory_verifications'), []);
    assert.deepEqual(store.rows('memory_embeddings'), []);
    assert.deepEqual(found(store, 'old'), []);
    assert.deepEqual(found(store, 'new'), [id]);
    assert.deepEqual(store.log(), [[PROJECT, 'update', id, null, 'CONSTRAINTS', 'New   Words here']]);
    // Running sessions get the change as a small addition, not as a new block.
    assert.deepEqual(store.epochs(), {});
  });

  test('keeps the old row and its file links in a recovery copy', async () => {
    const store = await createMemoryStore();
    const id = store.memory({ content: 'before' });
    const service = await startMemoryService(store);
    const row = store.row(id)!;
    const links = store.rows('memory_verifications');
    assert.deepEqual(await save(service, id, 'after'), done);
    assert.deepEqual((await store.copies()).map(({ action, kept }) => [action, kept]),
      [['memory-content', [{ table: 'memories', rows: [row] }, { table: 'memory_verifications', rows: links }]]]);
  });

  test('that did not change changes nothing', async () => {
    const store = await createMemoryStore();
    const id = store.memory({ content: 'same' });
    const service = await startMemoryService(store);
    const row = store.row(id);
    assert.deepEqual(await save(service, id, ' same '), done);
    assert.deepEqual(store.row(id), row);
    assert.equal(store.rows('memory_verifications').length, 1);
    assert.deepEqual(store.log(), []);
    assert.deepEqual(await store.copies(), []);
  });

  test('is refused when another memory of the category has it, however it is written', async () => {
    const store = await createMemoryStore();
    store.memory({ content: 'Use Bun for tests' });
    const id = store.memory({ content: 'Something else' });
    const elsewhere = store.memory({ content: 'Third', category: 'NAMING' });
    const service = await startMemoryService(store);
    const body = { ...await service.seenText(id), content: ' use   BUN for tests ' };
    await refused(store, 409, 'duplicate', () => service.write('memory-content', body));
    assert.deepEqual(await save(service, elsewhere, 'Use Bun for tests'), done);
  });

  test('is saved after the category, the status, and the expiry date changed', async () => {
    const store = await createMemoryStore();
    const id = store.memory({ content: 'before', expires_at: Date.now() + DAY });
    const service = await startMemoryService(store);
    const typed = await service.seenText(id);
    assert.deepEqual(await service.write('memory-category', { ...(await service.seen(id))[0]!, category: 'NAMING' }), done);
    for (const status of ['permanent', 'archived']) assert.deepEqual(await service.write('memory-status', { status, entries: await service.seen(id) }), done);
    assert.deepEqual(await service.write('memory-content', { ...typed, content: 'after' }), done);
    const row = store.row(id)!;
    assert.deepEqual([row.content, row.category, row.status, row.expires_at], ['after', 'NAMING', 'archived', null]);
  });

  test('is not saved over a text that another changed', async () => {
    const store = await createMemoryStore();
    const id = store.memory({ content: 'before' });
    const service = await startMemoryService(store);
    const typed = await service.seenText(id);
    store.change((database) => database.exec(`UPDATE memories SET content = 'by an agent' WHERE id = ${id}`));
    await refused(store, 409, 'changed', () => service.write('memory-content', { ...typed, content: 'after' }));
  });

  test('cannot be empty', async () => {
    const store = await createMemoryStore();
    const id = store.memory();
    const service = await startMemoryService(store);
    const entry = await service.seenText(id);
    for (const content of ['', '   \n\t ']) await refused(store, 400, 'invalid-request', () => service.write('memory-content', { ...entry, content }));
  });

  test('is not saved over when a part of it is hidden, and takes no mark of a hidden part', async () => {
    const store = await createMemoryStore();
    const secret = store.memory({ content: 'token: ghp_abcdefghijklmnopqrstuvwxyz0123456789' });
    const plain = store.memory();
    const service = await startMemoryService(store);
    const hidden = { ...await service.seenText(secret), content: 'new' };
    await refused(store, 409, 'text-not-editable', () => service.write('memory-content', hidden));
    const marked = { ...await service.seenText(plain), content: 'key <REDACTED>' };
    await refused(store, 409, 'text-not-editable', () => service.write('memory-content', marked));
  });

  test('is refused for a memory that changed, and for a managed project', async () => {
    const store = await createMemoryStore();
    const id = store.memory();
    const managed = store.memory({ project_path: 'git:managed1' });
    store.manage('git:managed1');
    pastTriggers(store);
    const service = await startMemoryService(store);
    const stale = { ...await service.seenText(id), content: 'mine' };
    const theirs = { ...(await service.seen(managed))[0]!, content: 'mine' };
    store.change((database) => database.exec(`UPDATE memories SET content = 'by an agent' WHERE id = ${id}`));
    await refused(store, 409, 'changed', () => service.write('memory-content', stale));
    await refused(store, 409, 'managed-project', () => service.write('memory-content', theirs));
  });

  test('keeps the stored path on the row and logs under the identity', async () => {
    const store = await createMemoryStore();
    const id = store.memory({ project_path: RAW_PATH });
    const service = await startMemoryService(store);
    assert.deepEqual(await save(service, id, 'new text'), done);
    assert.equal(store.row(id)!.project_path, RAW_PATH);
    assert.deepEqual(store.log().map((entry) => entry[0]), [RAW_IDENTITY]);
  });
});

describe('the category of a memory', () => {
  const move = async (service: Awaited<ReturnType<typeof startMemoryService>>, id: number, category: string) =>
    service.write('memory-category', { ...(await service.seen(id))[0]!, category });

  test('changes the row and rebuilds the block of the workspace, without a log entry or a copy', async () => {
    const store = await createMemoryStore();
    const id = store.memory();
    store.workspace([PROJECT, 'git:def5678']);
    const service = await startMemoryService(store);
    const before = store.row(id)!;
    assert.deepEqual(await move(service, id, 'NAMING'), done);
    const after = store.row(id)!;
    assert.equal(after.category, 'NAMING');
    assert.ok(Number(after.updated_at) > 1_000_000);
    assert.deepEqual({ ...after, category: 0, updated_at: 0 }, { ...before, category: 0, updated_at: 0 });
    assert.deepEqual(store.epochs(), { [PROJECT]: 1, 'git:def5678': 1 });
    assert.deepEqual(store.log(), []);
    assert.deepEqual(await store.copies(), []);
  });

  test('that is the one it has changes nothing', async () => {
    const store = await createMemoryStore();
    const id = store.memory();
    const service = await startMemoryService(store);
    const row = store.row(id);
    assert.deepEqual(await move(service, id, 'CONSTRAINTS'), done);
    assert.deepEqual(store.row(id), row);
    assert.deepEqual(store.epochs(), {});
  });

  test('is refused when the new one has the same text, and for a category that is not of the five', async () => {
    const store = await createMemoryStore();
    store.memory({ content: 'Twice', category: 'NAMING' });
    const id = store.memory({ content: 'twice' });
    const service = await startMemoryService(store);
    const entry = (await service.seen(id))[0]!;
    await refused(store, 409, 'duplicate', () => service.write('memory-category', { ...entry, category: 'NAMING' }));
    await refused(store, 400, 'invalid-request', () => service.write('memory-category', { ...entry, category: 'OTHER' }));
  });

  test('is refused for a managed project', async () => {
    const store = await createMemoryStore();
    const id = store.memory({ project_path: 'git:managed1' });
    store.manage('git:managed1');
    pastTriggers(store);
    const service = await startMemoryService(store);
    const entry = (await service.seen(id))[0]!;
    await refused(store, 409, 'managed-project', () => service.write('memory-category', { ...entry, category: 'NAMING' }));
  });
});

describe('a deleted memory', () => {
  const remove = async (service: Awaited<ReturnType<typeof startMemoryService>>, id: number) =>
    service.write('memory-delete', (await service.seen(id))[0]!);

  test('is gone with what belongs to it, and running sessions get a log entry', async () => {
    const store = await createMemoryStore();
    const id = store.memory({ content: 'Delete me', category: 'NAMING' });
    const other = store.memory();
    const service = await startMemoryService(store);
    const kept = store.row(other);
    assert.deepEqual(await remove(service, id), done);
    assert.equal(store.row(id), undefined);
    assert.deepEqual(store.row(other), kept);
    for (const table of ['memory_verifications', 'memory_embeddings']) {
      assert.deepEqual(store.rows(table).map((row) => row.memory_id), [other], table);
    }
    assert.deepEqual(store.change((database) => database.prepare("SELECT rowid FROM memories_fts WHERE memories_fts MATCH 'delete'").all()), []);
    assert.deepEqual(store.log(), [[PROJECT, 'delete', id, null, 'NAMING', null]]);
    assert.deepEqual(store.epochs(), {});
  });

  test('is kept with its file links in a recovery copy', async () => {
    const store = await createMemoryStore();
    const id = store.memory();
    const service = await startMemoryService(store);
    const row = store.row(id)!;
    const links = store.rows('memory_verifications');
    assert.deepEqual(await remove(service, id), done);
    assert.deepEqual((await store.copies()).map(({ action, kept }) => [action, kept]),
      [['memory-delete', [{ table: 'memories', rows: [row] }, { table: 'memory_verifications', rows: links }]]]);
  });

  test('logs under the identity of a stored path', async () => {
    const store = await createMemoryStore();
    const id = store.memory({ project_path: RAW_PATH });
    const service = await startMemoryService(store);
    assert.deepEqual(await remove(service, id), done);
    assert.deepEqual(store.log().map((entry) => entry[0]), [RAW_IDENTITY]);
  });

  test('is refused when it changed or is gone, for a managed project, and while editing is off', async () => {
    const store = await createMemoryStore();
    const id = store.memory();
    const managed = store.memory({ project_path: 'git:managed1' });
    store.manage('git:managed1');
    pastTriggers(store);
    const service = await startMemoryService(store);
    const entry = (await service.seen(id))[0]!;
    const theirs = (await service.seen(managed))[0]!;
    await refused(store, 409, 'managed-project', () => service.write('memory-delete', theirs));
    store.change((database) => database.exec(`UPDATE memories SET status = 'archived' WHERE id = ${id}`));
    await refused(store, 409, 'changed', () => service.write('memory-delete', entry));
    await refused(store, 409, 'changed', () => service.write('memory-delete', { id: 999, version: entry.version }));
    const off = await startMemoryService(store, { readSettings: async () => ({ 'allow-editing': 'false' }) });
    await refused(store, 403, 'editing-off', () => off.write('memory-delete', entry));
  });
});

describe('several deleted memories', () => {
  type Service = Awaited<ReturnType<typeof startMemoryService>>;
  const removeAll = async (service: Service, ...ids: number[]) => service.write('memory-bulk-delete', { entries: await service.seen(...ids) });

  test('are gone with what belongs to them, with one log entry each', async () => {
    const store = await createMemoryStore();
    const first = store.memory({ content: 'Delete me first' });
    const second = store.memory({ content: 'Delete me too', category: 'NAMING', project_path: RAW_PATH });
    const other = store.memory();
    const service = await startMemoryService(store);
    const kept = store.row(other);
    assert.deepEqual(await removeAll(service, first, second), done);
    assert.deepEqual(store.rows('memories'), [kept]);
    for (const table of ['memory_verifications', 'memory_embeddings']) {
      assert.deepEqual(store.rows(table).map((row) => row.memory_id), [other], table);
    }
    assert.deepEqual(store.change((database) => database.prepare("SELECT rowid FROM memories_fts WHERE memories_fts MATCH 'delete'").all()), []);
    assert.deepEqual(store.log(), [[PROJECT, 'delete', first, null, 'CONSTRAINTS', null], [RAW_IDENTITY, 'delete', second, null, 'NAMING', null]]);
  });

  test('change the epoch once for each project of the workspace, however many memories it loses', async () => {
    const store = await createMemoryStore();
    const own = [store.memory(), store.memory(), store.memory({ project_path: 'git:def5678' })];
    const alone = store.memory({ project_path: 'git:fff9999', status: 'permanent' });
    store.workspace([PROJECT, 'git:def5678', 'git:eee8888']);
    const service = await startMemoryService(store);
    assert.deepEqual(await removeAll(service, ...own, alone), done);
    assert.deepEqual(store.epochs(), { [PROJECT]: 1, 'git:def5678': 1, 'git:eee8888': 1, 'git:fff9999': 1 });
  });

  test('change no epoch when all of them were archived', async () => {
    const store = await createMemoryStore();
    const ids = [store.memory({ status: 'archived' }), store.memory({ status: 'archived' })];
    const service = await startMemoryService(store);
    assert.deepEqual(await removeAll(service, ...ids), done);
    assert.deepEqual(store.epochs(), {});
  });

  test('are kept whole, with their file links, in one recovery copy', async () => {
    const store = await createMemoryStore();
    const ids = [store.memory({ content: 'x'.repeat(20_000) }), store.memory()];
    const service = await startMemoryService(store);
    const rows = store.rows('memories');
    const links = store.rows('memory_verifications');
    assert.deepEqual(await removeAll(service, ...ids), done);
    assert.deepEqual((await store.copies()).map(({ action, kept }) => [action, kept]),
      [['memory-bulk-delete', [{ table: 'memories', rows }, { table: 'memory_verifications', rows: links }]]]);
  });

  test('can be put back by hand from that copy', async () => {
    const store = await createMemoryStore();
    const ids = [store.memory({ merged_from: '[7]', expires_at: 5 }), store.memory({ status: 'archived' })];
    const service = await startMemoryService(store);
    const before = { memories: store.rows('memories'), links: store.rows('memory_verifications') };
    assert.deepEqual(await removeAll(service, ...ids), done);
    const [copy] = await store.copies();
    store.change((database) => {
      database.exec('PRAGMA foreign_keys = ON');
      for (const { table, rows } of copy!.kept) for (const row of rows) insert(database, table, row as Record<string, SQLInputValue>);
    });
    assert.deepEqual({ memories: store.rows('memories'), links: store.rows('memory_verifications') }, before);
    assert.deepEqual(store.change((database) => database.prepare("SELECT rowid FROM memories_fts WHERE memories_fts MATCH 'fact'").all().length), 2);
  });

  test('are all kept when one changed, is gone, or belongs to a managed project', async () => {
    const store = await createMemoryStore();
    const first = store.memory();
    const second = store.memory();
    const managed = store.memory({ project_path: 'git:managed1' });
    store.manage('git:managed1');
    pastTriggers(store);
    const service = await startMemoryService(store);
    const entries = await service.seen(first, second);
    const theirs = (await service.seen(managed))[0]!;
    const send = (all: unknown[]) => () => service.write('memory-bulk-delete', { entries: all });
    await refused(store, 409, 'managed-project', send([...entries, theirs]));
    await refused(store, 409, 'changed', send([...entries, { id: 999, version: theirs.version }]));
    store.change((database) => database.exec(`UPDATE memories SET status = 'archived' WHERE id = ${second}`));
    await refused(store, 409, 'changed', send(entries));
  });

  test('are all kept when the copy cannot be written, the database is busy, or editing is off', async () => {
    const store = await createMemoryStore();
    const id = store.memory();
    const service = await startMemoryService(store);
    const entries = await service.seen(id);
    const without = await startMemoryService(store, { dataDirectory: undefined });
    await refused(store, 500, 'copy-failed', () => without.write('memory-bulk-delete', { entries }));
    await fs.writeFile(path.join(store.data, 'recovery'), 'not a folder');
    await refused(store, 500, 'copy-failed', () => service.write('memory-bulk-delete', { entries }));
    await fs.rm(path.join(store.data, 'recovery'));
    const other = new DatabaseSync(store.file);
    other.exec('BEGIN IMMEDIATE');
    try {
      assert.deepEqual(await service.write('memory-bulk-delete', { entries }), { status: 503, body: { error: 'busy' } });
    } finally {
      other.close();
    }
    const off = await startMemoryService(store, { readSettings: async () => ({ 'allow-editing': 'false' }) });
    await refused(store, 403, 'editing-off', () => off.write('memory-bulk-delete', { entries }));
    assert.deepEqual(await store.copies(), []);
    assert.ok(store.row(id));
  });

  test('are 200 at most, each once', async () => {
    const store = await createMemoryStore();
    const ids = Array.from({ length: 201 }, () => store.memory());
    const service = await startMemoryService(store);
    // The page of the list holds the 200 newest.
    const all = await service.seen(...ids.slice(1));
    const [entry] = all;
    for (const body of [{ entries: [...all, { id: ids[0], version: entry!.version }] }, { entries: [] }, { entries: [entry, entry] },
      { entries: [entry], extra: 1 }]) {
      await refused(store, 400, 'invalid-request', () => service.write('memory-bulk-delete', body));
    }
    assert.deepEqual(await service.write('memory-bulk-delete', { entries: all }), done);
    assert.deepEqual(store.rows('memories').map((row) => row.id), [ids[0]]);
    assert.equal(store.log().length, 200);
  });
});
