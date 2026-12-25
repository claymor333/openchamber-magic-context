import type { DatabaseSync as DatabaseSyncType, SQLOutputValue } from 'node:sqlite';
import type { CommandOutcomes } from '../shared.js';
import {
  OPENCODE_HARNESSES, fileState, finiteNumber, loadSqlite, projectIdentity, stringValue, tableColumns, timestamp,
} from './diagnostics.js';

// A rebuild writes one row for each pass. Passes further apart than this are separate runs.
const PASS_GAP_MS = 30 * 60_000;
const MAX_RUN_ROWS = 100;
const MAX_TASKS = 12;
const MAX_TASKS_JSON = 65_536;
const REBUILD_KINDS = ['recomp', 'partial-recomp', 'upgrade'];
const HARNESS_LIST = OPENCODE_HARNESSES.map(() => '?').join(', ');

type Row = Record<string, SQLOutputValue>;
type Outcomes = Pick<CommandOutcomes, 'recomp' | 'history' | 'dream' | 'queuedDrops' | 'embedding'>;

const unavailable = (): Outcomes => ({ recomp: null, history: null, dream: null, queuedDrops: null, embedding: null });

export const hasColumns = (database: DatabaseSyncType, table: string, needed: readonly string[]): boolean => {
  const columns = tableColumns(database, table);
  return needed.every((column) => columns.has(column));
};

const historianStatus = (value: SQLOutputValue | undefined): 'success' | 'noop' | 'failed' | null =>
  value === 'success' || value === 'noop' || value === 'failed' ? value : null;

const historianRows = (database: DatabaseSyncType, sessionId: string, kinds: readonly string[]): Row[] | null => {
  const needed = ['session_id', 'run_kind', 'status', 'chunk_start_ordinal', 'chunk_end_ordinal', 'compartments_produced', 'created_at'];
  if (!hasColumns(database, 'historian_runs', needed)) return null;
  const harness = tableColumns(database, 'historian_runs').has('harness') ? ` AND harness IN (${HARNESS_LIST})` : '';
  return database.prepare(
    `SELECT status, chunk_start_ordinal, chunk_end_ordinal, compartments_produced, created_at FROM historian_runs
     WHERE session_id = ?${harness} AND run_kind IN (${kinds.map(() => '?').join(', ')})
     ORDER BY created_at DESC LIMIT ${MAX_RUN_ROWS}`,
  ).all(sessionId, ...(harness ? OPENCODE_HARNESSES : []), ...kinds);
};

const isCompacting = (database: DatabaseSyncType, sessionId: string): boolean => {
  if (!hasColumns(database, 'session_meta', ['session_id', 'compartment_in_progress'])) return false;
  const row = database.prepare('SELECT compartment_in_progress FROM session_meta WHERE session_id = ? LIMIT 1').get(sessionId);
  return finiteNumber(row?.compartment_in_progress) === 1;
};

// A published rebuild replaces every section of the session, so all of them are newer than its last pass.
// Passes that succeeded but were never published leave the old sections in place. Null: the schema cannot say.
const isPublished = (database: DatabaseSyncType, sessionId: string, lastPassAt: number): boolean | null => {
  if (!hasColumns(database, 'compartments', ['session_id', 'created_at'])) return null;
  const row = database.prepare('SELECT MIN(created_at) AS created_at FROM compartments WHERE session_id = ?').get(sessionId);
  const oldest = finiteNumber(row?.created_at);
  return oldest !== null && oldest >= lastPassAt;
};

export const rebuildOutcome = (database: DatabaseSyncType, sessionId: string, now: number): Outcomes['recomp'] => {
  const rows = historianRows(database, sessionId, REBUILD_KINDS);
  if (!rows) return null;
  const [newest] = rows;
  if (!newest) return { latest: null };
  const status = historianStatus(newest.status);
  const at = timestamp(newest.created_at);
  if (!status || !at) return null;
  // Walk back over the earlier passes: each one starts lower and ends where the next one begins.
  let first = newest;
  let sections = finiteNumber(newest.compartments_produced) ?? 0;
  for (const earlier of rows.slice(1)) {
    const start = finiteNumber(earlier.chunk_start_ordinal);
    const end = finiteNumber(earlier.chunk_end_ordinal);
    const nextStart = finiteNumber(first.chunk_start_ordinal);
    const gap = (finiteNumber(first.created_at) ?? 0) - (finiteNumber(earlier.created_at) ?? 0);
    if (start === null || end === null || nextStart === null || start >= nextStart || nextStart > end + 1 || gap > PASS_GAP_MS) break;
    first = earlier;
    sections += finiteNumber(earlier.compartments_produced) ?? 0;
  }
  // An ordinary history run also marks the session as compacting, so only an unpublished rebuild can be running.
  const published = status === 'success' ? isPublished(database, sessionId, finiteNumber(newest.created_at) ?? 0) : true;
  // Without the publication state there is no honest answer: not finished, not failed, not running.
  if (published === null) return null;
  const running = !published && now - (finiteNumber(newest.created_at) ?? 0) <= PASS_GAP_MS && isCompacting(database, sessionId);
  return {
    latest: {
      status: running ? 'running' : published ? status : 'failed',
      sections,
      fromMessage: finiteNumber(first.chunk_start_ordinal),
      toMessage: finiteNumber(newest.chunk_end_ordinal),
      at,
    },
  };
};

