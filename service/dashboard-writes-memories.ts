// The writes of memories. Their rules are those of dashboard v0.21.7 (src-tauri/src/db.rs). The gate
// in dashboard-write.ts adds the checks, the transaction, and the recovery copy.
import * as z from 'zod/mini';
import { identityOf, memoryVersion } from './dashboard-memories.js';
import type { DataWrite, StoredRow, WriteDatabase } from './dashboard-write.js';

/** The most memories that one action changes. */
const MOST = 200;

const entry = z.strictObject({ id: z.int(), version: z.string() });
const entries = z.array(entry).check(z.minLength(1), z.maxLength(MOST),
  z.refine((found) => new Set(found.map(({ id }) => id)).size === found.length));

const COLUMNS = ['id', 'project_path', 'category', 'content', 'status', 'expires_at', 'updated_at'];
const TABLES = {
  memories: COLUMNS,
  memory_mutation_log: ['project_path', 'mutation_type', 'target_memory_id', 'superseded_by_id', 'category', 'new_content', 'queued_at'],
  project_state: ['project_path', 'project_memory_epoch', 'project_user_profile_version', 'updated_at'],
  workspace_members: ['workspace_id', 'project_path'],
};

const rowOf = (database: WriteDatabase, id: number): StoredRow | undefined => database.get('SELECT * FROM memories WHERE id = ?', id);
const rowsOf = (database: WriteDatabase, named: Array<{ id: number }>): StoredRow[] =>
  named.map(({ id }) => rowOf(database, id)).filter((row) => row !== undefined);
const sent = (database: WriteDatabase, named: Array<{ id: number; version: string }>) =>
  named.map(({ id, version }) => ({ row: rowOf(database, id), version: memoryVersion, sent: version }));

/** The memory row keeps its stored path. The log and the epochs use the identity of it. */
const storedOf = (row: StoredRow): string => String(row.project_path);

/** The projects whose memory block holds the memories of these: each one, and the others of its workspace. */
const sharing = (database: WriteDatabase, rows: StoredRow[]): string[] => {
  const found = new Set<string>();
  for (const identity of new Set(rows.map((row) => identityOf(storedOf(row))))) {
    const workspace = database.get('SELECT workspace_id FROM workspace_members WHERE project_path = ?', identity)?.workspace_id;
    const members = typeof workspace === 'number'
      ? database.all('SELECT project_path FROM workspace_members WHERE workspace_id = ?', workspace).map(storedOf)
      : [identity];
    for (const member of members) found.add(member);
  }
  return [...found];
};

/** A new epoch makes every running session of the project build its memory block again. */
const bumpEpochs = (database: WriteDatabase, identities: string[], now: number): void => {
  for (const identity of identities) {
    database.run(`INSERT INTO project_state (project_path, project_memory_epoch, project_user_profile_version, updated_at)
      VALUES (?, 1, 0, ?) ON CONFLICT(project_path) DO UPDATE SET
      project_memory_epoch = project_memory_epoch + 1, updated_at = excluded.updated_at`, identity, now);
  }
};

/** Running sessions apply a logged change as a small addition to the block that they have. */
const log = (database: WriteDatabase, type: 'archive' | 'update' | 'delete', row: StoredRow, content: string | null, now: number): void => {
  database.run(`INSERT INTO memory_mutation_log
    (project_path, mutation_type, target_memory_id, superseded_by_id, category, new_content, queued_at)
    VALUES (?, ?, ?, NULL, ?, ?, ?)`, identityOf(storedOf(row)), type, Number(row.id), String(row.category), content, now);
};

const statusBody = z.strictObject({ status: z.enum(['active', 'permanent', 'archived']), entries });
type StatusInput = z.infer<typeof statusBody>;

/** What a change of status does to each memory, by the rules of the dashboard. */
const statusPlan = (database: WriteDatabase, { status, entries: named }: StatusInput, now: number) => {
  const rows = rowsOf(database, named);
  const expired = (row: StoredRow): boolean => row.expires_at !== null && Number(row.expires_at) <= now;
  // Permanent removes every expiry date, active only one that has passed, and archived none.
  const cleared = rows.filter((row) => row.expires_at !== null && (status === 'permanent' || (status === 'active' && expired(row))));
  // Only a memory that comes into the block, or changes its place in it, needs a new block.
  const changed = status === 'archived' ? [] : rows.filter((row) => row.status !== status || expired(row));
  const archived = status === 'archived' ? rows.filter((row) => row.status !== 'archived') : [];
  return { rows, cleared, archived, epochs: sharing(database, changed) };
};

/** One memory, or several at once, as the dashboard's status picker and its bulk actions do. */
const status: DataWrite<StatusInput> = {
  body: statusBody,
  tables: TABLES,
  entries: (database, input) => sent(database, input.entries),
  touches: (database, input, { now }) => {
    const { rows, epochs } = statusPlan(database, input, now);
    return { projects: [...rows.map(storedOf), ...epochs] };
  },
  text: () => [],
  recovery: (database, input, { now }) => [{ table: 'memories', rows: statusPlan(database, input, now).cleared }],
  apply: (database, input, { now }) => {
    // Planned before the first change, from the rows as the user saw them.
    const { rows, cleared, archived, epochs } = statusPlan(database, input, now);
    for (const row of rows) database.run('UPDATE memories SET status = ?, updated_at = ? WHERE id = ?', input.status, now, Number(row.id));
    for (const row of cleared) database.run('UPDATE memories SET expires_at = NULL WHERE id = ?', Number(row.id));
    bumpEpochs(database, epochs, now);
    for (const row of archived) log(database, 'archive', row, null, now);
  },
};

export const memoryWrites: Record<string, DataWrite> = { 'memory-status': status };
