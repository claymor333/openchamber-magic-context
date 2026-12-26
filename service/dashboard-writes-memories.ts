// The writes of memories. Their rules are those of dashboard v0.21.7 (src-tauri/src/db.rs). The gate
// in dashboard-write.ts adds the checks, the transaction, and the recovery copy.
import { createHash } from 'node:crypto';
import * as z from 'zod/mini';
import { identityOf, memoryTextVersion, memoryVersion } from './dashboard-memories.js';
import type { DataWrite, StoredRow, WriteDatabase } from './dashboard-write.js';

/** The most memories that one action changes. */
const MOST = 200;

const entry = z.strictObject({ id: z.int(), version: z.string() });
const entries = z.array(entry).check(z.minLength(1), z.maxLength(MOST),
  z.refine((found) => new Set(found.map(({ id }) => id)).size === found.length));

const CATEGORIES = ['PROJECT_RULES', 'ARCHITECTURE', 'CONSTRAINTS', 'CONFIG_VALUES', 'NAMING'] as const;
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

/** As Magic Context marks a text: lower case, each run of space as one, MD5. */
const hashOf = (content: string): string =>
  createHash('md5').update(content.toLowerCase().replace(/\s+/g, ' ').trim()).digest('hex');

const contentBody = z.strictObject({ id: z.int(), version: z.string(), content: z.string().check(z.refine((text) => text.trim() !== '')) });
type ContentInput = z.infer<typeof contentBody>;

/** The row whose text changes, or undefined when the new text is the old one. */
const rewritten = (database: WriteDatabase, { id, content }: ContentInput): StoredRow | undefined => {
  const row = rowOf(database, id)!;
  return String(row.content) === content.trim() ? undefined : row;
};
const linksOf = (database: WriteDatabase, id: number): StoredRow[] =>
  database.all('SELECT * FROM memory_verifications WHERE memory_id = ?', id);

/**
 * A new text, by the rules of Magic Context's own update (storage-memory.ts), which does more than
 * the dashboard's: what was made from the old text is dropped, so that the Dreamer makes it again.
 */
const content: DataWrite<ContentInput> = {
  body: contentBody,
  tables: {
    ...TABLES,
    memories: [...COLUMNS, 'normalized_hash', 'shareable', 'classified_at', 'mural_cue', 'mural_cue_hash', 'mural_cue_at', 'mural_cue_rejection_count'],
    memory_verifications: ['memory_id'],
    memory_embeddings: ['memory_id'],
  },
  // The text alone: a category or a status that was applied while the text was typed does not count.
  entries: (database, input) => [{ row: rowOf(database, input.id), version: memoryTextVersion, sent: input.version }],
  touches: (database, input) => ({ projects: [storedOf(rowOf(database, input.id)!)] }),
  // A memory is read whole, however long it is.
  text: (database, input) => [{ stored: String(rowOf(database, input.id)!.content), next: input.content.trim(), limit: Infinity }],
  recovery: (database, input) => {
    const row = rewritten(database, input);
    return row ? [{ table: 'memories', rows: [row] }, { table: 'memory_verifications', rows: linksOf(database, input.id) }] : [];
  },
  apply: (database, input, { now }) => {
    const row = rewritten(database, input);
    if (!row) return;
    const text = input.content.trim();
    // Another memory with this text in the same project and category breaks the unique key.
    database.run(`UPDATE memories SET content = ?, normalized_hash = ?, updated_at = ?, shareable = 0, classified_at = NULL,
      mural_cue = NULL, mural_cue_hash = NULL, mural_cue_at = NULL, mural_cue_rejection_count = 0 WHERE id = ?`,
      text, hashOf(text), now, input.id);
    database.run('DELETE FROM memory_verifications WHERE memory_id = ?', input.id);
    database.run('DELETE FROM memory_embeddings WHERE memory_id = ?', input.id);
    log(database, 'update', row, text, now);
  },
};

