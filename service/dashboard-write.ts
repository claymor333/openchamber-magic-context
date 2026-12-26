// The one way the dashboard changes a database. A write says what it needs, and this file does the
// checks and the transaction. A write never opens a database and never starts or ends a transaction.
//
// Each step runs after BEGIN IMMEDIATE, so nothing that was checked can change before the commit:
// schema version, columns, stored entries, managed project, version tokens, recovery copy, statements.
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type * as z from 'zod/mini';
import type { WriteCode } from '../dashboard-editing-shared.js';
import { fileState, loadSqlite, type DataPaths } from './diagnostics.js';
import { identityOf } from './dashboard-memories.js';
import { redactSecretText } from './redaction.js';
import type { EntryVersion } from './write-version.js';

/** The schema versions of Magic Context whose rules the writes follow. A newer one is read only. */
const TESTED_SCHEMAS: readonly number[] = [95];
/** Migration numbers of forks start here and do not count. */
const FORK_VERSIONS = 10_000;
/** An older SQLite can lose a part of a commit of a database in WAL mode. */
const OLDEST_SQLITE = [3, 51, 3];
const BUSY_WAIT_MS = 200;
const SQLITE_BUSY = 5;
const SQLITE_LOCKED = 6;

export class WriteRefused extends Error {
  constructor(readonly code: WriteCode) {
    super(code);
  }
}

export type StoredRow = Record<string, unknown>;

/** The statements of one write, inside its transaction. One statement for each call. */
export type WriteDatabase = {
  get: (sql: string, ...values: SQLInputValue[]) => StoredRow | undefined;
  all: (sql: string, ...values: SQLInputValue[]) => StoredRow[];
  run: (sql: string, ...values: SQLInputValue[]) => void;
};

/** Old rows that are kept before a delete or a change of stored text. */
export type Kept = { table: string; rows: StoredRow[] };

export type RecoveryStore = {
  /** Writes the copy of one action to disk. It throws when it cannot. */
  save: (action: string, kept: Kept[]) => { discard: () => void; done: () => void };
};

/** What a write reads from before the database is opened. */
export type PrepareContext = { paths: DataPaths; now: number };
/** What each part of a write gets after its input: one time for all of them, and what `prepare` found. */
export type WriteContext<Prepared = unknown> = { now: number; prepared: Prepared };

/** A text that the write saves over another. */
export type SavedText = {
  /** The text that is stored now. */
  stored: string | null;
  /** The new text. */
  next: string;
  /** The most characters that the reader of the entry sends. Infinity when it cuts none. */
  limit: number;
};

/** One write of the database. Every part but `prepare` is synchronous. */
export type DataWrite<Input = any, Prepared = any> = {
  /** A strict object. An unknown field or a wrong type is refused before the database is opened. */
  body: z.ZodMiniType<Input>;
  /** The columns that the statements use, by table. */
  tables: Record<string, readonly string[]>;
  /**
   * Reads what is not in the database, such as the folder of a project from `readProjectFolders`.
   * It runs before the database is opened, so it can wait, and nothing that it reads is locked.
   * It throws WriteRefused to refuse the write.
   */
  prepare?: (input: Input, context: PrepareContext) => Promise<Prepared>;
  /**
   * The stored entries that the write changes, each with the token that the page sent for it. A
   * missing row is refused as changed. A write that only adds an entry gives an empty list.
   */
  entries: (database: WriteDatabase, input: Input, context: WriteContext<Prepared>) => Array<{ row: StoredRow | undefined; version: EntryVersion; sent: string }>;
  /** The stored project paths that the write touches, and the sessions whose projects it touches. */
  touches: (database: WriteDatabase, input: Input, context: WriteContext<Prepared>) => { projects: string[]; sessions?: string[] };
  /**
   * The texts that the write saves over. The write is refused when the page did not get the stored
   * one whole, or when the new one holds a mark of hiding. Empty for a write that saves no text.
   */
  text: (database: WriteDatabase, input: Input, context: WriteContext<Prepared>) => SavedText[];
  /** The old rows to keep. Empty only when no stored text is changed or deleted. */
  recovery: (database: WriteDatabase, input: Input, context: WriteContext<Prepared>) => Kept[];
  apply: (database: WriteDatabase, input: Input, context: WriteContext<Prepared>) => void;
};

