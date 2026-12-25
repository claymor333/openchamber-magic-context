// Every dashboard database read goes through here, so no dashboard connection can write.
import { statSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { DatabaseSync } from 'node:sqlite';
import type { ReadState } from '../dashboard-shared.js';
import { fileState, loadSqlite } from './diagnostics.js';

type Opened = { state: 'ready'; database: DatabaseSync } | { state: 'missing' | 'unsupported' | 'error'; database?: undefined };

export const openReadOnly = async (filePath: string): Promise<Opened> => {
  const sqlite = await loadSqlite();
  if (!sqlite) return { state: 'unsupported' };
  const state = await fileState(filePath);
  if (state !== 'ready') return { state: state === 'missing' ? 'missing' : 'error' };
  let database: DatabaseSync | null = null;
  try {
    database = new sqlite.DatabaseSync(filePath, { readOnly: true });
    database.exec('PRAGMA query_only = ON');
    return { state: 'ready', database };
  } catch {
    database?.close();
    return { state: 'error' };
  }
};

/** Lets other requests run between two parts of a long read. */
export const eventLoopTurn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** `read` returns null when the database has no shape that it understands. */
export const readFrom = async <T>(filePath: string, read: (database: DatabaseSync) => T | null | Promise<T | null>): Promise<{ state: ReadState; value: T | null }> => {
  const opened = await openReadOnly(filePath);
  if (opened.state !== 'ready') return { state: opened.state, value: null };
  try {
    const value = await read(opened.database);
    return value === null ? { state: 'unsupported', value: null } : { state: 'ready', value };
  } catch {
    return { state: 'error', value: null };
  } finally {
    opened.database.close();
  }
};

/** Both stores, or the state of the first one that cannot be read. */
export const readBoth = async <T>(
  paths: { magicContextDatabase: string; openCodeDatabase: string },
  read: (magicContext: DatabaseSync, openCode: DatabaseSync) => T | null | Promise<T | null>,
): Promise<{ state: ReadState; value: T | null }> => {
  const openCode = await openReadOnly(paths.openCodeDatabase);
  if (openCode.state !== 'ready') return { state: openCode.state, value: null };
  try {
    return await readFrom(paths.magicContextDatabase, (magicContext) => read(magicContext, openCode.database));
  } finally {
    openCode.database.close();
  }
};

// The Cache view asks each second. A new connection would load the schema and the pages again, so
// the two cache reads keep theirs while the view reads. A reader without an open statement does not
// hold the writer up, but Magic Context commands such as doctor refuse to run while a process holds
// context.db, so the connections close soon after the last read.
const IDLE_CLOSE_MS = 15_000;
/** The database and its write-ahead log files. */
const PARTS = ['', '-wal', '-shm'];
type Kept = { database: DatabaseSync; files: Array<string | null> };
const connections = new Map<string, Kept>();
let idle: NodeJS.Timeout | undefined;

const drop = (filePath: string): void => {
  connections.get(filePath)?.database.close();
  connections.delete(filePath);
};

const closeWhenIdle = (): void => {
  clearTimeout(idle);
  idle = setTimeout(() => [...connections.keys()].forEach(drop), IDLE_CLOSE_MS);
  idle.unref?.();
};

const identity = (found: { dev: number; ino: number }): string => `${found.dev}:${found.ino}`;

/** Which file each part is at the path now, or why there is no database to read. */
const filesAt = async (filePath: string): Promise<{ files: Array<string | null> } | { state: 'missing' | 'error' }> => {
  try {
    const files = await Promise.all(PARTS.map((part) => stat(filePath + part).then(identity, (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    })));
    return files[0] ? { files } : { state: 'missing' };
  } catch {
    return { state: 'error' };
  }
};

/**
 * A restore removes -wal and -shm and copies over the database, which keeps its inode, so each part
 * counts. A checkpoint keeps the files. A part that appears is noted and is no reason to reopen.
 */
const replaced = (kept: Kept, files: Array<string | null>): boolean =>
  kept.files.some((known, part) => known !== null && known !== files[part]);

/** As `readBoth`, on connections that stay open for the next read. */
export const readBothKept = async <T>(
  paths: { magicContextDatabase: string; openCodeDatabase: string },
  read: (magicContext: DatabaseSync, openCode: DatabaseSync) => T | null,
): Promise<{ state: ReadState; value: T | null }> => {
  const sqlite = await loadSqlite();
  if (!sqlite) return { state: 'unsupported', value: null };
  const wanted = [paths.openCodeDatabase, paths.magicContextDatabase];
  const found = await Promise.all(wanted.map(filesAt));
  // Nothing below waits, so no other request and no timer can close a connection while this one reads.
  const databases: DatabaseSync[] = [];
  try {
    for (const [index, filePath] of wanted.entries()) {
      const now = found[index]!;
      if ('state' in now) {
        drop(filePath);
        return { state: now.state, value: null };
      }
      let kept = connections.get(filePath);
      if (!kept || replaced(kept, now.files)) {
        drop(filePath);
        kept = { database: new sqlite.DatabaseSync(filePath, { readOnly: true }), files: now.files };
        connections.set(filePath, kept);
        kept.database.exec('PRAGMA query_only = ON');
      }
      databases.push(kept.database);
    }
    const value = read(databases[1]!, databases[0]!);
    // The first read of a connection can create the log files.
    for (const filePath of wanted) {
      const kept = connections.get(filePath)!;
      kept.files = kept.files.map((known, part) => {
        const created = known === null ? statSync(filePath + PARTS[part], { throwIfNoEntry: false }) : undefined;
        return created ? identity(created) : known;
      });
    }
    return value === null ? { state: 'unsupported', value: null } : { state: 'ready', value };
  } catch {
    wanted.forEach(drop);
    return { state: 'error', value: null };
  } finally {
    closeWhenIdle();
  }
};

export const hasColumns = (columns: Set<string>, ...wanted: string[]): boolean => wanted.every((column) => columns.has(column));
