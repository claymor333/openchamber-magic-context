// A connection that only reads can find a database busy: after the last writer left its log, the
// first connection builds the index of the log again, and a second one must wait for it. The wait
// blocks its thread, so it has a limit for each read.
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, test } from 'node:test';
import { Worker, type MessagePort } from 'node:worker_threads';
import { serveCacheReads } from './cache-thread.js';
import { readCommandOutcomes } from './command-outcomes.js';
import { resolveServiceConfig } from './config.js';
import { readBothKept, readFrom } from './dashboard-db.js';
import { temporaryRoot } from './dashboard-fixtures.js';
import { dashboardRoute, type CacheReads } from './dashboard-routes.js';
import { readDatabaseProviders } from './diagnostics.js';

const store = async (): Promise<string> => {
  const file = path.join(await temporaryRoot(), 'context.db');
  const database = new DatabaseSync(file);
  database.exec('PRAGMA journal_mode = WAL; CREATE TABLE t(a)');
  database.close();
  return file;
};

const LOCK = 'PRAGMA locking_mode = EXCLUSIVE; BEGIN IMMEDIATE; INSERT INTO t VALUES (1); COMMIT';

/** Another thread holds the database for `ms` from the moment when this returns. */
const lockedFor = (file: string, ms: number): Promise<void> => new Promise((locked) => {
  new Worker(`const { DatabaseSync } = require('node:sqlite');
    const { parentPort, workerData } = require('node:worker_threads');
    const database = new DatabaseSync(workerData.file);
    database.exec(workerData.lock);
    parentPort.postMessage('locked');
    setTimeout(() => database.close(), workerData.ms);`, { eval: true, workerData: { file, ms, lock: LOCK } })
    .once('message', () => locked());
});

/** Holds the database until `close`. */
const lock = (file: string): DatabaseSync => {
  const database = new DatabaseSync(file);
  database.exec(LOCK);
  return database;
};

const count = (file: string) => readFrom(file, (database) => database.prepare('SELECT COUNT(*) AS n FROM t').get());

const timed = async <T>(read: () => Promise<T>): Promise<{ value: T; elapsed: number }> => {
  const started = performance.now();
  const value = await read();
  return { value, elapsed: performance.now() - started };
};

/** Each read of the service: how it says whether it could read `file`. */
const READS: Record<string, (file: string, other: string) => Promise<string>> = {
  'a dashboard read': async (file) => (await count(file)).state,
  'a read of the Cache view': async (file, other) => (await readBothKept({ magicContextDatabase: file, openCodeDatabase: other },
    (database) => database.prepare('SELECT COUNT(*) AS n FROM t').get())).state,
  'the Sidebar, Magic Context': async (file, other) => (await readDatabaseProviders({
    sessionId: 'ses_a', paths: { ...resolveServiceConfig({}).paths, magicContextDatabase: file, openCodeDatabase: other },
  })).magicContextStatus.state,
  'the Sidebar, OpenCode': async (file, other) => (await readDatabaseProviders({
    sessionId: 'ses_a', paths: { ...resolveServiceConfig({}).paths, magicContextDatabase: other, openCodeDatabase: file },
  })).openCodeStatus.state,
  'the command results': async (file) => (await readCommandOutcomes({ sessionId: 'ses_a', databasePath: file })).database,
};

describe('a database that is busy', () => {
  for (const [name, read] of Object.entries(READS)) {
    test(`${name} waits for a lock that goes away`, async () => {
      const [file, other] = [await store(), await store()];
      const free = await read(file, other);
      assert.notEqual(free, 'error');
      const [held, heldOther] = [await store(), await store()];
      await lockedFor(held, 60);
      assert.equal(await read(held, heldOther), free);
    });

    test(`${name} fails soon when the database stays locked`, async () => {
      const [file, other] = [await store(), await store()];
      const holder = lock(file);
      try {
        const { value, elapsed } = await timed(() => read(file, other));
        assert.equal(value, 'error');
        assert.ok(elapsed < 450, `${elapsed} ms`);
      } finally {
        holder.close();
      }
    });
  }

  // The limit is for a read, not for each database that it opens.
  test('a route that opens a locked database twice waits once', async () => {
    const [file, other] = [await store(), await store()];
    const holder = lock(file);
    try {
      const config = { state: 'valid', paths: { ...resolveServiceConfig({}).paths, magicContextDatabase: file, openCodeDatabase: other } };
      const route = dashboardRoute(new URL('http://local/dashboard/dreamer/runs'), config as never);
      assert.equal(typeof route, 'function');
      const { elapsed } = await timed(route as () => Promise<object>);
      assert.ok(elapsed < 380, `${elapsed} ms`);
    } finally {
      holder.close();
    }
  });

  test('a read on the second thread waits once, however many databases it opens', async () => {
    const file = await store();
    const holder = lock(file);
    try {
      let answer: (value: unknown) => void = () => undefined;
      const answered = new Promise((resolve) => { answer = resolve; });
      let ask: (message: object) => void = () => undefined;
      const port = { on: (_: string, listener: (message: object) => void) => { ask = listener; }, postMessage: (message: unknown) => answer(message) };
      serveCacheReads(port as unknown as MessagePort, { route: async () => {
        for (let turn = 0; turn < 5; turn += 1) await count(file);
        return {};
      } } as unknown as CacheReads);
      const { elapsed } = await timed(async () => { ask({ id: 1, kind: 'route', args: [] }); await answered; });
      assert.ok(elapsed < 600, `${elapsed} ms`);
    } finally {
      holder.close();
    }
  });
});
