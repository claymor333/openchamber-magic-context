import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { readCommandOutcomes } from './command-outcomes.js';
import { parseCommandOutcomes } from '../shared.js';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

const temporaryDatabase = async (sql: string): Promise<string> => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'magic-context-commands-'));
  roots.push(root);
  const filePath = path.join(root, 'context.db');
  const database = new DatabaseSync(filePath);
  database.exec(sql);
  database.close();
  return filePath;
};

const SCHEMA = `
  CREATE TABLE session_meta (session_id TEXT, harness TEXT, compartment_in_progress INTEGER);
  CREATE TABLE historian_runs (
    id INTEGER PRIMARY KEY, session_id TEXT, harness TEXT, run_kind TEXT, status TEXT, failure_reason TEXT,
    chunk_start_ordinal INTEGER, chunk_end_ordinal INTEGER, compartments_produced INTEGER, created_at INTEGER
  );
  CREATE TABLE dream_runs (
    id INTEGER PRIMARY KEY, project_path TEXT, finished_at INTEGER, tasks_json TEXT,
    tasks_succeeded INTEGER, tasks_failed INTEGER
  );
  CREATE TABLE session_projects (session_id TEXT, harness TEXT, project_path TEXT);
  CREATE TABLE pending_ops (id INTEGER PRIMARY KEY, session_id TEXT, operation TEXT);
  CREATE TABLE compartments (id INTEGER PRIMARY KEY, session_id TEXT, created_at INTEGER);
  CREATE TABLE compartment_chunk_embeddings (id INTEGER PRIMARY KEY, compartment_id INTEGER, session_id TEXT);
  INSERT INTO session_meta VALUES ('ses_one', 'opencode2', 0);
  INSERT INTO session_projects VALUES ('ses_one', 'opencode2', 'git:one');
`;

const run = (session: string, kind: string, status: string, from: number, to: number, sections: number, at: number): string =>
  `INSERT INTO historian_runs (session_id, harness, run_kind, status, failure_reason, chunk_start_ordinal, chunk_end_ordinal, compartments_produced, created_at)
   VALUES ('${session}', 'opencode2', '${kind}', '${status}', 'SECRET-REASON', ${from}, ${to}, ${sections}, ${at});`;

const section = (at: number): string => `INSERT INTO compartments (session_id, created_at) VALUES ('ses_one', ${at});`;

