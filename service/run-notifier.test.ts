import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseManifestJson } from '@openchamber/sdk/schemas';
import { createRunNotifier } from './run-notifier.js';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

const START = 1_790_000_000_000;

const HISTORY_SCHEMA = `
  CREATE TABLE session_meta (session_id TEXT, harness TEXT, compartment_in_progress INTEGER);
  CREATE TABLE historian_runs (
    id INTEGER PRIMARY KEY, session_id TEXT, harness TEXT, run_kind TEXT, status TEXT, failure_reason TEXT,
    chunk_start_ordinal INTEGER, chunk_end_ordinal INTEGER, compartments_produced INTEGER, created_at INTEGER
  );
  CREATE TABLE compartments (id INTEGER PRIMARY KEY, session_id TEXT, created_at INTEGER);
  INSERT INTO session_meta VALUES ('ses_one', 'opencode2', 0);
`;

const DREAM_SCHEMA = `
  CREATE TABLE dream_runs (
    id INTEGER PRIMARY KEY, project_path TEXT, finished_at INTEGER, tasks_json TEXT,
    tasks_succeeded INTEGER, tasks_failed INTEGER
  );
`;

const pass = (kind: string, status: string, at: number, from = 1, to = 40, sections = 2): string =>
  `INSERT INTO historian_runs (session_id, harness, run_kind, status, failure_reason, chunk_start_ordinal, chunk_end_ordinal, compartments_produced, created_at)
   VALUES ('ses_one', 'opencode2', '${kind}', '${status}', 'SECRET-REASON', ${from}, ${to}, ${sections}, ${at});`;

const dream = (at: number, failed = 0, task = 'verify'): string =>
  `INSERT INTO dream_runs (project_path, finished_at, tasks_json, tasks_succeeded, tasks_failed)
   VALUES ('git:SECRET-PROJECT', ${at}, '[{"name":"${task}","error":"SECRET-ERROR"}]', ${failed ? 0 : 1}, ${failed});`;

type Sent = { title: string; body?: string };

const setup = async (schema = HISTORY_SCHEMA + DREAM_SCHEMA) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'magic-context-notify-'));
  roots.push(root);
  const databasePath = path.join(root, 'context.db');
  const write = (sql: string): void => {
    const database = new DatabaseSync(databasePath);
    database.exec(sql);
    database.close();
  };
  write(schema);
  const sent: Sent[] = [];
  let answer: () => { delivered: boolean } = () => ({ delivered: true });
  const notifier = createRunNotifier({
    databasePath,
    startedAt: START,
    readLocale: async () => 'en',
    send: async (notification) => {
      const result = answer();
      if (result.delivered) sent.push(notification);
      return result;
    },
  });
  return { databasePath, write, sent, notifier, answerWith: (next: typeof answer) => { answer = next; } };
};

