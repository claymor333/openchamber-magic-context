import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openReadOnly } from './dashboard-db.js';
import { readDashboardStatus, readDirectives } from './dashboard-directives.js';
import { createExtensionService } from './server.js';
import { defaultDataPaths } from './config.js';
import { directivesSchema, parseDto, statusSchema } from '../dashboard-shared.js';
import type { AddressInfo } from 'node:net';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

const temporaryRoot = async (): Promise<string> => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'magic-context-dashboard-test-'));
  roots.push(root);
  return root;
};

const SECRET = 'Zq9fK2mXv7';

const createContext = async (schema = ''): Promise<string> => {
  const file = path.join(await temporaryRoot(), 'context.db');
  const db = new DatabaseSync(file);
  db.exec(schema || `
    CREATE TABLE user_memories (id INTEGER PRIMARY KEY, content TEXT, status TEXT, promoted_at INTEGER,
      source_candidate_ids TEXT, created_at INTEGER, updated_at INTEGER);
    CREATE TABLE user_memory_candidates (id INTEGER PRIMARY KEY, content TEXT, session_id TEXT,
      source_compartment_start INTEGER, source_compartment_end INTEGER, created_at INTEGER);
    CREATE TABLE memories (id INTEGER);
    CREATE TABLE compartments (id INTEGER);
    CREATE TABLE notes (id INTEGER);
  `);
  if (!schema) {
    const memory = db.prepare('INSERT INTO user_memories VALUES (?, ?, ?, ?, ?, ?, ?)');
    memory.run(1, 'older directive <b>bold</b>\nsecond line', 'active', 1_790_000_000_000, '[4,5]', 1_790_000_000_000, 1_790_000_000_000);
    memory.run(2, `newer directive api_key=${SECRET}`, 'dismissed', null, 'not json', 1_790_000_500_000, 1_790_000_600_000);
    db.prepare('INSERT INTO user_memory_candidates VALUES (?, ?, ?, ?, ?, ?)')
      .run(9, `candidate with DB_PASS=${SECRET}`, 'ses_fixture', 3, 7, 1_790_000_000_000);
    db.exec('INSERT INTO memories VALUES (1), (2), (3); INSERT INTO notes VALUES (1)');
  }
  db.close();
  return file;
};