/**
 * The answers of the config writer, `writeConfig` of config-writer.ts.
 */
export type ConfigWriteCode = 'written' | 'unchanged' | 'invalid_request' | 'key_refused' | 'value_refused' | 'changed'
  | 'unreadable' | 'too_large' | 'unparsable' | 'duplicate_key' | 'shape_mismatch' | 'link_refused' | 'legacy_config'
  | 'backup_failed' | 'write_failed';

/** One write of a config file. The config writer checks the file, keeps its backup, and replaces it. */
export type ConfigWrite<Input = any> = {
  /** A strict object, as for a database write. */
  body: z.ZodMiniType<Input>;
  /**
   * Gives `backupDir` and its changes to `writeConfig` and returns that answer. To refuse before
   * that, it throws WriteRefused. No clear and no other write runs while it does.
   */
  run: (input: Input, context: PrepareContext & { backupDir: string }) => Promise<{ code: ConfigWriteCode }>;
};

/** What can be registered in `dashboardWrites`. */
export type Write = DataWrite | ConfigWrite;

/**
 * Refuses to save over a text that the page did not get whole: one with something hidden, or one
 * longer than its reader sends. The reader counts characters after it hid, so this counts the same.
 */
const checkText = ({ stored, next, limit }: SavedText): void => {
  const partial = stored !== null && (redactSecretText(stored) !== stored || [...stored].length > limit);
  if (partial || /<(?:REDACTED|[A-Z0-9_]+_REDACTED)/.test(next)) throw new WriteRefused('text-not-editable');
};

export const sqliteSupported = (version: string): boolean => {
  const parts = version.split('.').map(Number);
  for (const [at, least] of OLDEST_SQLITE.entries()) {
    if (parts[at] !== least) return (parts[at] ?? 0) > least;
  }
  return true;
};

/** A statement that would end the transaction of the write, or change what it protects. */
const FORBIDDEN = /^(?:\s|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/|;)*(?:BEGIN|COMMIT|END|ROLLBACK|SAVEPOINT|RELEASE|ATTACH|DETACH|PRAGMA|VACUUM)\b/i;

/**
 * A statement that fails ends the write, also when the write catches the error. A trigger or
 * `OR ROLLBACK` may have ended the transaction, and a later statement would be committed by itself.
 */
const statementsOf = (database: DatabaseSync): { statements: WriteDatabase; check: () => void } => {
  let failed: { error: unknown } | null = null;
  const check = (): void => {
    // A write that caught a duplicate and went on is broken, and is not answered as a duplicate.
    if (failed) throw isDuplicate(failed.error) ? new WriteRefused('write-failed') : failed.error;
  };
  const run = <T>(sql: string, use: (statement: ReturnType<DatabaseSync['prepare']>) => T): T => {
    check();
    try {
      if (FORBIDDEN.test(sql)) throw new Error('A write cannot control its transaction');
      return use(database.prepare(sql));
    } catch (error) {
      failed = { error };
      throw error;
    }
  };
  return {
    check,
    statements: {
      get: (sql, ...values) => run(sql, (statement) => statement.get(...values)),
      all: (sql, ...values) => run(sql, (statement) => statement.all(...values)),
      run: (sql, ...values) => { run(sql, (statement) => statement.run(...values)); },
    },
  };
};

const checkSchema = (database: DatabaseSync, tables: DataWrite['tables']): void => {
  const columnsOf = (table: string) => new Set(database.prepare('SELECT name FROM pragma_table_info(?)').all(table).map((row) => row.name));
  const needed = {
    ...tables,
    schema_migrations: ['version'],
    authority_managed: ['project_path'],
    authority_repair_pending: ['project_path'],
    session_projects: ['session_id', 'project_path'],
  };
  for (const [table, columns] of Object.entries(needed)) {
    const found = columnsOf(table);
    if (!columns.every((column) => found.has(column))) throw new WriteRefused('schema-unsupported');
  }
  const { version } = database.prepare('SELECT MAX(version) AS version FROM schema_migrations WHERE version < ?').get(FORK_VERSIONS)!;
  if (!TESTED_SCHEMAS.includes(Number(version))) throw new WriteRefused('schema-unsupported');
};

