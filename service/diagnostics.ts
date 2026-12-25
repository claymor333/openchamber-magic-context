import { stat } from 'node:fs';
import type { DatabaseSync as DatabaseSyncType, SQLInputValue, SQLOutputValue } from 'node:sqlite';
import * as z from 'zod/mini';
import { defaultDataPaths, type DataPaths } from './config.js';
import { asOneRead, openDatabase } from './database-wait.js';
import { readLiveSidebar } from './magic-context-rpc.js';
import type {
  CacheCause,
  CacheEvent,
  DatabaseDiagnostics,
  DiagnosticsResponse,
  ProviderStatus,
  SavedSidebar,
  SourceId,
  SourceState,
} from '../shared.js';

const MAX_CACHE_ROWS = 50;
const MESSAGE_TABLES = ['message', 'session_message'] as const;
const COUNT_TABLES = ['compartments', 'memories', 'pending_ops', 'notes'] as const;
// OpenCode 1 rows say "opencode"; OpenCode 2 rows say "opencode2".
export const OPENCODE_HARNESSES = ['opencode', 'opencode2'];
const USAGE_COLUMNS = [
  'last_input_tokens',
  'last_context_percentage',
  'last_usage_percentage',
  'last_usage_context_limit',
] as const;

type SqliteModule = typeof import('node:sqlite');
type OpenCodeCacheEvent = { messageId: string | null; event: CacheEvent };
type OpenCodeCacheEvents = { state: SourceState; lastInputTokens: number | null; events: OpenCodeCacheEvent[] };
type ContextDatabaseResult = {
  state: SourceState;
  counts: DatabaseDiagnostics['magicContext']['counts'];
  context: DatabaseDiagnostics['magicContext']['context'];
  causes: Map<string, CacheCause>;
  transformDecisionsCapability: ProviderStatus['capabilities'][number]['state'];
  saved?: SavedSidebar | null;
};

const sqliteNumberSchema = z.union([
  z.number(),
  z.bigint(),
  z.string().check(z.trim(), z.minLength(1)),
]);
const sqliteStringSchema = z.string().check(z.minLength(1));

export type { DataPaths };

let sqliteModulePromise: Promise<SqliteModule | null> | null = null;

export const loadSqlite = (): Promise<SqliteModule | null> => {
  sqliteModulePromise ??= import('node:sqlite').catch(() => null);
  return sqliteModulePromise;
};

export const fileState = (filePath: string): Promise<SourceState> => new Promise((resolve) => {
  stat(filePath, (error) => {
    if (!error) resolve('ready');
    else resolve(error.code === 'ENOENT' ? 'missing' : 'error');
  });
});

export const resolveDataPaths = defaultDataPaths;

export const finiteNumber = (value: SQLOutputValue | undefined): number | null => {
  const parsed = sqliteNumberSchema.safeParse(value);
  if (!parsed.success) return null;
  const number = Number(parsed.data);
  return Number.isFinite(number) ? number : null;
};