describe('Magic Context command outcomes', () => {
  test('reports the latest rebuild of one session across its passes and ignores other sessions', async () => {
    const filePath = await temporaryDatabase(SCHEMA
      + run('ses_one', 'recomp', 'success', 1, 90, 7, 1_790_000_000_000)
      + run('ses_one', 'recomp', 'success', 1, 40, 2, 1_790_000_100_000)
      + run('ses_one', 'recomp', 'success', 41, 95, 3, 1_790_000_200_000)
      + run('ses_one', 'incremental', 'noop', 96, 99, 0, 1_790_000_300_000)
      + run('ses_two', 'recomp', 'failed', 1, 5, 0, 1_790_000_400_000)
      + section(1_790_000_250_000));
    const outcomes = await readCommandOutcomes({ sessionId: 'ses_one', databasePath: filePath });
    assert.deepEqual(outcomes.recomp, {
      latest: { status: 'success', sections: 5, fromMessage: 1, toMessage: 95, at: new Date(1_790_000_200_000).toISOString() },
    });
    assert.deepEqual(outcomes.history, { latest: { status: 'noop', sections: 0, at: new Date(1_790_000_300_000).toISOString() } });
    assert.deepEqual(parseCommandOutcomes(JSON.stringify(outcomes)), outcomes);
  });

  test('does not call a rebuild successful while the session is still compacting', async () => {
    const filePath = await temporaryDatabase(`${SCHEMA}${run('ses_one', 'recomp', 'success', 1, 40, 2, 1_790_000_100_000)}
      UPDATE session_meta SET compartment_in_progress = 1;`);
    const outcomes = await readCommandOutcomes({ sessionId: 'ses_one', databasePath: filePath, now: 1_790_000_160_000 });
    assert.equal(outcomes.recomp?.latest?.status, 'running');
    const database = new DatabaseSync(filePath);
    database.exec(section(1_790_000_150_000));
    database.close();
    const stale = await readCommandOutcomes({ sessionId: 'ses_one', databasePath: filePath, now: 1_790_009_000_000 });
    assert.equal(stale.recomp?.latest?.status, 'success');
  });

  test('keeps a published rebuild finished when an ordinary history run compacts the session again', async () => {
    const filePath = await temporaryDatabase(SCHEMA
      + run('ses_one', 'recomp', 'success', 1, 40, 2, 1_790_000_100_000)
      + section(1_790_000_110_000)
      + 'UPDATE session_meta SET compartment_in_progress = 1;');
    const outcomes = await readCommandOutcomes({ sessionId: 'ses_one', databasePath: filePath, now: 1_790_000_160_000 });
    assert.equal(outcomes.recomp?.latest?.status, 'success');
  });

  test('says neither finished nor failed when publication cannot be read, and still reports a failed pass', async () => {
    const withoutCreationTime = SCHEMA.replace('session_id TEXT, created_at INTEGER);', 'session_id TEXT);');
    assert.notEqual(withoutCreationTime, SCHEMA);
    for (const compacting of [0, 1]) {
      const filePath = await temporaryDatabase(`${withoutCreationTime}${run('ses_one', 'recomp', 'success', 1, 40, 2, 1_790_000_100_000)}
        UPDATE session_meta SET compartment_in_progress = ${compacting};`);
      const outcomes = await readCommandOutcomes({ sessionId: 'ses_one', databasePath: filePath, now: 1_790_000_160_000 });
      assert.equal(outcomes.recomp, null, `compacting ${compacting}`);
    }
    const failed = await temporaryDatabase(withoutCreationTime + run('ses_one', 'recomp', 'failed', 1, 40, 0, 1_790_000_100_000));
    assert.equal((await readCommandOutcomes({ sessionId: 'ses_one', databasePath: failed })).recomp?.latest?.status, 'failed');
  });

  test('takes the Dreamer run of the session project and keeps only task names and counts', async () => {
    const filePath = await temporaryDatabase(`${SCHEMA}
      INSERT INTO dream_runs (project_path, finished_at, tasks_json, tasks_succeeded, tasks_failed) VALUES
        ('git:one', 1790000000000, '[{"name":"verify","status":"failed","error":"SECRET-ERROR"},{"name":"curate","note":"SECRET-ERROR"}]', 1, 1),
        ('git:other', 1790000900000, '[{"name":"retrospective"}]', 1, 0);`
      + run('ses_one', 'recomp', 'failed', 1, 40, 0, 1_790_000_100_000));
    const outcomes = await readCommandOutcomes({ sessionId: 'ses_one', databasePath: filePath });
    assert.deepEqual(outcomes.dream, {
      latest: { at: new Date(1_790_000_000_000).toISOString(), tasks: ['verify', 'curate'], succeeded: 1, failed: 1 },
    });
    assert.equal(outcomes.recomp?.latest?.status, 'failed');
    assert.equal(JSON.stringify(outcomes).includes('SECRET'), false);
  });

  test('counts queued drops and embedded sections of the session', async () => {
    const filePath = await temporaryDatabase(`${SCHEMA}
      INSERT INTO pending_ops (session_id, operation) VALUES ('ses_one', 'drop'), ('ses_one', 'drop'), ('ses_one', 'other'), ('ses_two', 'drop');
      INSERT INTO compartments (id, session_id) VALUES (1, 'ses_one'), (2, 'ses_one'), (3, 'ses_one'), (4, 'ses_two');
      INSERT INTO compartment_chunk_embeddings (compartment_id, session_id) VALUES (1, 'ses_one'), (1, 'ses_one'), (2, 'ses_one'), (4, 'ses_two');`);
    const outcomes = await readCommandOutcomes({ sessionId: 'ses_one', databasePath: filePath });
    assert.equal(outcomes.queuedDrops, 2);
    assert.deepEqual(outcomes.embedding, { embedded: 2, sections: 3 });
  });

  test('says unavailable for a missing table, column, project, or database, never zero', async () => {
    const empty = await temporaryDatabase(`CREATE TABLE historian_runs (id INTEGER PRIMARY KEY, session_id TEXT);
      CREATE TABLE pending_ops (session_id TEXT);`);
    const unavailable = { recomp: null, history: null, dream: null, queuedDrops: null, embedding: null, requests: null };
    assert.deepEqual(await readCommandOutcomes({ sessionId: 'ses_one', databasePath: empty }), {
      schemaVersion: 1, sessionId: 'ses_one', database: 'ready', ...unavailable,
    });
    assert.deepEqual(await readCommandOutcomes({ sessionId: 'ses_one', databasePath: `${empty}.absent` }), {
      schemaVersion: 1, sessionId: 'ses_one', database: 'missing', ...unavailable,
    });
    const known = await temporaryDatabase(SCHEMA);
    const unknownProject = await readCommandOutcomes({ sessionId: 'ses_unknown', databasePath: known });
    assert.equal(unknownProject.dream, null);
    assert.deepEqual(unknownProject.recomp, { latest: null });
  });
});