/** Magic Context's Rust module owns the memories and notes of some projects. */
const checkManaged = (database: DatabaseSync, { projects, sessions = [] }: ReturnType<DataWrite['touches']>): void => {
  const ofSession = database.prepare('SELECT project_path FROM session_projects WHERE session_id = ?');
  const managed = database.prepare('SELECT 1 FROM authority_managed WHERE project_path = ? UNION ALL SELECT 1 FROM authority_repair_pending WHERE project_path = ?');
  const stored = [...projects, ...sessions.flatMap((session) => ofSession.all(session).map((row) => String(row.project_path ?? '')))];
  // An old row can name its project by its folder.
  for (const project of stored.flatMap((path) => path ? [path, identityOf(path)] : [])) {
    if (managed.get(project, project)) throw new WriteRefused('managed-project');
  }
};

// SQLITE_CONSTRAINT_UNIQUE and SQLITE_CONSTRAINT_PRIMARYKEY
const isDuplicate = (error: unknown): boolean => [2067, 1555].includes((error as { errcode?: number }).errcode ?? 0);

const refusalOf = (error: unknown): WriteRefused => {
  if (error instanceof WriteRefused) return error;
  const { errcode, message } = error as { errcode?: number; message?: string };
  if (isDuplicate(error)) return new WriteRefused('duplicate');
  const primary = (errcode ?? 0) & 0xff;
  if (primary === SQLITE_BUSY || primary === SQLITE_LOCKED) return new WriteRefused('busy');
  if (message?.includes('managed by the Rust module')) return new WriteRefused('managed-project');
  return new WriteRefused('write-failed');
};

const synchronous = <T>(value: T): T => {
  if (typeof (value as { then?: unknown } | undefined)?.then === 'function') {
    (value as unknown as Promise<unknown>).catch(() => undefined);
    throw new Error('A write cannot wait');
  }
  return value;
};

const openForWrite = async (filePath: string): Promise<DatabaseSync> => {
  const sqlite = await loadSqlite();
  if (!sqlite) throw new WriteRefused('sqlite-unsupported');
  const state = await fileState(filePath);
  // SQLite would make a missing file.
  if (state !== 'ready') throw new WriteRefused(state === 'missing' ? 'database-missing' : 'unavailable');
  return new sqlite.DatabaseSync(filePath);
};

/** Runs one write in one transaction, or throws WriteRefused with nothing changed. */
export const runDataWrite = async <Input>(
  { name, write, input, paths, recovery }: { name: string; write: DataWrite<Input>; input: Input; paths: DataPaths; recovery: RecoveryStore | null },
): Promise<void> => {
  const now = Date.now();
  let context: WriteContext;
  let database: DatabaseSync;
  try {
    context = { now, prepared: await write.prepare?.(input, { paths, now }) };
    database = await openForWrite(paths.magicContextDatabase);
  } catch (error) {
    throw refusalOf(error);
  }
  // Nothing below waits, so no other request of the service runs inside the transaction.
  let copy = null as ReturnType<RecoveryStore['save']> | null;
  try {
    database.exec(`PRAGMA foreign_keys = ON; PRAGMA busy_timeout = ${BUSY_WAIT_MS}`);
    database.exec('BEGIN IMMEDIATE');
    checkSchema(database, write.tables);
    const { statements, check } = statementsOf(database);
    const entries = synchronous(write.entries(statements, input, context));
    checkManaged(database, synchronous(write.touches(statements, input, context)));
    if (!entries.every(({ row, version, sent }) => row !== undefined && version.matches(row, sent))) throw new WriteRefused('changed');
    synchronous(write.text(statements, input, context)).forEach(checkText);
    const kept = synchronous(write.recovery(statements, input, context)).filter((part) => part.rows.length);
    if (kept.length) {
      try {
        if (!recovery) throw new WriteRefused('copy-failed');
        copy = recovery.save(name, kept);
      } catch {
        throw new WriteRefused('copy-failed');
      }
    }
    synchronous(write.apply(statements, input, context));
    check();
    database.exec('COMMIT');
  } catch (error) {
    try {
      database.exec('ROLLBACK');
    } catch {
      // No transaction is open.
    }
    copy?.discard();
    throw refusalOf(error);
  } finally {
    try {
      database.close();
    } catch {
      // The write is committed or rolled back already. Its answer must say which.
    }
  }
  copy?.done();
};