const categoryBody = z.strictObject({ id: z.int(), version: z.string(), category: z.enum(CATEGORIES) });
type CategoryInput = z.infer<typeof categoryBody>;

const moved = (database: WriteDatabase, { id, category }: CategoryInput): StoredRow[] => {
  const row = rowOf(database, id)!;
  return row.category === category ? [] : [row];
};

/** The category is the heading under which a memory is injected, so the block is built again. */
const category: DataWrite<CategoryInput> = {
  body: categoryBody,
  tables: TABLES,
  entries: (database, input) => sent(database, [input]),
  touches: (database, input) => ({ projects: [storedOf(rowOf(database, input.id)!), ...sharing(database, moved(database, input))] }),
  text: () => [],
  recovery: () => [],
  apply: (database, input, { now }) => {
    const rows = moved(database, input);
    if (!rows.length) return;
    database.run('UPDATE memories SET category = ?, updated_at = ? WHERE id = ?', input.category, now, input.id);
    bumpEpochs(database, sharing(database, rows), now);
  },
};

const DELETE_TABLES = { ...TABLES, memory_verifications: ['memory_id'], memory_embeddings: ['memory_id'] };

/** The rows of memories and their file links. An embedding is not kept: Magic Context makes it from the text again. */
const keptOf = (database: WriteDatabase, rows: StoredRow[]) => [
  { table: 'memories', rows },
  { table: 'memory_verifications', rows: rows.flatMap((row) => linksOf(database, Number(row.id))) },
];

/** One memory and what belongs to it, as the dashboard deletes it. */
const erase = (database: WriteDatabase, row: StoredRow, now: number): void => {
  const id = Number(row.id);
  log(database, 'delete', row, null, now);
  database.run('DELETE FROM memory_verifications WHERE memory_id = ?', id);
  database.run('DELETE FROM memory_embeddings WHERE memory_id = ?', id);
  database.run('DELETE FROM memories WHERE id = ?', id);
};

const deleteBody = z.strictObject({ id: z.int(), version: z.string() });

const remove: DataWrite<z.infer<typeof deleteBody>> = {
  body: deleteBody,
  tables: DELETE_TABLES,
  entries: (database, input) => sent(database, [input]),
  touches: (database, input) => ({ projects: [storedOf(rowOf(database, input.id)!)] }),
  text: () => [],
  recovery: (database, input) => keptOf(database, [rowOf(database, input.id)!]),
  apply: (database, input, { now }) => erase(database, rowOf(database, input.id)!, now),
};

const bulkDeleteBody = z.strictObject({ entries });

/** What the deletion of several memories touches: they, and the blocks that hold those not archived. */
const deletePlan = (database: WriteDatabase, { entries: named }: z.infer<typeof bulkDeleteBody>) => {
  const rows = rowsOf(database, named);
  return { rows, epochs: sharing(database, rows.filter((row) => row.status !== 'archived')) };
};

/**
 * Several selected memories as one action. Each is deleted as one alone is. The blocks that lose a
 * memory are then built again, once, instead of running sessions taking up to 200 small changes.
 */
const removeSeveral: DataWrite<z.infer<typeof bulkDeleteBody>> = {
  body: bulkDeleteBody,
  tables: DELETE_TABLES,
  entries: (database, input) => sent(database, input.entries),
  touches: (database, input) => {
    const { rows, epochs } = deletePlan(database, input);
    return { projects: [...rows.map(storedOf), ...epochs] };
  },
  text: () => [],
  recovery: (database, input) => keptOf(database, deletePlan(database, input).rows),
  apply: (database, input, { now }) => {
    // Planned before the first row is gone.
    const { rows, epochs } = deletePlan(database, input);
    for (const row of rows) erase(database, row, now);
    bumpEpochs(database, epochs, now);
  },
};

export const memoryWrites: Record<string, DataWrite> = {
  'memory-status': status,
  'memory-content': content,
  'memory-category': category,
  'memory-delete': remove,
  'memory-bulk-delete': removeSeveral,
};