describe('Magic Context run notifications', () => {
  test('sends one notification when a rebuild ends, not while it runs', async () => {
    const { write, sent, notifier } = await setup();
    write(`UPDATE session_meta SET compartment_in_progress = 1;${pass('recomp', 'success', START + 1_000)}`);
    await notifier.tick(START + 2_000);
    write(pass('recomp', 'success', START + 3_000, 41, 90, 3));
    await notifier.tick(START + 4_000);
    assert.deepEqual(sent, []);

    write(`INSERT INTO compartments (session_id, created_at) VALUES ('ses_one', ${START + 5_000});
      UPDATE session_meta SET compartment_in_progress = 0;`);
    await notifier.tick(START + 6_000);
    await notifier.tick(START + 200_000);
    assert.deepEqual(sent, [{ title: 'History rebuild finished', body: 'sections: 5' }]);
  });

  test('reports a failed pass, and passes that were never published, as failed', async () => {
    const failed = await setup();
    failed.write(pass('recomp', 'failed', START + 1_000, 1, 40, 0));
    await failed.notifier.tick(START + 2_000);
    assert.deepEqual(failed.sent, [{ title: 'History rebuild failed', body: 'sections: 0' }]);

    const unpublished = await setup();
    unpublished.write(`INSERT INTO compartments (session_id, created_at) VALUES ('ses_one', ${START - 1_000});${pass('recomp', 'success', START + 1_000)}`);
    await unpublished.notifier.tick(START + 2_000);
    assert.equal(unpublished.sent[0]?.title, 'History rebuild failed');
  });

  test('stays silent for ordinary history runs and for runs that ended before the service started', async () => {
    const { write, sent, notifier } = await setup();
    write(pass('incremental', 'success', START + 1_000) + pass('recomp', 'success', START - 1_000) + dream(START - 1_000));
    await notifier.tick(START + 2_000);
    assert.deepEqual(sent, []);
  });

  test('sends one notification per Dreamer run and groups a burst', async () => {
    const { write, sent, notifier } = await setup();
    write(dream(START + 1_000));
    await notifier.tick(START + 2_000);
    assert.deepEqual(sent, [{ title: 'Dreamer run finished', body: 'verify' }]);

    write(dream(START + 3_000) + dream(START + 4_000, 1, 'curate'));
    await notifier.tick(START + 5_000);
    assert.equal(sent.length, 1, 'held back for a minute after the last one');
    await notifier.tick(START + 70_000);
    assert.deepEqual(sent[1], { title: 'Dreamer run failed', body: 'done: 1, failed: 1' });
    await notifier.tick(START + 200_000);
    assert.equal(sent.length, 2);
    assert.equal(JSON.stringify(sent).includes('SECRET'), false);
  });

  test('says nothing about a Dreamer run whose tasks were all skipped, alone or in a group', async () => {
    const skipped = (at: number): string =>
      `INSERT INTO dream_runs (project_path, finished_at, tasks_json, tasks_succeeded, tasks_failed)
       VALUES ('git:one', ${at}, '[{"name":"curate","status":"skipped"}]', 0, 0);`;
    const { write, sent, notifier } = await setup();
    write(skipped(START + 1_000));
    await notifier.tick(START + 2_000);
    assert.deepEqual(sent, []);

    write(skipped(START + 3_000) + dream(START + 4_000) + skipped(START + 5_000));
    await notifier.tick(START + 6_000);
    assert.deepEqual(sent, [{ title: 'Dreamer run finished', body: 'verify' }]);

    write(dream(START + 7_000) + skipped(START + 8_000) + dream(START + 9_000, 1));
    await notifier.tick(START + 70_000);
    assert.deepEqual(sent[1], { title: 'Dreamer run failed', body: 'done: 1, failed: 1' });
  });

  test('keeps working through a missing table and a locked database', async () => {
    const { databasePath, write, sent, notifier } = await setup(HISTORY_SCHEMA);
    await notifier.tick(START + 1_000);
    write(DREAM_SCHEMA + dream(START + 2_000));
    const lock = new DatabaseSync(databasePath);
    lock.exec('BEGIN EXCLUSIVE');
    await notifier.tick(START + 3_000);
    assert.deepEqual(sent, []);
    lock.exec('COMMIT');
    lock.close();
    await notifier.tick(START + 4_000);
    assert.equal(sent.length, 1);
  });

  test('reads the database read-only: the only connection leaves the database and its log as they were', async () => {
    const { databasePath, sent, notifier } = await setup();
    // A copy taken while a writer is open: the new run is in the log only, and nothing has the copy open.
    // Closing the last connection that can write would move the log into the database and remove it.
    const origin = `${databasePath}.origin`;
    await fs.copyFile(databasePath, origin);
    const writer = new DatabaseSync(origin);
    writer.exec(`PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; ${dream(START + 1_000)}`);
    for (const suffix of ['', '-wal']) await fs.copyFile(origin + suffix, databasePath + suffix);
    writer.close();
    const files = () => Promise.all(['', '-wal'].map((suffix) => fs.readFile(databasePath + suffix)));
    const before = await files();

    await notifier.tick(START + 2_000);
    assert.deepEqual(sent, [{ title: 'Dreamer run finished', body: 'verify' }]);
    assert.deepEqual(await files(), before);
  });

  test('retries a failed delivery three times and drops a muted one', async () => {
    const { write, sent, notifier, answerWith } = await setup();
    let calls = 0;
    answerWith(() => { calls += 1; throw new Error('offline'); });
    write(dream(START + 1_000));
    for (let tick = 1; tick <= 6; tick += 1) await notifier.tick(START + 2_000 + tick * 15_000);
    assert.equal(calls, 3);

    answerWith(() => { calls += 1; return { delivered: false }; });
    write(dream(START + 200_000));
    await notifier.tick(START + 201_000);
    await notifier.tick(START + 300_000);
    assert.equal(calls, 4);
    assert.deepEqual(sent, []);
  });

  test('asks only for notify and declares the OpenChamber floor that supports it', async () => {
    const source = await fs.readFile(new URL('../package.json', import.meta.url), 'utf8');
    const result = parseManifestJson(source);
    assert.equal(result.ok, true, JSON.stringify(result));
    const manifest = JSON.parse(source).openchamber;
    assert.deepEqual(manifest.contributes.capabilities, ['notify']);
    assert.equal(manifest.contributes.service.keepRunning, true);
    assert.equal(manifest.engines.openchamber, '>=2.11.1');
  });
});
