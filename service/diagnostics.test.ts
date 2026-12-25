import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { projectHash } from './magic-context-rpc.js';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  buildSnapshot,
  emptyDatabaseDiagnostics,
  readDatabaseProviders,
  resolveDataPaths,
  type DataPaths,
  safeCause,
} from './diagnostics.js';
import {
  parseDiagnosticsResponse,
  parseEventPage,
  preserveLastGoodEvents,
  type DiagnosticsResponse,
  type EventPageDto,
} from '../shared.js';

const roots: string[] = [];
type FixtureDatabasePaths = { magicContext: string; openCode: string };

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

const temporaryRoot = async (): Promise<string> => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'magic-context-extension-test-'));
  roots.push(root);
  return root;
};

const createDatabases = (root: string): FixtureDatabasePaths => {
  const magicContext = path.join(root, 'context.db');
  const contextDb = new DatabaseSync(magicContext);
  contextDb.exec(`
    CREATE TABLE session_meta (
      session_id TEXT, harness TEXT, last_input_tokens INTEGER,
      last_context_percentage REAL, last_usage_context_limit INTEGER
    );
    CREATE TABLE compartments (id TEXT, session_id TEXT);
    CREATE TABLE memories (id TEXT, project_path TEXT, status TEXT);
    CREATE TABLE session_projects (session_id TEXT, harness TEXT, project_path TEXT);
    CREATE TABLE pending_ops (id TEXT, session_id TEXT);
    CREATE TABLE notes (id TEXT, session_id TEXT, type TEXT, status TEXT);
    CREATE TABLE transform_decisions (
      session_id TEXT, harness TEXT, message_id TEXT, decision TEXT,
      materialize_reason TEXT, emergency INTEGER
    );
  `);
  contextDb.prepare('INSERT INTO session_meta VALUES (?, ?, ?, ?, ?)').run('ses_fixture', 'opencode', 210_000, 22.8, 922_000);
  contextDb.prepare('INSERT INTO compartments VALUES (?, ?)').run('compartment-1', 'ses_fixture');
  contextDb.prepare('INSERT INTO memories VALUES (?, ?, ?)').run('memory-1', 'git:fixture', 'active');
  contextDb.prepare('INSERT INTO session_projects VALUES (?, ?, ?)').run('ses_fixture', 'opencode', 'git:fixture');
  contextDb.prepare('INSERT INTO pending_ops VALUES (?, ?)').run('op-1', 'ses_fixture');
  contextDb.prepare('INSERT INTO notes VALUES (?, ?, ?, ?)').run('note-1', 'ses_fixture', 'session', 'active');
  contextDb.prepare('INSERT INTO transform_decisions VALUES (?, ?, ?, ?, ?, ?)')
    .run('ses_fixture', 'opencode', 'message-1', 'materialize', 'context threshold', 0);
  contextDb.close();

  const openCode = path.join(root, 'opencode.db');
  const openCodeDb = new DatabaseSync(openCode);
  openCodeDb.exec('CREATE TABLE message (id TEXT, session_id TEXT, time_created INTEGER, data TEXT)');
  const data = JSON.stringify({
    role: 'assistant',
    tokens: { input: 300, cache: { read: 600, write: 100 }, total: 1_000 },
  });
  openCodeDb.prepare('INSERT INTO message VALUES (?, ?, ?, ?)').run('message-1', 'ses_fixture', Date.now(), data);
  openCodeDb.prepare('INSERT INTO message VALUES (?, ?, ?, ?)').run('message-other', 'ses_other', Date.now(), data);
  openCodeDb.close();
  return { magicContext, openCode };
};

const fixtureDataPaths = (root: string, databases: FixtureDatabasePaths): DataPaths => ({
  magicContextStorageDir: root,
  magicContextDatabase: databases.magicContext,
  openCodeDatabase: databases.openCode,
  magicContextLog: path.join(root, 'magic-context.log'),
});

