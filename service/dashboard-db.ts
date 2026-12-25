// Every dashboard database read goes through here, so no dashboard connection can write.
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