export const stringValue = (value: SQLOutputValue | undefined): string | null => {
  const parsed = sqliteStringSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

export const timestamp = (value: SQLOutputValue | undefined): string | null => {
  const text = sqliteStringSchema.safeParse(value);
  if (text.success) {
    const parsed = Date.parse(text.data);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  const number = finiteNumber(value);
  if (number === null) return null;
  const milliseconds = number < 1_000_000_000_000 ? number * 1000 : number;
  const parsed = new Date(milliseconds);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
};

// Written tokens are part of the prompt. A provider that does not report writes counts as zero writes.
const ratio = (cacheRead: number | null, cacheWrite: number | null, inputTokens: number | null): number | null => {
  if (cacheRead === null || inputTokens === null) return null;
  const prompt = cacheRead + (cacheWrite ?? 0) + inputTokens;
  return prompt <= 0 ? null : Math.max(0, Math.min(1, cacheRead / prompt));
};

// Magic Context's materialize reasons, grouped under the causes the panel has labels for.
const REASON_CAUSES = new Map<string, CacheCause>(Object.entries({
  threshold: ['pressure_refold', 'fit_retry'],
  cache: ['ttl_idle', 'ttl_expiry'],
  compaction: ['host_compaction'],
  materialized: [
    'system_hash', 'model_change', 'project_memory_epoch', 'explicit_flush', 'user_flush', 'user_wrapup',
    'pending_materialization', 'variant_change', 'recomp', 'boundary_repair', 'host_history_change', 'thinking_hold',
    'mutation_drift', 'max_mutation_id', 'first_render', 'upgrade_state', 'cached_m1_missing', 'project_change',
    'compartment_render_epoch', 'm1_delta', 'epoch_change', 'coverage_fold', 'profile_transition',
    'tag_identity_repair', 'latest_turn_thinking_removed',
  ],
} satisfies Partial<Record<CacheCause, string[]>>).flatMap(([cause, reasons]) =>
  reasons.map((reason): [string, CacheCause] => [reason, cause as CacheCause])));

// A release of a frozen replay reports `lkg_frozen_release:<why>`, with the materialize reason appended when there is one.
const reasonCause = (reason: string): CacheCause | undefined =>
  REASON_CAUSES.get(reason.match(/(?:^|;)materialize_reason=([a-z0-9_]+)/)?.[1] ?? reason)
  ?? (reason.startsWith('lkg_frozen_release') ? 'materialized' : undefined);

export const safeCause = (decision: string | null, reason: string | null, emergency: number | null): CacheCause | null => {
  if (emergency === 1) return 'emergency';
  const normalizedDecision = (decision ?? '').toLowerCase();
  if (normalizedDecision.includes('material')) return 'materialized';
  if (normalizedDecision.includes('threshold')) return 'threshold';
  if (normalizedDecision.includes('compact')) return 'compaction';
  if (normalizedDecision.includes('cache')) return 'cache';
  const combined = (reason ?? '').toLowerCase();
  const known = reasonCause(combined);
  if (known) return known;
  if (combined.includes('threshold')) return 'threshold';
  if (combined.includes('material')) return 'materialized';
  if (combined.includes('compact')) return 'compaction';
  if (combined.includes('cache')) return 'cache';
  return combined.trim() ? 'unknown' : null;
};

const quoteIdentifier = (identifier: string): string => `"${identifier.replaceAll('"', '""')}"`;

const tableNames = (database: DatabaseSyncType): Set<string> => {
  const rows = database.prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'view')").all();
  const names = new Set<string>();
  for (const row of rows) {
    const name = stringValue(row.name);
    if (name) names.add(name);
  }
  return names;
};

export const tableColumns = (database: DatabaseSyncType, table: string): Set<string> => {
  const rows = database.prepare(`PRAGMA table_info(${quoteIdentifier(table)})`).all();
  const names = new Set<string>();
  for (const row of rows) {
    const name = stringValue(row.name);
    if (name) names.add(name);
  }
  return names;
};

// The project a session belongs to, as Magic Context recorded it.
export const projectIdentity = (database: DatabaseSyncType, sessionId: string): string | null => {
  const columns = tableColumns(database, 'session_projects');
  if (!columns.has('session_id') || !columns.has('project_path')) return null;
  const row = database.prepare('SELECT project_path FROM session_projects WHERE session_id = ? LIMIT 1').get(sessionId);
  return stringValue(row?.project_path);
};

// Memories belong to a project, not to a session. An unknown project gives no count.
const projectMemoryCount = (database: DatabaseSyncType, sessionId: string | null): number | null => {
  const columns = tableColumns(database, 'memories');
  if (!sessionId || !columns.has('project_path') || !columns.has('status')) return null;
  const project = projectIdentity(database, sessionId);
  if (!project) return null;
  const row = database.prepare("SELECT COUNT(*) AS count FROM memories WHERE project_path = ? AND status = 'active'").get(project);
  return finiteNumber(row?.count);
};

// Dismissed notes and project-wide smart notes are not the notes of a session.
const sessionNoteCount = (database: DatabaseSyncType, sessionId: string | null): number | null => {
  const columns = tableColumns(database, 'notes');
  if (!sessionId || !['session_id', 'type', 'status'].every((column) => columns.has(column))) return null;
  const row = database.prepare("SELECT COUNT(*) AS count FROM notes WHERE session_id = ? AND type = 'session' AND status = 'active'").get(sessionId);
  return finiteNumber(row?.count);
};

const countRows = (database: DatabaseSyncType, table: string, sessionId: string | null): number | null => {
  const columns = tableColumns(database, table);
  if (!columns.size) return null;
  const clauses: string[] = [];
  const parameters: SQLInputValue[] = [];
  if (sessionId && columns.has('session_id')) {
    clauses.push(`${quoteIdentifier('session_id')} = ?`);
    parameters.push(sessionId);
  }
  if (columns.has('deleted_at')) clauses.push(`${quoteIdentifier('deleted_at')} IS NULL`);
  const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '';
  const result = database.prepare(`SELECT COUNT(*) AS count FROM ${quoteIdentifier(table)}${where}`).get(...parameters);
  return finiteNumber(result?.count);
};

// Whether the schema can answer every count of a session. This is about the tables and columns only: a
// count without a session or a known project has no value, and the database is complete all the same.
const COUNT_COLUMNS: Record<(typeof COUNT_TABLES)[number] | 'session_projects', string[]> = {
  compartments: [],
  memories: ['project_path', 'status'],
  session_projects: ['session_id', 'project_path'],
  pending_ops: [],
  notes: ['session_id', 'type', 'status'],
};
const hasCountSchema = (database: DatabaseSyncType): boolean => Object.entries(COUNT_COLUMNS).every(([table, required]) => {
  const columns = tableColumns(database, table);
  return columns.size > 0 && required.every((column) => columns.has(column));
});

const usageFromContextDb = (database: DatabaseSyncType, sessionId: string | null): DatabaseDiagnostics['magicContext']['context'] => {
  if (!sessionId) return null;
  const tables = tableNames(database);
  if (!tables.has('session_meta')) return null;
  const columns = tableColumns(database, 'session_meta');
  if (!columns.has('session_id')) return null;
  const selected = USAGE_COLUMNS.filter((column) => columns.has(column));
  if (!selected.length) return null;
  const filters = [`${quoteIdentifier('session_id')} = ?`];
  const parameters: SQLInputValue[] = [sessionId];
  if (columns.has('harness')) {
    filters.push(`${quoteIdentifier('harness')} IN (?, ?)`);
    parameters.push(...OPENCODE_HARNESSES);
  }
  const fields = selected.map(quoteIdentifier).join(', ');
  const row = database.prepare(`SELECT ${fields} FROM ${quoteIdentifier('session_meta')} WHERE ${filters.join(' AND ')} LIMIT 1`).get(...parameters);
  if (!row) return null;
  const usagePercent = finiteNumber(row.last_context_percentage) ?? finiteNumber(row.last_usage_percentage);
  return {
    inputTokens: finiteNumber(row.last_input_tokens),
    contextLimit: finiteNumber(row.last_usage_context_limit),
    usagePercent: usagePercent === null ? null : Math.max(0, Math.min(100, usagePercent)),
  };
};

const savedSessionColumns = [
  'last_response_time', 'system_prompt_tokens', 'conversation_tokens', 'tool_call_tokens', 'compartment_in_progress', 'cache_ttl',
] as const;

// Only the named columns are read; the cached history and memory blocks are never selected.
const savedFromContextDb = (database: DatabaseSyncType, sessionId: string | null): SavedSidebar | null => {
  if (!sessionId) return null;
  const columns = tableColumns(database, 'session_meta');
  const selected = savedSessionColumns.filter((column) => columns.has(column));
  const harnessFilter = columns.has('harness') ? ` AND harness IN (${OPENCODE_HARNESSES.map(() => '?').join(', ')})` : '';
  const row = columns.has('session_id') && selected.length
    ? database.prepare(`SELECT ${selected.map(quoteIdentifier).join(', ')} FROM session_meta WHERE session_id = ?${harnessFilter} LIMIT 1`)
      .get(sessionId, ...(harnessFilter ? OPENCODE_HARNESSES : []))
    : undefined;
  // Zero means that no response has been recorded, so the token columns hold no measurement.
  const savedAt = (finiteNumber(row?.last_response_time) ?? 0) > 0 ? timestamp(row?.last_response_time) : null;
  const tokens = (value: SQLOutputValue | undefined): number | null => savedAt ? finiteNumber(value) : null;
  const inProgress = finiteNumber(row?.compartment_in_progress);
  const cacheTtl = stringValue(row?.cache_ttl);
  const project = projectIdentity(database, sessionId);
  const taskColumns = tableColumns(database, 'task_schedule_state');
  const lastRun = project && taskColumns.has('project_path') && taskColumns.has('last_run_at')
    ? finiteNumber(database.prepare('SELECT MAX(last_run_at) AS last_run_at FROM task_schedule_state WHERE project_path = ?').get(project)?.last_run_at)
    : null;
  return {
    source: 'magic-context-db',
    savedAt,
    systemPromptTokens: tokens(row?.system_prompt_tokens),
    conversationTokens: tokens(row?.conversation_tokens),
    toolCallTokens: tokens(row?.tool_call_tokens),
    compartmentInProgress: inProgress === null ? null : inProgress !== 0,
    cacheTtl: cacheTtl && /^(never|\d{1,6}\s*(ms|s|m|h|d))$/i.test(cacheTtl) ? cacheTtl : null,
    lastDreamerRunAt: lastRun ? timestamp(lastRun) : null,
  };
};

const contextDatabase = async (filePath: string, sessionId: string | null, messageIds: string[], sqlite: SqliteModule | null): Promise<ContextDatabaseResult> => {
  if (!sqlite) return { state: 'unsupported', counts: null, context: null, causes: new Map(), transformDecisionsCapability: 'unsupported' };
  const pathState = await fileState(filePath);
  if (pathState !== 'ready') return { state: pathState, counts: null, context: null, causes: new Map(), transformDecisionsCapability: 'unavailable' };
  let database: DatabaseSyncType | null = null;
  try {
    database = openDatabase(sqlite, filePath);
    const tables = tableNames(database);
    const counts: NonNullable<DatabaseDiagnostics['magicContext']['counts']> = {
      compartments: tables.has('compartments') ? countRows(database, 'compartments', sessionId) : null,
      memories: projectMemoryCount(database, sessionId),
      pendingOps: tables.has('pending_ops') ? countRows(database, 'pending_ops', sessionId) : null,
      sessionNotes: sessionNoteCount(database, sessionId),
    };
    const context = usageFromContextDb(database, sessionId);
    const saved = savedFromContextDb(database, sessionId);
    const causes = readDecisionCauses(database, sessionId, messageIds);
    let transformDecisionsCapability: ProviderStatus['capabilities'][number]['state'] = 'unsupported';
    if (tables.has('transform_decisions')) {
      const columns = tableColumns(database, 'transform_decisions');
      const hasDecisionFields = ['decision', 'materialize_reason', 'emergency'].some((column) => columns.has(column));
      transformDecisionsCapability = columns.has('session_id') && columns.has('message_id') && hasDecisionFields
        ? 'available'
        : 'partial';
    }
    return {
      state: hasCountSchema(database) ? 'ready' : 'partial',
      counts,
      context,
      causes,
      saved,
      transformDecisionsCapability,
    };
  } catch {
    return { state: 'error', counts: null, context: null, causes: new Map(), transformDecisionsCapability: 'unavailable' };
  } finally {
    database?.close();
  }
};

const readDecisionCauses = (database: DatabaseSyncType, sessionId: string | null, messageIds: string[]): Map<string, CacheCause> => {
  if (!sessionId || !messageIds.length || !tableNames(database).has('transform_decisions')) return new Map();
  const columns = tableColumns(database, 'transform_decisions');
  if (!columns.has('session_id') || !columns.has('message_id')) return new Map();
  const selected = ['message_id', 'decision', 'materialize_reason', 'emergency'].filter((column) => columns.has(column));
  if (selected.length < 2) return new Map();
  const filters = [`${quoteIdentifier('session_id')} = ?`];
  const parameters: SQLInputValue[] = [sessionId];
  if (columns.has('harness')) {
    filters.push(`${quoteIdentifier('harness')} IN (?, ?)`);
    parameters.push(...OPENCODE_HARNESSES);
  }
  filters.push(`${quoteIdentifier('message_id')} IN (${messageIds.map(() => '?').join(', ')})`);
  parameters.push(...messageIds);
  const rows = database.prepare(
    `SELECT ${selected.map(quoteIdentifier).join(', ')} FROM ${quoteIdentifier('transform_decisions')} WHERE ${filters.join(' AND ')} LIMIT ${messageIds.length}`,
  ).all(...parameters);
  const causes = new Map<string, CacheCause>();
  for (const row of rows) {
    const id = stringValue(row.message_id);
    if (!id) continue;
    const cause = safeCause(stringValue(row.decision), stringValue(row.materialize_reason), finiteNumber(row.emergency));
    if (cause) causes.set(id, cause);
  }
  return causes;
};

type MessageSource = { table: string; timeColumn: string; roleExpression: string };

const messageSource = (database: DatabaseSyncType, table: string): MessageSource | null => {
  const columns = tableColumns(database, table);
  const timeColumn = columns.has('time_created') ? 'time_created' : columns.has('created_at') ? 'created_at' : null;
  if (!columns.has('id') || !columns.has('session_id') || !columns.has('data') || !timeColumn) return null;
  // OpenCode 2 keeps the role in the `type` column of `session_message`; OpenCode 1 keeps it in the data.
  const roleExpression = columns.has('type')
    ? quoteIdentifier('type')
    : `CASE WHEN json_valid(${quoteIdentifier('data')}) THEN json_extract(${quoteIdentifier('data')}, '$.role') END`;
  return { table, timeColumn, roleExpression };
};

// A store that OpenCode 2 migrated from OpenCode 1 has both tables, and each session lives on in one of them.
const sessionMessageSource = (database: DatabaseSyncType, sources: MessageSource[], sessionId: string): MessageSource => {
  let selected = sources[0]!;
  if (sources.length === 1) return selected;
  let newest = -Infinity;
  for (const source of sources) {
    const row = database.prepare(
      `SELECT ${quoteIdentifier(source.timeColumn)} AS created_at FROM ${quoteIdentifier(source.table)}
       WHERE ${quoteIdentifier('session_id')} = ? AND ${source.roleExpression} = 'assistant'
       ORDER BY ${quoteIdentifier(source.timeColumn)} DESC LIMIT 1`,
    ).get(sessionId);
    const at = Date.parse(timestamp(row?.created_at) ?? '');
    if (at > newest) {
      newest = at;
      selected = source;
    }
  }
  return selected;
};

const openCodeCacheEvents = (database: DatabaseSyncType, sessionId: string | null): OpenCodeCacheEvents => {
  if (!sessionId) return { state: 'partial', lastInputTokens: null, events: [] };
  const tables = tableNames(database);
  const sources = MESSAGE_TABLES.filter((name) => tables.has(name))
    .map((name) => messageSource(database, name))
    .filter((source): source is MessageSource => source !== null);
  if (!sources.length) return { state: 'partial', lastInputTokens: null, events: [] };
  const { table, timeColumn, roleExpression } = sessionMessageSource(database, sources, sessionId);
  const filters = [`${roleExpression} = 'assistant'`, `${quoteIdentifier('session_id')} = ?`];
  const parameters: SQLInputValue[] = [sessionId];
  const rows = database.prepare(`
    SELECT ${quoteIdentifier('id')} AS message_id, ${quoteIdentifier(timeColumn)} AS created_at,
      ${roleExpression} AS role,
      json_extract(${quoteIdentifier('data')}, '$.tokens.input') AS input_tokens,
      json_extract(${quoteIdentifier('data')}, '$.tokens.cache.read') AS cache_read,
      json_extract(${quoteIdentifier('data')}, '$.tokens.cache.write') AS cache_write,
      json_extract(${quoteIdentifier('data')}, '$.tokens.total') AS total_tokens
    FROM ${quoteIdentifier(table)} WHERE ${filters.join(' AND ')}
    ORDER BY ${quoteIdentifier(timeColumn)} DESC LIMIT ${MAX_CACHE_ROWS}
  `).all(...parameters);
  const events: OpenCodeCacheEvent[] = [];
  let assistantRows = 0;
  let usageShapeSeen = false;
  for (const row of rows) {
    if (stringValue(row.role) !== 'assistant') continue;
    assistantRows += 1;
    const inputTokens = finiteNumber(row.input_tokens);
    const cacheRead = finiteNumber(row.cache_read);
    const cacheWrite = finiteNumber(row.cache_write);
    const rowTotalTokens = finiteNumber(row.total_tokens);
    usageShapeSeen ||= inputTokens !== null || cacheRead !== null || cacheWrite !== null || rowTotalTokens !== null;
    const totalTokens = rowTotalTokens ?? [inputTokens, cacheRead, cacheWrite]
      .reduce<number>((sum, value) => sum + (value ?? 0), 0);
    if (totalTokens <= 0) continue;
    const messageId = stringValue(row.message_id);
    events.push({
      messageId,
      event: {
        at: timestamp(row.created_at),
        inputTokens,
        cacheRead,
        cacheWrite,
        totalTokens,
        hitRatio: ratio(cacheRead, cacheWrite, inputTokens),
        cause: null,
      },
    });
  }
  return {
    state: assistantRows > 0 && !usageShapeSeen ? 'partial' : 'ready',
    lastInputTokens: events[0]?.event.inputTokens ?? null,
    events,
  };
};

const openCodeDatabase = async (filePath: string, sessionId: string | null, sqlite: SqliteModule | null): Promise<OpenCodeCacheEvents> => {
  if (!sqlite) return { state: 'unsupported', lastInputTokens: null, events: [] };
  const pathState = await fileState(filePath);
  if (pathState !== 'ready') return { state: pathState, lastInputTokens: null, events: [] };
  let database: DatabaseSyncType | null = null;
  try {
    database = openDatabase(sqlite, filePath);
    return openCodeCacheEvents(database, sessionId);
  } catch {
    return { state: 'error', lastInputTokens: null, events: [] };
  } finally {
    database?.close();
  }
};

const statusFor = (source: SourceId, state: SourceState, observedAt: string, capabilities: ProviderStatus['capabilities']): ProviderStatus => ({
  source,
  state,
  observedAt,
  freshness: state === 'ready' || state === 'partial' ? 'fresh' : 'unknown',
  ageMs: 0,
  capabilities,
});

export const MagicContextDatabaseProvider = {
  read: contextDatabase,
};

export const OpenCodeUsageProvider = {
  read: openCodeDatabase,
};

export const emptyDatabaseDiagnostics = (): DatabaseDiagnostics => ({
  magicContext: { counts: null, context: null },
  openCode: { lastInputTokens: null, cacheEvents: [] },
});

export const readDatabaseProviders = async ({
  sessionId,
  paths,
  sqlite: sqliteOverride,
  now = () => new Date(),
}: {
  sessionId: string | null;
  paths: DataPaths;
  sqlite?: SqliteModule | null;
  now?: () => Date;
}): Promise<{
  database: DatabaseDiagnostics;
  saved: SavedSidebar | null;
  magicContextStatus: ProviderStatus;
  openCodeStatus: ProviderStatus;
}> => {
  const sqlite = sqliteOverride === undefined ? await loadSqlite() : sqliteOverride;
  const openCode = await OpenCodeUsageProvider.read(paths.openCodeDatabase, sessionId, sqlite);
  const messageIds = openCode.events.flatMap(({ messageId }) => messageId ? [messageId] : []);
  const contextWithCauses = await MagicContextDatabaseProvider.read(paths.magicContextDatabase, sessionId, messageIds, sqlite);
  const observedAt = now().toISOString();
  const mcCountValues = contextWithCauses.counts ? Object.values(contextWithCauses.counts) : [];
  const mcCountsCapability = contextWithCauses.state === 'unsupported'
    ? 'unsupported'
    : contextWithCauses.state === 'missing' || contextWithCauses.state === 'error'
      ? 'unavailable'
      : contextWithCauses.counts && mcCountValues.every((value) => value !== null)
        ? 'available'
        : 'partial';
  const magicContextStatus = statusFor('magic-context-db', contextWithCauses.state, observedAt, [
    { id: 'db.session-counts', state: mcCountsCapability },
    { id: 'db.session-usage', state: contextWithCauses.state === 'unsupported' ? 'unsupported' : contextWithCauses.state === 'missing' || contextWithCauses.state === 'error' ? 'unavailable' : contextWithCauses.context ? 'available' : 'partial' },
    { id: 'db.transform-decisions', state: contextWithCauses.state === 'unsupported' ? 'unsupported' : contextWithCauses.state === 'missing' || contextWithCauses.state === 'error' ? 'unavailable' : contextWithCauses.transformDecisionsCapability },
  ]);
  const openCodeStatus = statusFor('opencode-db', openCode.state, observedAt, [
    { id: 'db.assistant-usage', state: openCode.state === 'ready' ? 'available' : openCode.state === 'partial' ? 'partial' : openCode.state === 'unsupported' ? 'unsupported' : 'unavailable' },
  ]);
  return {
    saved: contextWithCauses.saved ?? null,
    database: {
      magicContext: {
        counts: contextWithCauses.counts,
        context: contextWithCauses.context,
      },
      openCode: {
        lastInputTokens: openCode.lastInputTokens,
        cacheEvents: openCode.events.map(({ messageId, event }) => ({
          ...event,
          cause: messageId ? contextWithCauses.causes.get(messageId) ?? null : null,
        })),
      },
    },
    magicContextStatus,
    openCodeStatus,
  };
};

const unavailableStatus = (source: SourceId, observedAt: string): ProviderStatus => statusFor(source, 'error', observedAt, []);
const noProjectStatus = (observedAt: string): ProviderStatus => statusFor('magic-context-rpc', 'missing', observedAt, [
  { id: 'rpc.bearer-auth', state: 'unavailable' },
  { id: 'rpc.sidebar-snapshot', state: 'unavailable' },
  { id: 'rpc.status-detail', state: 'unavailable' },
]);

export const buildSnapshot = async ({
  sessionId,
  directory,
  paths,
  logStatus,
  configurationValid = true,
  now = () => new Date(),
}: {
  sessionId: string | null;
  directory: string | null;
  paths: DataPaths;
  logStatus: ProviderStatus;
  configurationValid?: boolean;
  now?: () => Date;
}): Promise<DiagnosticsResponse> => {
  const observedAt = now().toISOString();
  if (!configurationValid) {
    return {
      schemaVersion: 2,
      observedAt,
      sessionId,
      sources: {
        liveRpc: unavailableStatus('magic-context-rpc', observedAt),
        magicContextDatabase: unavailableStatus('magic-context-db', observedAt),
        openCodeDatabase: unavailableStatus('opencode-db', observedAt),
        logTail: logStatus,
      },
      liveSidebar: null,
      savedSidebar: null,
      database: emptyDatabaseDiagnostics(),
    };
  }

  const [live, databases] = await Promise.all([
    directory
      ? readLiveSidebar({ storageDir: paths.magicContextStorageDir, directory, sessionId, now })
      : Promise.resolve({ status: noProjectStatus(now().toISOString()), sidebar: null }),
    asOneRead(() => readDatabaseProviders({ sessionId, paths, now })),
  ]);
  return {
    schemaVersion: 2,
    observedAt,
    sessionId,
    sources: {
      liveRpc: live.status,
      magicContextDatabase: databases.magicContextStatus,
      openCodeDatabase: databases.openCodeStatus,
      logTail: logStatus,
    },
    liveSidebar: live.sidebar,
    savedSidebar: live.sidebar ? null : databases.saved,
    database: databases.database,
  };
};
