// The status line and the User Directives view, read from the Magic Context database.
import { stat } from 'node:fs/promises';
import type { DatabaseSync } from 'node:sqlite';
import type { DashboardStatus, Directive, DirectiveCandidate, Directives } from '../dashboard-shared.js';
import { readFrom } from './dashboard-db.js';
import { finiteNumber, stringValue, tableColumns, timestamp } from './diagnostics.js';
import { redactSecretText } from './redaction.js';
import { entryVersion } from './write-version.js';

/** The stored fields that the page shows and that a write changes or copies. */
export const directiveVersion = entryVersion('directive', ['id', 'content', 'status']);
export const candidateVersion = entryVersion('candidate', ['id', 'content', 'session_id', 'source_compartment_start', 'source_compartment_end']);

const MAX_ITEMS = 500;
// The host drops an answer over 8,000,000 bytes. Whole entries are left out before that.
const MAX_ENTRY_BYTES = 7_500_000;

const counted = (database: DatabaseSync, table: string): number | null => tableColumns(database, table).size
  ? finiteNumber(database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get()?.count)
  : null;

const idList = (value: unknown): number[] => {
  if (typeof value !== 'string') return [];
  try {
    const decoded: unknown = JSON.parse(value);
    return Array.isArray(decoded) ? decoded.filter((id): id is number => Number.isSafeInteger(id)).slice(0, 100) : [];
  } catch {
    return [];
  }
};

// No second column, as in v0.21.7: SQLite keeps equal times in the order of the index that it walks.
const newestRows = (database: DatabaseSync, table: string, columns: Set<string>, wanted: readonly string[]) => {
  const fields = wanted.map((column) => columns.has(column) ? column : `NULL AS ${column}`).join(', ');
  return database.prepare(`SELECT ${fields} FROM ${table} ORDER BY created_at DESC LIMIT ${MAX_ITEMS}`).all();
};

export const readDirectives = async (databasePath: string, now = () => new Date()): Promise<Directives> => {
  let bytes = 0;
  let truncated = false;
  // As sent: JSON in UTF-8, where one character takes up to six bytes.
  const fits = (entry: Directive | DirectiveCandidate): boolean => {
    bytes += Buffer.byteLength(JSON.stringify(entry)) + 1;
    if (bytes <= MAX_ENTRY_BYTES) return true;
    truncated = true;
    return false;
  };

  const { state, value } = await readFrom(databasePath, (database) => {
    const memoryColumns = tableColumns(database, 'user_memories');
    if (!['id', 'content', 'status', 'created_at'].every((column) => memoryColumns.has(column))) return null;
    const counts = new Map(database.prepare('SELECT status, COUNT(*) AS count FROM user_memories GROUP BY status').all()
      .map((row) => [stringValue(row.status), finiteNumber(row.count) ?? 0]));
    const memories: Directive[] = newestRows(database, 'user_memories', memoryColumns,
      ['id', 'content', 'status', 'promoted_at', 'source_candidate_ids', 'created_at', 'updated_at'])
      .map((row) => ({
        id: finiteNumber(row.id) ?? 0,
        content: redactSecretText(stringValue(row.content) ?? ''),
        status: stringValue(row.status) ?? '',
        promotedAt: timestamp(row.promoted_at),
        sourceCandidateIds: idList(row.source_candidate_ids),
        createdAt: timestamp(row.created_at),
        updatedAt: timestamp(row.updated_at),
        version: directiveVersion.of(row),
        editable: redactSecretText(stringValue(row.content) ?? '') === (stringValue(row.content) ?? ''),
      }))
      .filter(fits);

    const candidateColumns = tableColumns(database, 'user_memory_candidates');
    let candidates: DirectiveCandidate[] | null = null;
    let candidateTotal: number | null = null;
    if (['id', 'content', 'created_at'].every((column) => candidateColumns.has(column))) {
      candidateTotal = counted(database, 'user_memory_candidates');
      candidates = newestRows(database, 'user_memory_candidates', candidateColumns,
        ['id', 'content', 'session_id', 'source_compartment_start', 'source_compartment_end', 'created_at'])
        .map((row) => ({
          id: finiteNumber(row.id) ?? 0,
          content: redactSecretText(stringValue(row.content) ?? ''),
          sessionId: stringValue(row.session_id),
          compartmentStart: finiteNumber(row.source_compartment_start),
          compartmentEnd: finiteNumber(row.source_compartment_end),
          createdAt: timestamp(row.created_at),
          version: candidateVersion.of(row),
        }))
        .filter(fits);
    }
    const active = counts.get('active') ?? 0;
    const dismissed = counts.get('dismissed') ?? 0;
    const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
    truncated ||= total > MAX_ITEMS || (candidateTotal ?? 0) > MAX_ITEMS;
    return { active, dismissed, candidateTotal, memories, candidates };
  });

  return {
    schemaVersion: 1,
    observedAt: now().toISOString(),
    state: value && value.candidates === null ? 'partial' : state,
    ...value ?? { active: null, dismissed: null, candidateTotal: null, memories: [], candidates: null },
    truncated,
  };
};

const fileSize = (filePath: string): Promise<number | null> => stat(filePath).then((info) => info.size, () => null);

export const readDashboardStatus = async (databasePath: string, now = () => new Date()): Promise<DashboardStatus> => {
  const { state, value } = await readFrom(databasePath, (database) => {
    const counts = {
      memories: counted(database, 'memories'),
      compartments: counted(database, 'compartments'),
      facts: counted(database, 'session_facts'),
      notes: counted(database, 'notes'),
    };
    return Object.values(counts).every((count) => count === null) ? null : counts;
  });
  return {
    schemaVersion: 1,
    observedAt: now().toISOString(),
    state: value && Object.values(value).includes(null) ? 'partial' : state,
    databaseBytes: await fileSize(databasePath),
    counts: value ?? { memories: null, compartments: null, facts: null, notes: null },
  };
};
