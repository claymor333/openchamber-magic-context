// Synthetic Magic Context and OpenCode databases for the dashboard tests.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

const roots: string[] = [];

export const temporaryRoot = async (): Promise<string> => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'magic-context-dashboard-test-'));
  roots.push(root);
  return root;
};

export const removeRoots = () => Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));

export const directoryIdentity = (directory: string): string => `dir:${createHash('md5').update(directory).digest('hex').slice(0, 12)}`;

export const insert = (database: DatabaseSync, table: string, row: Record<string, SQLInputValue>): void => {
  const keys = Object.keys(row);
  database.prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...Object.values(row));
};

const CONTEXT_SCHEMA = `
  CREATE TABLE session_projects (session_id TEXT, harness TEXT, project_path TEXT);
  CREATE TABLE session_meta (session_id TEXT PRIMARY KEY, harness TEXT, is_subagent INTEGER, last_usage_context_limit INTEGER);
  CREATE TABLE memories (id INTEGER PRIMARY KEY, project_path TEXT, status TEXT);
  CREATE TABLE workspaces (id INTEGER PRIMARY KEY, name TEXT);
  CREATE TABLE workspace_members (workspace_id INTEGER, project_path TEXT);
  CREATE TABLE transform_decisions (session_id TEXT, harness TEXT, message_id TEXT, ts_ms INTEGER, decision TEXT,
    materialized INTEGER, materialize_reason TEXT, system_hash_prev TEXT, system_hash_new TEXT,
    m0_tool_set_hash_prev TEXT, m0_tool_set_hash_new TEXT, m0_model_key_prev TEXT, m0_model_key_new TEXT,
    emergency INTEGER, dropped_tokens INTEGER);
`;

const OPENCODE_SCHEMA = `
  CREATE TABLE project (id TEXT PRIMARY KEY, name TEXT, worktree TEXT);
  CREATE TABLE session_v2 (id TEXT PRIMARY KEY, project_id TEXT, parent_id TEXT, title TEXT, directory TEXT,
    time_updated INTEGER, time_archived INTEGER);
  CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER,
    time_updated INTEGER, data TEXT);
`;

export const createStores = async (): Promise<{ root: string; context: string; openCode: string; open: () => { context: DatabaseSync; openCode: DatabaseSync; close: () => void } }> => {
  const root = await temporaryRoot();
  const context = path.join(root, 'context.db');
  const openCode = path.join(root, 'opencode.db');
  const open = () => {
    const stores = { context: new DatabaseSync(context), openCode: new DatabaseSync(openCode) };
    return { ...stores, close: () => { stores.context.close(); stores.openCode.close(); } };
  };
  const stores = open();
  stores.context.exec(CONTEXT_SCHEMA);
  stores.openCode.exec(OPENCODE_SCHEMA);
  stores.close();
  return { root, context, openCode, open };
};

/** Records every statement that reads rows, and counts how often the event loop turned until then. */
export const watchStatements = () => {
  const calls: { sql: string; values: unknown[]; turn: number }[] = [];
  let turns = 0;
  let watching = true;
  const tick = () => {
    turns += 1;
    if (watching) setImmediate(tick);
  };
  setImmediate(tick);
  const prepare = DatabaseSync.prototype.prepare;
  DatabaseSync.prototype.prepare = function (this: DatabaseSync, sql: string) {
    const statement = prepare.call(this, sql);
    for (const method of ['all', 'get'] as const) {
      const run = (statement[method] as (...values: unknown[]) => unknown).bind(statement);
      Object.defineProperty(statement, method, {
        value: (...values: unknown[]) => {
          calls.push({ sql, values, turn: turns });
          return run(...values);
        },
      });
    }
    return statement;
  };
  return {
    calls,
    turns: () => turns,
    stop: () => {
      watching = false;
      DatabaseSync.prototype.prepare = prepare;
    },
  };
};

/** A character that takes 1 unit of a string and 3 bytes of an answer. */
export const WIDE = '漢';

/** The host drops an answer over 8,000,000 bytes, so one that is too long must be cut and say so. */
export const assertCutToHostLimit = (answer: { truncated: boolean }): void => {
  assert.ok(Buffer.byteLength(JSON.stringify(answer)) <= 8_000_000, `${Buffer.byteLength(JSON.stringify(answer))} bytes`);
  assert.equal(answer.truncated, true);
};
