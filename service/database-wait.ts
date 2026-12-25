// How every read of a database opens it: read-only, and after a short wait when it is busy.
//
// A database whose last writer left its write-ahead log has no index of that log until a connection
// builds one. A second connection that reads at that moment, such as one of the other thread of the
// service, is refused at once with SQLITE_BUSY_RECOVERY unless it waits. The wait is synchronous, so
// one read of the service waits BUSY_WAIT_MS at most, however many databases it opens.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { DatabaseSync } from 'node:sqlite';

export const BUSY_WAIT_MS = 200;
const SQLITE_BUSY = 5;

const reads = new AsyncLocalStorage<{ left: number }>();

/** The databases that `read` opens share one wait. */
export const asOneRead = <T>(read: () => T): T => reads.run({ left: BUSY_WAIT_MS }, read);

export const openDatabase = (sqlite: { DatabaseSync: typeof DatabaseSync }, filePath: string): DatabaseSync => {
  const database = new sqlite.DatabaseSync(filePath, { readOnly: true });
  try {
    database.exec('PRAGMA query_only = ON');
    // The first statement meets a busy database. After it, this connection has the index of the log.
    const firstRead = () => { database.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get(); };
    try {
      firstRead();
    } catch (error) {
      const wait = reads.getStore() ?? { left: BUSY_WAIT_MS };
      if ((((error as { errcode?: number }).errcode ?? 0) & 0xff) !== SQLITE_BUSY || wait.left <= 0) throw error;
      database.exec(`PRAGMA busy_timeout = ${wait.left}`);
      const started = performance.now();
      try {
        firstRead();
      } finally {
        wait.left = Math.max(0, wait.left - Math.ceil(performance.now() - started));
        // A later statement must not start a wait of its own.
        database.exec('PRAGMA busy_timeout = 0');
      }
    }
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
};
