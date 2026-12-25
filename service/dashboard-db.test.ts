import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { copyFile, readdir, readlink, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { createStores, removeRoots } from './dashboard-fixtures.js';
import { readBothKept } from './dashboard-db.js';

afterEach(async () => { await removeRoots(); });

describe('kept read-only connections', () => {
  const paths = async () => {
    const stores = await createStores();
    return { magicContextDatabase: stores.context, openCodeDatabase: stores.openCode };
  };

  // The Cache view asks each second. A new connection would load the schema and the pages again.
  test('serve the next read, and cannot write', async () => {
    const both = await paths();
    const connections = async () => (await readBothKept(both, (magicContext, openCode) => [magicContext, openCode])).value!;
    const [first, second] = [await connections(), await connections()];
    assert.equal(second[0], first[0]);
    assert.equal(second[1], first[1]);
    assert.throws(() => first[0]!.exec('CREATE TABLE written (id)'));
    assert.throws(() => first[1]!.exec('CREATE TABLE written (id)'));
  });

  test('follow a replaced database file and report a removed one', async () => {
    const both = await paths();
    const tables = async () => readBothKept(both, (_, openCode) => openCode.prepare("SELECT name FROM sqlite_master WHERE name = 'replaced'").all().length);
    assert.equal((await tables()).value, 0);
    const other = new DatabaseSync(`${both.openCodeDatabase}.new`);
    other.exec('CREATE TABLE replaced (id)');
    other.close();
    await rename(`${both.openCodeDatabase}.new`, both.openCodeDatabase);
    assert.equal((await tables()).value, 1);
    await rm(both.openCodeDatabase);
    assert.deepEqual(await tables(), { state: 'missing', value: null });
  });
});

// Magic Context commands such as doctor refuse to run while a process holds context.db, and a
// restore removes the -wal and -shm files and copies over the database, which keeps its inode.
describe('how long a kept connection lives', () => {
  const stores = async () => {
    const made = await createStores();
    return { root: made.root, both: { magicContextDatabase: made.context, openCodeDatabase: made.openCode } };
  };
  const connection = async (both: { magicContextDatabase: string; openCodeDatabase: string }) =>
    (await readBothKept(both, (_, openCode) => openCode)).value!;
  const writeAheadLog = (file: string) => {
    const writer = new DatabaseSync(file);
    writer.exec('PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS kept (value TEXT)');
    return writer;
  };
  const values = async (both: { magicContextDatabase: string; openCodeDatabase: string }) =>
    (await readBothKept(both, (_, openCode) => openCode.prepare('SELECT value FROM kept ORDER BY rowid').all().map((row) => row.value))).value;
  const openBelow = async (folder: string) => (await Promise.all((await readdir('/proc/self/fd'))
    .map((descriptor) => readlink(`/proc/self/fd/${descriptor}`).catch(() => ''))))
    .filter((target) => target.startsWith(folder)).map((target) => path.basename(target)).sort();
  const noProc = !existsSync('/proc/self/fd') && 'needs /proc';

  test('ends 15 seconds after the last read, with no file left open', { skip: noProc }, async (t) => {
    const { root, both } = await stores();
    writeAheadLog(both.openCodeDatabase).close();
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const first = await connection(both);
    t.mock.timers.tick(10_000);
    assert.equal(await connection(both), first);
    t.mock.timers.tick(14_999);
    assert.ok((await openBelow(root)).includes('opencode.db'));
    assert.ok((await openBelow(root)).includes('context.db'));
    t.mock.timers.tick(1);
    assert.deepEqual(await openBelow(root), []);
    assert.notEqual(await connection(both), first);
    t.mock.timers.tick(15_000);
  });

  test('ends when the thread that reads stops', { skip: noProc }, async () => {
    const { root, both } = await stores();
    const code = `import { parentPort, workerData } from 'node:worker_threads';
      const { readBothKept } = await import(workerData.module);
      await readBothKept(workerData.both, () => 1);
      parentPort.once('message', () => { throw new Error('the thread fails'); });
      parentPort.postMessage('read');`;
    const thread = new Worker(new URL(`data:text/javascript,${encodeURIComponent(code)}`), { workerData: { module: new URL('./dashboard-db.ts', import.meta.url).href, both } });
    thread.on('error', () => undefined);
    await once(thread, 'message');
    assert.ok((await openBelow(root)).includes('context.db'));
    const ended = new Promise((resolve) => thread.once('exit', resolve));
    thread.postMessage('stop');
    await ended;
    assert.deepEqual(await openBelow(root), []);
  });

  test('ends at a restore that removes -wal and -shm and copies over the database', async () => {
    const { both } = await stores();
    const file = both.openCodeDatabase;
    const writer = writeAheadLog(file);
    writer.exec("INSERT INTO kept VALUES ('in the backup'); PRAGMA wal_checkpoint(TRUNCATE)");
    await copyFile(file, `${file}.backup`);
    writer.exec("INSERT INTO kept VALUES ('after the backup')");
    assert.deepEqual(await values(both), ['in the backup', 'after the backup']);
    writer.close();
    await rm(`${file}-wal`);
    await rm(`${file}-shm`);
    await copyFile(`${file}.backup`, file);
    assert.deepEqual(await values(both), ['in the backup']);
  });

  test('goes on through a checkpoint, a new -wal file and a writer that comes back', async () => {
    const { both } = await stores();
    const file = both.openCodeDatabase;
    const first = await connection(both);
    // Until here the database had no -wal file.
    let writer = writeAheadLog(file);
    writer.exec("INSERT INTO kept VALUES ('one')");
    assert.deepEqual(await values(both), ['one']);
    writer.exec("PRAGMA wal_checkpoint(TRUNCATE); INSERT INTO kept VALUES ('two')");
    assert.deepEqual(await values(both), ['one', 'two']);
    writer.close();
    writer = writeAheadLog(file);
    writer.exec("INSERT INTO kept VALUES ('three')");
    assert.deepEqual(await values(both), ['one', 'two', 'three']);
    writer.close();
    assert.equal(await connection(both), first);
  });
});