const historyOutcome = (database: DatabaseSyncType, sessionId: string): Outcomes['history'] => {
  const rows = historianRows(database, sessionId, ['incremental']);
  if (!rows) return null;
  const [newest] = rows;
  if (!newest) return { latest: null };
  const status = historianStatus(newest.status);
  const at = timestamp(newest.created_at);
  return status && at ? { latest: { status, sections: finiteNumber(newest.compartments_produced) ?? 0, at } } : null;
};

// Only task names leave this function; task results and error texts stay in the database.
export const taskNames = (value: SQLOutputValue | undefined): string[] => {
  let decoded: unknown;
  try {
    decoded = JSON.parse(stringValue(value) ?? '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(decoded)) return [];
  return decoded.slice(0, MAX_TASKS).flatMap((task: unknown) => {
    const name = typeof task === 'object' && task !== null && 'name' in task ? task.name : null;
    return typeof name === 'string' && /^[a-z][a-z-]{0,39}$/.test(name) ? [name] : [];
  });
};

const dreamOutcome = (database: DatabaseSyncType, sessionId: string): Outcomes['dream'] => {
  const needed = ['project_path', 'finished_at', 'tasks_json', 'tasks_succeeded', 'tasks_failed'];
  if (!hasColumns(database, 'dream_runs', needed)) return null;
  const project = projectIdentity(database, sessionId);
  if (!project) return null;
  const row = database.prepare(
    `SELECT finished_at, tasks_succeeded, tasks_failed,
       CASE WHEN length(tasks_json) <= ${MAX_TASKS_JSON} THEN tasks_json END AS tasks_json
     FROM dream_runs WHERE project_path = ? ORDER BY finished_at DESC LIMIT 1`,
  ).get(project);
  if (!row) return { latest: null };
  const at = timestamp(row.finished_at);
  return at
    ? { latest: { at, tasks: taskNames(row.tasks_json), succeeded: finiteNumber(row.tasks_succeeded) ?? 0, failed: finiteNumber(row.tasks_failed) ?? 0 } }
    : null;
};

const queuedDrops = (database: DatabaseSyncType, sessionId: string): number | null => {
  if (!hasColumns(database, 'pending_ops', ['session_id', 'operation'])) return null;
  return finiteNumber(database.prepare("SELECT COUNT(*) AS count FROM pending_ops WHERE session_id = ? AND operation = 'drop'").get(sessionId)?.count);
};

const embeddingCoverage = (database: DatabaseSyncType, sessionId: string): Outcomes['embedding'] => {
  if (!hasColumns(database, 'compartments', ['id', 'session_id'])
    || !hasColumns(database, 'compartment_chunk_embeddings', ['compartment_id', 'session_id'])) return null;
  const row = database.prepare(
    `SELECT COUNT(*) AS sections,
       (SELECT COUNT(DISTINCT compartment_id) FROM compartment_chunk_embeddings WHERE session_id = ?) AS embedded
     FROM compartments WHERE session_id = ?`,
  ).get(sessionId, sessionId);
  const sections = finiteNumber(row?.sections);
  const embedded = finiteNumber(row?.embedded);
  return sections === null || embedded === null ? null : { embedded: Math.min(embedded, sections), sections };
};

export const readCommandOutcomes = async ({
  sessionId,
  databasePath,
  configurationValid = true,
  requests = null,
  now = Date.now(),
}: {
  sessionId: string;
  databasePath: string;
  configurationValid?: boolean;
  requests?: CommandOutcomes['requests'];
  now?: number;
}): Promise<CommandOutcomes> => {
  const result = (database: CommandOutcomes['database'], outcomes = unavailable()): CommandOutcomes =>
    ({ schemaVersion: 1, sessionId, database, ...outcomes, requests });
  if (!configurationValid) return result('error');
  const sqlite = await loadSqlite();
  if (!sqlite) return result('unsupported');
  const state = await fileState(databasePath);
  if (state !== 'ready') return result(state === 'missing' ? 'missing' : 'error');
  let database: DatabaseSyncType | null = null;
  try {
    database = new sqlite.DatabaseSync(databasePath, { readOnly: true });
    database.exec('PRAGMA query_only = ON');
    return result('ready', {
      recomp: rebuildOutcome(database, sessionId, now),
      history: historyOutcome(database, sessionId),
      dream: dreamOutcome(database, sessionId),
      queuedDrops: queuedDrops(database, sessionId),
      embedding: embeddingCoverage(database, sessionId),
    });
  } catch {
    return result('error');
  } finally {
    database?.close();
  }
};
