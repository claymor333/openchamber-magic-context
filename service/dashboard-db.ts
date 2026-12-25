// Every dashboard database read goes through here, so no dashboard connection can write.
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

/** `read` returns null when the database has no shape that it understands. */
export const readFrom = async <T>(filePath: string, read: (database: DatabaseSync) => T | null): Promise<{ state: ReadState; value: T | null }> => {
  const opened = await openReadOnly(filePath);
  if (opened.state !== 'ready') return { state: opened.state, value: null };
  try {
    const value = read(opened.database);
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
  read: (magicContext: DatabaseSync, openCode: DatabaseSync) => T | null,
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
// the two cache reads keep theirs. A reader without an open statement does not hold the writer up.
const connections = new Map<string, { file: string; database: DatabaseSync }>();

const drop = (filePath: string): void => {
  connections.get(filePath)?.database.close();
  connections.delete(filePath);
};

/** Which file is at the path now, or why there is none to read. */
const fileAt = async (filePath: string): Promise<{ file: string } | { state: 'missing' | 'error' }> => {
  try {
    const found = await stat(filePath);
    return { file: `${found.dev}:${found.ino}` };
  } catch (error) {
    return { state: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'error' };
  }
};

/** As `readBoth`, on connections that stay open for the next read. */
export const readBothKept = async <T>(
  paths: { magicContextDatabase: string; openCodeDatabase: string },
  read: (magicContext: DatabaseSync, openCode: DatabaseSync) => T | null,
): Promise<{ state: ReadState; value: T | null }> => {
  const sqlite = await loadSqlite();
  if (!sqlite) return { state: 'unsupported', value: null };
  const wanted = [paths.openCodeDatabase, paths.magicContextDatabase];
  const files = await Promise.all(wanted.map(fileAt));
  // Nothing below waits, so no other request can close a connection while this one reads.
  const databases: DatabaseSync[] = [];
  try {
    for (const [index, filePath] of wanted.entries()) {
      const found = files[index]!;
      if ('state' in found) {
        drop(filePath);
        return { state: found.state, value: null };
      }
      if (connections.get(filePath)?.file !== found.file) {
        drop(filePath);
        const database = new sqlite.DatabaseSync(filePath, { readOnly: true });
        connections.set(filePath, { file: found.file, database });
        database.exec('PRAGMA query_only = ON');
      }
      databases.push(connections.get(filePath)!.database);
    }
    const value = read(databases[1]!, databases[0]!);
    return value === null ? { state: 'unsupported', value: null } : { state: 'ready', value };
  } catch {
    wanted.forEach(drop);
    return { state: 'error', value: null };
  }
};

export const hasColumns = (columns: Set<string>, ...wanted: string[]): boolean => wanted.every((column) => columns.has(column));