describe('dashboard database reads', () => {
  test('refuses a write on the connection that every dashboard read uses', async () => {
    const file = await createContext();
    const opened = await openReadOnly(file);
    assert.equal(opened.state, 'ready');
    assert.throws(() => opened.database!.exec('DELETE FROM memories'), /readonly|read-only/i);
    assert.throws(() => opened.database!.exec('CREATE TABLE other (id INTEGER)'), /readonly|read-only/i);
    opened.database!.close();
  });

  test('returns full directive and candidate text with credentials removed, newest first', async () => {
    const result = await readDirectives(await createContext());
    assert.equal(result.state, 'ready');
    assert.deepEqual([result.active, result.dismissed, result.candidateTotal, result.truncated], [1, 1, 1, false]);
    assert.deepEqual(result.memories.map((memory) => memory.id), [2, 1]);
    assert.equal(result.memories[1]?.content, 'older directive <b>bold</b>\nsecond line');
    assert.deepEqual(result.memories[1]?.sourceCandidateIds, [4, 5]);
    assert.deepEqual(result.memories[0]?.sourceCandidateIds, []);
    assert.equal(result.memories[0]?.promotedAt, null);
    assert.equal(result.candidates?.[0]?.sessionId, 'ses_fixture');
    assert.deepEqual([result.candidates?.[0]?.compartmentStart, result.candidates?.[0]?.compartmentEnd], [3, 7]);
    assert.equal(JSON.stringify(result).includes(SECRET), false);
    assert.ok(parseDto(directivesSchema, JSON.stringify(result)));
  });

  test('reports a missing database or table as unavailable, not as an empty list', async () => {
    const missing = await readDirectives(path.join(await temporaryRoot(), 'none.db'));
    assert.deepEqual([missing.state, missing.active, missing.memories.length], ['missing', null, 0]);
    const unsupported = await readDirectives(await createContext('CREATE TABLE other (id INTEGER)'));
    assert.deepEqual([unsupported.state, unsupported.active], ['unsupported', null]);
    const partial = await readDirectives(await createContext(
      'CREATE TABLE user_memories (id INTEGER, content TEXT, status TEXT, created_at INTEGER)'));
    assert.deepEqual([partial.state, partial.active, partial.candidates, partial.candidateTotal], ['partial', 0, null, null]);
  });

  test('caps the list and says so, while the counts stay exact', async () => {
    const file = await createContext();
    const db = new DatabaseSync(file);
    const insert = db.prepare("INSERT INTO user_memories VALUES (?, 'x', 'active', 1, '[]', 1, 1)");
    for (let id = 10; id < 612; id += 1) insert.run(id);
    db.close();
    const result = await readDirectives(file);
    assert.deepEqual([result.memories.length, result.active, result.truncated], [500, 603, true]);
  });

  test('keeps the answer under the byte limit of the host when characters take several bytes', async () => {
    // The host drops an answer over 8,000,000 bytes. Both texts stay far below that in characters.
    for (const [name, content] of [
      ['three bytes a character', '€ '.repeat(20_000)],
      ['six bytes a character once encoded', '\u0001'.repeat(20_000)],
    ] as const) {
      const file = await createContext();
      const db = new DatabaseSync(file);
      const memory = db.prepare("INSERT INTO user_memories VALUES (?, ?, 'active', 1, '[]', ?, 1)");
      for (let id = 10; id < 110; id += 1) memory.run(id, content, 1_800_000_000_000 + id);
      const candidate = db.prepare('INSERT INTO user_memory_candidates VALUES (?, ?, ?, 1, 2, ?)');
      for (let id = 10; id < 110; id += 1) candidate.run(id, content, 'ses_fixture', 1_800_000_000_000 + id);
      db.close();
      const result = await readDirectives(file);
      assert.ok(Buffer.byteLength(JSON.stringify(result)) <= 8_000_000, `${name}: ${Buffer.byteLength(JSON.stringify(result))} bytes`);
      // Whole entries are left out, the newest stay, and the counts stay exact.
      assert.deepEqual([result.truncated, result.active, result.candidateTotal, result.memories[0]?.id], [true, 101, 101, 109], name);
      assert.equal(result.memories[0]?.content, content, name);
    }
  });

  test('counts rows for the status line and leaves a missing table unknown', async () => {
    const file = await createContext();
    const result = await readDashboardStatus(file);
    assert.equal(result.state, 'partial');
    assert.deepEqual(result.counts, { memories: 3, compartments: 0, facts: null, notes: 1 });
    assert.equal(result.databaseBytes, (await fs.stat(file)).size);
    assert.ok(parseDto(statusSchema, JSON.stringify(result)));
    assert.equal((await readDashboardStatus(path.join(await temporaryRoot(), 'none.db'))).state, 'missing');
  });

  test('serves the dashboard routes only with the token and without parameters', async () => {
    const root = await temporaryRoot();
    const paths = { ...defaultDataPaths(root, root), magicContextDatabase: await createContext() };
    const server = createExtensionService({ port: 1, token: 'test-token', config: { paths, state: 'default' }, logProvider: null });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const get = (url: string, token = 'test-token', method = 'GET') => fetch(`${base}${url}`, { method, headers: { authorization: `Bearer ${token}` } });
    try {
      for (const route of ['/dashboard/status', '/dashboard/directives', '/dashboard/projects', '/dashboard/cache/sessions', '/dashboard/config', '/dashboard/logs']) {
        assert.equal((await get(route)).status, 200, route);
        assert.equal((await get(route, 'wrong')).status, 401, route);
        assert.equal((await get(route, 'test-token', 'POST')).status, 404, route);
        assert.equal((await get(`${route}?path=/etc/passwd`)).status, 400, route);
      }
      assert.equal((await get('/dashboard/cache/sessions?harness=opencode2&subagents=1&limit=400')).status, 200);
      for (const query of ['?harness=claude_code', '?harness=all', '?harness=']) assert.equal((await get(`/dashboard/cache/sessions${query}`)).status, 400, query);
      assert.equal((await get('/dashboard/cache/events?session=ses_abc&limit=1000')).status, 200);
      for (const query of ['', '?limit=200', '?session=../x', '?session=ses_abc&limit=5000', '?session=ses_abc&session=ses_def']) {
        assert.equal((await get(`/dashboard/cache/events${query}`)).status, 400, query);
      }
      assert.equal((await get('/dashboard/config/project?id=0123456789abcdef')).status, 200);
      for (const query of ['', '?id=../../x', '?id=0123', '?path=/etc/passwd']) assert.equal((await get(`/dashboard/config/project${query}`)).status, 400, query);
      assert.equal((await get('/dashboard/logs?cursor=1-2-3')).status, 200);
      for (const query of ['?cursor=', '?cursor=/etc/passwd', '?cursor=1-2', '?cursor=1-2-3&cursor=1-2-3']) {
        assert.equal((await get(`/dashboard/logs${query}`)).status, 400, query);
      }
      assert.equal((await get('/dashboard/unknown')).status, 404);
      const body = await (await get('/dashboard/directives')).text();
      assert.equal(body.includes(SECRET), false);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