const sourceStatus = (source: 'magic-context-log'): DiagnosticsResponse['sources']['logTail'] => ({
  source,
  state: 'unknown',
  observedAt: null,
  freshness: 'unknown',
  ageMs: null,
  capabilities: [
    { id: 'log.incremental-tail', state: 'unavailable' },
    { id: 'log.metadata-parser', state: 'available' },
  ],
});

describe('read-only database providers and normalized snapshots', () => {
  test('resolves established default data paths', () => {
    assert.deepEqual(resolveDataPaths('/home/test', '/tmp'), {
      magicContextStorageDir: '/home/test/.local/share/cortexkit/magic-context',
      magicContextDatabase: '/home/test/.local/share/cortexkit/magic-context/context.db',
      openCodeDatabase: '/home/test/.local/share/opencode/opencode.db',
      magicContextLog: '/tmp/opencode/magic-context/magic-context.log',
      magicContextLogFallbacks: [
        '/tmp/opencode2/magic-context/magic-context.log',
        '/home/test/.local/share/cortexkit/magic-context/logs/opencode2/magic-context.log',
        '/home/test/.local/share/cortexkit/magic-context/logs/opencode/magic-context.log',
      ],
      magicContextViewLogs: [
        ...['opencode', 'opencode2', 'pi', 'omp', 'dashboard'].map((harness) => `/tmp/${harness}/magic-context/magic-context.log`),
        ...['magic-context.opencode.log', 'magic-context.opencode2.log', 'magic-context.pi.log', 'magic-context.omp.log', 'magic-context.log', 'opencode2/magic-context.log', 'opencode/magic-context.log']
          .map((name) => `/home/test/.local/share/cortexkit/magic-context/logs/${name}`),
      ],
      magicContextUserConfig: '/home/test/.config/cortexkit/magic-context.jsonc',
    });
  });

  test('returns session-scoped token usage, durable counts, and normalized transform causes read-only', async () => {
    const root = await temporaryRoot();
    const databases = createDatabases(root);
    const result = await readDatabaseProviders({ sessionId: 'ses_fixture', paths: fixtureDataPaths(root, databases) });
    assert.deepEqual(result.database.magicContext, {
      counts: { compartments: 1, memories: 1, pendingOps: 1, sessionNotes: 1 },
      context: { inputTokens: 210_000, contextLimit: 922_000, usagePercent: 22.8 },
    });
    assert.equal(result.database.openCode.lastInputTokens, 300);
    assert.equal(result.database.openCode.cacheEvents.length, 1);
    const cacheEvent = result.database.openCode.cacheEvents[0];
    assert.ok(cacheEvent?.at && Number.isFinite(Date.parse(cacheEvent.at)));
    assert.deepEqual({
      inputTokens: cacheEvent?.inputTokens,
      cacheRead: cacheEvent?.cacheRead,
      cacheWrite: cacheEvent?.cacheWrite,
      totalTokens: cacheEvent?.totalTokens,
      hitRatio: cacheEvent?.hitRatio,
      cause: cacheEvent?.cause,
    }, {
      inputTokens: 300, cacheRead: 600, cacheWrite: 100, totalTokens: 1_000, hitRatio: 0.6, cause: 'materialized',
    });
    assert.equal(result.magicContextStatus.state, 'ready');
    assert.equal(result.openCodeStatus.state, 'ready');

    const verifyContext = new DatabaseSync(databases.magicContext, { readOnly: true });
    assert.equal(verifyContext.prepare('SELECT COUNT(*) AS count FROM memories').get()?.count, 1);
    assert.throws(() => verifyContext.exec('DELETE FROM memories'));
    verifyContext.close();
    const verifyOpenCode = new DatabaseSync(databases.openCode, { readOnly: true });
    assert.equal(verifyOpenCode.prepare('SELECT COUNT(*) AS count FROM message WHERE session_id = ?').get('ses_fixture')?.count, 1);
    assert.throws(() => verifyOpenCode.exec('DELETE FROM message'));
    verifyOpenCode.close();
  });

  test('reads usage and decision causes from rows with the OpenCode 2 harness name', async () => {
    const root = await temporaryRoot();
    const databases = createDatabases(root);
    const db = new DatabaseSync(databases.magicContext);
    db.exec("UPDATE session_meta SET harness = 'opencode2'; UPDATE transform_decisions SET harness = 'opencode2'");
    db.close();
    const result = await readDatabaseProviders({ sessionId: 'ses_fixture', paths: fixtureDataPaths(root, databases) });
    assert.equal(result.database.magicContext.context?.inputTokens, 210_000);
    assert.equal(result.database.openCode.cacheEvents[0]?.cause, 'materialized');
  });

  const addSavedValues = (databasePath: string): void => {
    const db = new DatabaseSync(databasePath);
    db.exec(`
      ALTER TABLE session_meta ADD COLUMN system_prompt_tokens INTEGER;
      ALTER TABLE session_meta ADD COLUMN conversation_tokens INTEGER;
      ALTER TABLE session_meta ADD COLUMN tool_call_tokens INTEGER;
      ALTER TABLE session_meta ADD COLUMN compartment_in_progress INTEGER;
      ALTER TABLE session_meta ADD COLUMN cache_ttl TEXT;
      ALTER TABLE session_meta ADD COLUMN last_response_time INTEGER;
      ALTER TABLE session_meta ADD COLUMN cached_m0_bytes BLOB;
      ALTER TABLE session_meta ADD COLUMN cached_m1_bytes BLOB;
      CREATE TABLE task_schedule_state (project_path TEXT, task TEXT, last_run_at INTEGER);
      UPDATE session_meta SET system_prompt_tokens = 9000, conversation_tokens = 23000, tool_call_tokens = 95000,
        compartment_in_progress = 1, cache_ttl = '5m', last_response_time = 1790000000000,
        cached_m0_bytes = 'SECRET-BLOCK', cached_m1_bytes = 'SECRET-BLOCK';
      INSERT INTO task_schedule_state VALUES ('git:fixture', 'verify', 1790000100000), ('git:fixture', 'curate', 1790000050000), ('git:other', 'curate', 1799999999999);
    `);
    db.close();
  };

  const snapshotFor = (root: string, databases: FixtureDatabasePaths, directory: string | null = null) => buildSnapshot({
    sessionId: 'ses_fixture', directory, paths: fixtureDataPaths(root, databases), logStatus: sourceStatus('magic-context-log'),
  });

  test('reads the saved sidebar values when live RPC is unavailable and never reads the cached blocks', async () => {
    const root = await temporaryRoot();
    const databases = createDatabases(root);
    addSavedValues(databases.magicContext);
    const snapshot = await snapshotFor(root, databases);
    assert.deepEqual(snapshot.savedSidebar, {
      source: 'magic-context-db',
      savedAt: new Date(1790000000000).toISOString(),
      systemPromptTokens: 9000,
      conversationTokens: 23000,
      toolCallTokens: 95000,
      compartmentInProgress: true,
      cacheTtl: '5m',
      lastDreamerRunAt: new Date(1790000100000).toISOString(),
    });
    assert.equal(JSON.stringify(snapshot).includes('SECRET-BLOCK'), false);
    assert.deepEqual(parseDiagnosticsResponse(JSON.stringify(snapshot))?.savedSidebar, snapshot.savedSidebar);
  });

  test('leaves saved sidebar values unavailable instead of zero when the schema lacks them', async () => {
    const root = await temporaryRoot();
    const snapshot = await snapshotFor(root, createDatabases(root));
    assert.deepEqual(snapshot.savedSidebar, {
      source: 'magic-context-db', savedAt: null, systemPromptTokens: null, conversationTokens: null,
      toolCallTokens: null, compartmentInProgress: null, cacheTtl: null, lastDreamerRunAt: null,
    });
  });

  test('uses live RPC data instead of saved values when it is available', async () => {
    const root = await temporaryRoot();
    const databases = createDatabases(root);
    addSavedValues(databases.magicContext);
    const directory = path.join(root, 'project');
    await fs.mkdir(directory);
    const rpc = http.createServer((request, response) => {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(request.url === '/health' ? { ok: true, pid: 4242 } : { sessionId: 'ses_fixture', inputTokens: 5 }));
    });
    await new Promise<void>((resolve) => rpc.listen(0, '127.0.0.1', () => resolve()));
    try {
      const discovery = path.join(root, 'rpc', projectHash(directory));
      await fs.mkdir(discovery, { recursive: true });
      await fs.writeFile(path.join(discovery, 'port-4242.json'), JSON.stringify({
        port: (rpc.address() as AddressInfo).port, pid: 4242, started_at: 1, token: 'a'.repeat(64),
      }));
      const snapshot = await snapshotFor(root, databases, directory);
      assert.equal(snapshot.liveSidebar?.usage.inputTokens, 5);
      assert.equal(snapshot.savedSidebar, null);
    } finally {
      rpc.closeAllConnections();
      await new Promise<void>((resolve) => rpc.close(() => resolve()));
    }
  });

  test('counts only the active session notes of the session', async () => {
    const root = await temporaryRoot();
    const databases = createDatabases(root);
    const db = new DatabaseSync(databases.magicContext);
    db.exec(`INSERT INTO notes VALUES ('note-2', 'ses_fixture', 'session', 'dismissed'), ('note-3', 'ses_fixture', 'smart', 'active'),
      ('note-4', 'ses_other', 'session', 'active')`);
    db.close();
    const result = await readDatabaseProviders({ sessionId: 'ses_fixture', paths: fixtureDataPaths(root, databases) });
    assert.equal(result.database.magicContext.counts?.sessionNotes, 1);
    const noSession = await readDatabaseProviders({ sessionId: null, paths: fixtureDataPaths(root, databases) });
    assert.equal(noSession.database.magicContext.counts?.sessionNotes, null);
  });

  // The panel says that tables are missing for a partial database, so partial is about the schema only.
  test('reports a database with every table as ready when a count has nothing to count', async () => {
    const root = await temporaryRoot();
    const databases = createDatabases(root);
    for (const sessionId of [null, 'ses_without_project', 'ses_fixture']) {
      const result = await readDatabaseProviders({ sessionId, paths: fixtureDataPaths(root, databases) });
      assert.equal(result.magicContextStatus.state, 'ready', String(sessionId));
      // The count stays unavailable, and says so.
      assert.equal(result.magicContextStatus.capabilities[0].state, sessionId === 'ses_fixture' ? 'available' : 'partial', String(sessionId));
    }
  });

  test('reports a database without an expected table or column as partial, with and without a session', async () => {
    const changes = [
      'DROP TABLE compartments', 'DROP TABLE memories', 'DROP TABLE session_projects', 'DROP TABLE pending_ops', 'DROP TABLE notes',
      'ALTER TABLE memories DROP COLUMN project_path', 'ALTER TABLE memories DROP COLUMN status',
      'ALTER TABLE session_projects DROP COLUMN project_path', 'ALTER TABLE notes DROP COLUMN type',
    ];
    for (const change of changes) {
      const root = await temporaryRoot();
      const databases = createDatabases(root);
      const db = new DatabaseSync(databases.magicContext);
      db.exec(change);
      db.close();
      for (const sessionId of [null, 'ses_fixture']) {
        const result = await readDatabaseProviders({ sessionId, paths: fixtureDataPaths(root, databases) });
        assert.equal(result.magicContextStatus.state, 'partial', `${change}, ${sessionId}`);
      }
    }
  });

  test('counts only the active memories of the session project', async () => {
    const root = await temporaryRoot();
    const databases = createDatabases(root);
    const db = new DatabaseSync(databases.magicContext);
    db.exec(`INSERT INTO memories VALUES ('memory-2', 'git:fixture', 'archived'), ('memory-3', 'git:other', 'active')`);
    db.close();
    const read = async (sessionId: string | null) =>
      (await readDatabaseProviders({ sessionId, paths: fixtureDataPaths(root, databases) })).database.magicContext.counts?.memories;
    assert.equal(await read('ses_fixture'), 1);
    assert.equal(await read('ses_unknown'), null);
    assert.equal(await read(null), null);
  });

  test('reads assistant usage from the OpenCode 2 message table, where the role is in the type column', async () => {
    const root = await temporaryRoot();
    const databases = createDatabases(root);
    const openCode = path.join(root, 'opencode-2.db');
    const db = new DatabaseSync(openCode);
    db.exec('CREATE TABLE session_message (id TEXT, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, data TEXT)');
    const insert = db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)');
    const usage = JSON.stringify({ tokens: { input: 120, output: 5, cache: { read: 880, write: 40 } } });
    insert.run('message-1', 'ses_fixture', 'assistant', 1, 1_790_000_000_000, usage);
    insert.run('message-2', 'ses_fixture', 'user', 2, 1_790_000_100_000, usage);
    insert.run('message-3', 'ses_other', 'assistant', 3, 1_790_000_200_000, usage);
    db.close();
    const result = await readDatabaseProviders({ sessionId: 'ses_fixture', paths: fixtureDataPaths(root, { ...databases, openCode }) });
    assert.equal(result.database.openCode.cacheEvents.length, 1);
    assert.equal(result.database.openCode.lastInputTokens, 120);
    assert.equal(result.database.openCode.cacheEvents[0]?.cacheRead, 880);
    assert.equal(result.database.openCode.cacheEvents[0]?.cause, 'materialized');
  });

  test('counts written cache tokens in the hit ratio, so a mostly written step is not 100%', async () => {
    const root = await temporaryRoot();
    const databases = createDatabases(root);
    const openCode = path.join(root, 'opencode-write.db');
    const db = new DatabaseSync(openCode);
    db.exec('CREATE TABLE message (id TEXT, session_id TEXT, time_created INTEGER, data TEXT)');
    const insert = db.prepare('INSERT INTO message VALUES (?, ?, ?, ?)');
    const usage = (input: number, read: number, write: number) =>
      JSON.stringify({ role: 'assistant', tokens: { input, cache: { read, write } } });
    insert.run('mostly-written', 'ses_fixture', 1_790_000_000_000, usage(0, 43_700, 201_800));
    insert.run('nothing-written', 'ses_fixture', 1_790_000_100_000, JSON.stringify({ role: 'assistant', tokens: { input: 250, cache: { read: 750 } } }));
    db.close();
    const result = await readDatabaseProviders({ sessionId: 'ses_fixture', paths: fixtureDataPaths(root, { ...databases, openCode }) });
    assert.deepEqual(result.database.openCode.cacheEvents.map((event) => event.hitRatio), [0.75, 43_700 / 245_500]);
  });

  test('takes each session from the message table that holds its newest assistant row', async () => {
    const root = await temporaryRoot();
    const databases = createDatabases(root);
    const db = new DatabaseSync(databases.openCode);
    db.exec('CREATE TABLE session_message (id TEXT, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, data TEXT)');
    const inputTokens = async (sessionId: string): Promise<(number | null | undefined)[]> => {
      const result = await readDatabaseProviders({ sessionId, paths: fixtureDataPaths(root, databases) });
      assert.equal(result.openCodeStatus.state, 'ready', sessionId);
      return result.database.openCode.cacheEvents.map((event) => event.inputTokens);
    };
    // A migrated store has both tables; session_message can stay empty.
    assert.deepEqual(await inputTokens('ses_fixture'), [300], 'empty session_message table');

    const usage = (input: number): string => JSON.stringify({ role: 'assistant', tokens: { input } });
    const old = db.prepare('INSERT INTO message VALUES (?, ?, ?, ?)');
    const current = db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)');
    old.run('a-old', 'ses_moved', 1_790_000_000_000, usage(1));
    current.run('a-new', 'ses_moved', 'assistant', 1, 1_790_000_100_000, usage(2));
    old.run('b-old', 'ses_returned', 1_790_000_100_000, usage(3));
    current.run('b-new', 'ses_returned', 'assistant', 1, 1_790_000_000_000, usage(4));
    // A newer row that is not an assistant answer does not move the session to the other table.
    old.run('c-old', 'ses_switched', 1_790_000_000_000, usage(5));
    current.run('c-new', 'ses_switched', 'model-switched', 1, 1_790_000_100_000, '{}');
    current.run('d-new', 'ses_only_current', 'assistant', 1, 1_790_000_000_000, usage(6));
    db.close();

    assert.deepEqual(await inputTokens('ses_moved'), [2]);
    assert.deepEqual(await inputTokens('ses_returned'), [3]);
    assert.deepEqual(await inputTokens('ses_switched'), [5]);
    assert.deepEqual(await inputTokens('ses_only_current'), [6]);
    const none = await readDatabaseProviders({ sessionId: 'ses_none', paths: fixtureDataPaths(root, databases) });
    assert.deepEqual(none.database.openCode.cacheEvents, []);
  });

  test('maps current materialize reasons onto the labels the panel has', () => {
    const causes = (reasons: string[]) => reasons.map((reason) => safeCause('defer', reason, 0));
    assert.deepEqual(causes(['pressure_refold']), ['threshold']);
    assert.deepEqual(causes(['ttl_idle', 'ttl_expiry']), ['cache', 'cache']);
    assert.deepEqual(causes(['host_compaction']), ['compaction']);
    assert.deepEqual(causes(['first_render', 'system_hash', 'model_change', 'explicit_flush', 'recomp', 'm1_delta', 'latest_turn_thinking_removed']),
      Array(7).fill('materialized'));
    assert.deepEqual(causes([
      'lkg_frozen_release:lkg_restart_head_changed;materialize_reason=host_compaction',
      'lkg_frozen_release:lkg_restart_head_changed;materialize_reason=ttl_idle',
      'lkg_frozen_release:lkg_restart_rebuild',
    ]), ['compaction', 'cache', 'materialized']);
    assert.equal(safeCause('defer', 'a_reason_from_a_later_version', 0), 'unknown');
    assert.equal(safeCause('defer', null, 0), null);
    assert.equal(safeCause('execute', 'ttl_idle', 1), 'emergency');
  });

  test('does not return other sessions cache events when no session is selected', async () => {
    const root = await temporaryRoot();
    const databases = createDatabases(root);
    const result = await readDatabaseProviders({ sessionId: null, paths: fixtureDataPaths(root, databases) });
    assert.deepEqual(result.database.openCode.cacheEvents, []);
    assert.equal(result.database.openCode.lastInputTokens, null);
    assert.equal(result.openCodeStatus.state, 'partial');
  });

  test('marks assistant rows without recognized usage fields partial instead of empty success', async () => {
    const root = await temporaryRoot();
    const magicContext = path.join(root, 'context.db');
    const openCode = path.join(root, 'opencode.db');
    new DatabaseSync(magicContext).close();
    const db = new DatabaseSync(openCode);
    db.exec('CREATE TABLE message (id TEXT, session_id TEXT, time_created INTEGER, data TEXT)');
    db.prepare('INSERT INTO message VALUES (?, ?, ?, ?)')
      .run('assistant-1', 'ses_fixture', Date.now(), JSON.stringify({ role: 'assistant', text: 'not returned' }));
    db.close();
    const result = await readDatabaseProviders({
      sessionId: 'ses_fixture',
      paths: fixtureDataPaths(root, { magicContext, openCode }),
    });
    assert.equal(result.openCodeStatus.state, 'partial');
    assert.equal(result.openCodeStatus.capabilities[0].state, 'partial');
    assert.deepEqual(result.database.openCode.cacheEvents, []);
  });

  test('reports missing files and unsupported schemas instead of an authoritative empty snapshot', async () => {
    const root = await temporaryRoot();
    const missingPaths: DataPaths = {
      magicContextStorageDir: root,
      magicContextDatabase: path.join(root, 'missing-context.db'),
      openCodeDatabase: path.join(root, 'missing-opencode.db'),
      magicContextLog: path.join(root, 'missing.log'),
    };
    const missing = await readDatabaseProviders({ sessionId: null, paths: missingPaths });
    assert.equal(missing.magicContextStatus.state, 'missing');
    assert.equal(missing.openCodeStatus.state, 'missing');
    assert.deepEqual(missing.database, emptyDatabaseDiagnostics());

    const context = path.join(root, 'unknown-context.db');
    const openCode = path.join(root, 'unknown-opencode.db');
    new DatabaseSync(context).close();
    new DatabaseSync(openCode).close();
    const unknown = await readDatabaseProviders({
      sessionId: null,
      paths: { ...missingPaths, magicContextDatabase: context, openCodeDatabase: openCode },
    });
    assert.equal(unknown.magicContextStatus.state, 'partial');
    assert.equal(unknown.openCodeStatus.state, 'partial');
  });

  test('reports runtimes without SQLite as unsupported without touching database paths', async () => {
    const root = await temporaryRoot();
    const paths: DataPaths = {
      magicContextStorageDir: root,
      magicContextDatabase: path.join(root, 'unread-context.db'),
      openCodeDatabase: path.join(root, 'unread-opencode.db'),
      magicContextLog: path.join(root, 'unused.log'),
    };
    const result = await readDatabaseProviders({ sessionId: 'ses_fixture', paths, sqlite: null });
    assert.equal(result.magicContextStatus.state, 'unsupported');
    assert.equal(result.openCodeStatus.state, 'unsupported');
    assert.equal(result.magicContextStatus.capabilities[0].state, 'unsupported');
    assert.deepEqual(result.database, emptyDatabaseDiagnostics());
    await assert.rejects(fs.stat(paths.magicContextDatabase), { code: 'ENOENT' });
  });

  test('marks malformed server configuration unavailable rather than using default files', async () => {
    const root = await temporaryRoot();
    const snapshot = await buildSnapshot({
      sessionId: null,
      directory: null,
      paths: {
        magicContextStorageDir: root,
        magicContextDatabase: path.join(root, 'never-read.db'),
        openCodeDatabase: path.join(root, 'never-read-opencode.db'),
        magicContextLog: path.join(root, 'never-read.log'),
      },
      logStatus: sourceStatus('magic-context-log'),
      configurationValid: false,
    });
    assert.equal(snapshot.sources.liveRpc.state, 'error');
    assert.equal(snapshot.sources.magicContextDatabase.state, 'error');
    assert.equal(snapshot.sources.openCodeDatabase.state, 'error');
    assert.equal(snapshot.liveSidebar, null);
    assert.deepEqual(snapshot.database, emptyDatabaseDiagnostics());
    assert.equal(parseDiagnosticsResponse(JSON.stringify(snapshot))?.schemaVersion, 2);
    assert.equal(parseDiagnosticsResponse(JSON.stringify({ ...snapshot, schemaVersion: 1 })), null);
  });

  test('validates event pages and preserves previous events with explicit stale state on failure', () => {
    const previous: EventPageDto = {
      schemaVersion: 1,
      observedAt: '2026-09-26T12:00:00.000Z',
      source: {
        source: 'magic-context-log', state: 'ready', observedAt: '2026-09-26T12:00:00.000Z', freshness: 'fresh', ageMs: 0,
        capabilities: [{ id: 'log.incremental-tail', state: 'available' }, { id: 'log.metadata-parser', state: 'available' }],
      },
      cursor: 'AAAAAAAAAAAAAAAAAAAAAAAA',
      events: [{ id: 'event-1', at: null, level: 'info', category: 'transform', inputTokens: null, cacheRead: null, cacheWrite: null }],
      gaps: [],
      retainedEvents: 1,
    };
    const failed: EventPageDto = {
      ...previous,
      observedAt: '2026-09-26T12:00:05.000Z',
      source: { ...previous.source, state: 'error', freshness: 'unknown' },
      events: [],
      gaps: ['source-unavailable'],
    };
    const parsed = parseEventPage(JSON.stringify(previous));
    assert.deepEqual(parsed, previous);
    const retained = preserveLastGoodEvents(previous, failed);
    assert.equal(retained.events.length, 1);
    assert.equal(retained.source.freshness, 'stale');
  });
});
