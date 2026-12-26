// The Sessions tab without its messages: the session list, one session's header, meta, token
// breakdown, Historian table and overhead, and its compartments, facts and notes. Queries, order and
// page sizes follow the Magic Context dashboard v0.21.7 (src-tauri/src/db.rs). No message text is read.
import { isUtf8 } from 'node:buffer';
import path from 'node:path';
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import type { Compartments, SessionDetail, SessionFacts, SessionNotes, Sessions } from '../dashboard-records-shared.js';
import type { ReadState } from '../dashboard-shared.js';
import type { ServiceConfig } from './config.js';
import { eventLoopTurn, hasColumns, readBoth, readFrom } from './dashboard-db.js';
import { compareText, identityOf, isProjectId, readProjectIndex, shortIdentity, storedPaths, answerBudget } from './dashboard-memories.js';
import { readSessions, STORES, type SessionRow } from './dashboard-sessions.js';
import { finiteNumber, stringValue, tableColumns, timestamp } from './diagnostics.js';
import { redactSecretText } from './redaction.js';
import { entryVersion } from './write-version.js';

type Paths = { magicContextDatabase: string; openCodeDatabase: string };

const SESSION_PAGE = 50;
const RECORD_PAGE = 100;
/** Longer than any compartment in a live store. A write of one of these texts gives this as its limit. */
export const RECORD_CHARACTERS = 16_000;
const ERROR_CHARACTERS = 2_000;
const HISTORIAN_ROWS = 200;
/** Added by the dashboard for the heading of each compartment in its token estimate. */
const HEADING_CHARACTERS = 24;
/** Messages whose data one statement reads. Each is parsed, and some are large. */
const COUNT_BATCH = 25;
/** Entries of a page between two turns of the event loop. Hiding credentials in long texts takes time. */
const ENTRY_BATCH = 10;
/** Sessions that a search looks at between two turns of the event loop. */
const SEARCH_BATCH = 100;

const answer = <T extends object>(state: ReadState, data: T, now: () => Date) =>
  ({ schemaVersion: 1 as const, observedAt: now().toISOString(), state, ...data });

/** Hides credentials first, then cuts, so a cut credential is never left half visible. */
const clipped = (value: SQLOutputValue | undefined, limit = RECORD_CHARACTERS): { text: string | null; cut: boolean } => {
  const raw = stringValue(value);
  if (raw === null) return { text: null, cut: false };
  const safe = redactSecretText(raw);
  if (safe.length <= limit) return { text: safe, cut: false };
  const points = Array.from(safe);
  return points.length <= limit ? { text: safe, cut: false } : { text: points.slice(0, limit).join(''), cut: true };
};
const safe = (value: SQLOutputValue | undefined, limit?: number): string | null => clipped(value, limit).text;
const flag = (value: SQLOutputValue | undefined): boolean | null => {
  const number = finiteNumber(value);
  return number === null ? null : number !== 0;
};

const displayName = (session: SessionRow): string => {
  const directory = session.directory || session.worktree;
  return redactSecretText(session.projectName || path.basename(directory) || directory);
};

// ── List ────────────────────────────────────────────────────

export type SessionQuery = { harness?: string; project?: string; search?: string; subagents?: boolean; offset?: number };

/** The choices of the project filter: projects with memories, Dreamer work or a workspace membership. */
const projectChoices = (magicContext: DatabaseSync, openCode: DatabaseSync, sessions: SessionRow[]): NonNullable<Sessions['projects']> | null => {
  if (!hasColumns(tableColumns(magicContext, 'memories'), 'project_path')) return null;
  const found = new Set<string>();
  for (const table of ['memories', 'task_schedule_state', 'dream_runs', 'workspace_members']) {
    if (!hasColumns(tableColumns(magicContext, table), 'project_path')) continue;
    for (const row of magicContext.prepare(`SELECT DISTINCT project_path FROM ${table}`).all()) {
      const stored = stringValue(row.project_path);
      if (stored) found.add(identityOf(stored));
    }
  }
  const index = readProjectIndex(magicContext, openCode, sessions);
  return [...found].sort(compareText).map((identity) => {
    const named = index?.projects.get(identity);
    return {
      identity,
      label: redactSecretText(named?.name ?? (identity.startsWith('git:') ? shortIdentity(identity) : identity)),
      path: named ? redactSecretText(named.path) : null,
    };
  });
};

export const readSessionList = async (paths: Paths, query: SessionQuery = {}, now = () => new Date()): Promise<Sessions> => {
  const offset = query.offset ?? 0;
  const { state, value } = await readBoth(paths, async (magicContext, openCode) => {
    const sessions = readSessions(magicContext, openCode);
    if (!sessions) return null;
    await eventLoopTurn();
    const search = query.search?.trim().toLowerCase();
    const shown = (session: SessionRow) => ({ session, title: redactSecretText(session.title), name: displayName(session) });
    let rows = sessions
      .filter((session) => !session.archived
        && (!query.harness || session.harness === query.harness)
        && (query.project === undefined || session.identity === query.project)
        && (query.subagents || !session.subagent))
      .sort((a, b) => b.updatedAt - a.updatedAt || compareText(b.id, a.id));
    if (search) {
      // Search sees the shown texts only, so it cannot be used to find a hidden credential.
      const matches: SessionRow[] = [];
      for (const [index, session] of rows.entries()) {
        if (index % SEARCH_BATCH === 0) await eventLoopTurn();
        const { title, name } = shown(session);
        if (`${title} ${name} ${session.id}`.toLowerCase().includes(search)) matches.push(session);
      }
      rows = matches;
    }
    const page = rows.slice(offset, offset + SESSION_PAGE).map(shown);
    await eventLoopTurn();
    const budget = answerBudget();
    const listed = page.map(({ session, title, name }) => ({
      id: session.id,
      harness: session.harness,
      title,
      project: session.identity,
      projectName: name,
      lastActivity: session.updatedAt > 0 ? new Date(session.updatedAt).toISOString() : null,
      subagent: session.subagent,
    })).filter(budget.fits);
    const projects = projectChoices(magicContext, openCode, sessions);
    const choices = projects && projects.filter(budget.fits);
    return { total: rows.length, sessions: listed, projects: choices, truncated: budget.truncated };
  });
  return answer(value && value.projects === null ? 'partial' : state, {
    sessions: value?.sessions ?? null,
    total: value?.total ?? null,
    offset,
    hasMore: value ? value.total > offset + SESSION_PAGE : false,
    projects: value?.projects ?? null,
    truncated: value?.truncated ?? false,
  }, now);
};

// ── Detail ──────────────────────────────────────────────────

type Store = (typeof STORES)[number];
type Found = NonNullable<SessionDetail['session']>;

const count = (database: DatabaseSync, sql: string, ...values: string[]): number =>
  finiteNumber(database.prepare(`SELECT COUNT(*) AS count FROM ${sql}`).get(...values)?.count) ?? 0;

const NOTE_COLUMNS = ['id', 'type', 'status', 'content', 'session_id', 'project_path', 'surface_condition', 'created_at', 'updated_at'] as const;
/** The stored fields that a write of a note depends on. A check of a smart note moves only times. */
export const noteVersion = entryVersion('note', ['id', 'type', 'status', 'content', 'session_id', 'project_path', 'surface_condition']);
const notesReadable = (database: DatabaseSync): boolean => hasColumns(tableColumns(database, 'notes'), ...NOTE_COLUMNS);

const META_COLUMNS = {
  counter: 'counter', contextPercentage: 'last_context_percentage', inputTokens: 'last_input_tokens',
  newWorkTokens: 'new_work_tokens', totalInputTokens: 'total_input_tokens', cacheTtl: 'cache_ttl',
  nudgeTokens: 'last_nudge_tokens', nudgeBand: 'last_nudge_band', lastResponseTime: 'last_response_time',
  isSubagent: 'is_subagent', compartmentInProgress: 'compartment_in_progress', memoryBlocks: 'memory_block_count',
  systemPromptHash: 'system_prompt_hash',
} as const;

const readMeta = (database: DatabaseSync, sessionId: string): { readable: boolean; meta: Found['meta'] } => {
  const columns = tableColumns(database, 'session_meta');
  if (!columns.has('session_id')) return { readable: false, meta: null };
  const selected = Object.values(META_COLUMNS).filter((column) => columns.has(column));
  const row = database.prepare(`SELECT ${['session_id', ...selected].join(', ')} FROM session_meta WHERE session_id = ?`).get(sessionId);
  if (!row) return { readable: true, meta: null };
  return {
    readable: true,
    meta: {
      counter: finiteNumber(row.counter),
      contextPercentage: finiteNumber(row.last_context_percentage),
      inputTokens: finiteNumber(row.last_input_tokens),
      newWorkTokens: finiteNumber(row.new_work_tokens),
      totalInputTokens: finiteNumber(row.total_input_tokens),
      cacheTtl: safe(row.cache_ttl),
      nudgeTokens: finiteNumber(row.last_nudge_tokens),
      nudgeBand: safe(row.last_nudge_band),
      lastResponseTime: timestamp(row.last_response_time),
      isSubagent: flag(row.is_subagent),
      compartmentInProgress: flag(row.compartment_in_progress),
      memoryBlocks: finiteNumber(row.memory_block_count),
      systemPromptHash: safe(row.system_prompt_hash),
    },
  };
};

/** Bytes of the first `<tag>…</tag>` of a stored prompt block. The text itself is not kept. */
const blockBytes = (value: SQLOutputValue | undefined, tag: string): number | null => {
  if (!(value instanceof Uint8Array) || !isUtf8(value)) return null;
  const bytes = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  const start = bytes.indexOf(`<${tag}>`);
  const close = `</${tag}>`;
  const end = start < 0 ? -1 : bytes.indexOf(close, start);
  return end < 0 ? null : end + close.length - start;
};

const estimateTokens = (characters: number): number => Math.floor((characters + 3) / 4);

const readTokens = (database: DatabaseSync, sessionId: string): { readable: boolean; tokens: Found['tokens'] } => {
  if (!hasColumns(tableColumns(database, 'session_meta'), 'session_id', 'last_input_tokens', 'system_prompt_tokens',
    'memory_block_cache', 'memory_block_count', 'cached_m0_bytes', 'cached_m1_bytes')
    || !hasColumns(tableColumns(database, 'compartments'), 'session_id', 'title', 'content')
    || !tableColumns(database, 'session_facts').has('session_id')) return { readable: false, tokens: null };
  const row = database.prepare(`SELECT last_input_tokens AS input, system_prompt_tokens AS system, memory_block_count AS memories,
      LENGTH(CAST(memory_block_cache AS BLOB)) AS memory_bytes, cached_m0_bytes AS m0, cached_m1_bytes AS m1
    FROM session_meta WHERE session_id = ?`).get(sessionId);
  const totalInput = finiteNumber(row?.input) ?? 0;
  if (!row || totalInput === 0) return { readable: true, tokens: null };
  const history = blockBytes(row.m0, 'session-history');
  const added = blockBytes(row.m1, 'new-compartments');
  const compartments = history === null
    ? estimateTokens(finiteNumber(database.prepare('SELECT COALESCE(SUM(LENGTH(title) + LENGTH(content) + ?), 0) AS size FROM compartments WHERE session_id = ?')
      .get(HEADING_CHARACTERS, sessionId)?.size) ?? 0)
    : estimateTokens(history) + (added === null ? 0 : estimateTokens(added));
  const systemPrompt = finiteNumber(row.system) ?? 0;
  const memories = estimateTokens(finiteNumber(row.memory_bytes) ?? 0);
  return {
    readable: true,
    tokens: {
      totalInput,
      systemPrompt,
      compartments,
      // The dashboard does not estimate facts.
      facts: 0,
      memories,
      conversation: Math.max(0, totalInput - systemPrompt - compartments - memories),
      compartmentCount: count(database, 'compartments WHERE session_id = ?', sessionId),
      factCount: count(database, 'session_facts WHERE session_id = ?', sessionId),
      memoryCount: finiteNumber(row.memories) ?? 0,
    },
  };
};

const readHistorian = (database: DatabaseSync, sessionId: string) => {
  if (!hasColumns(tableColumns(database, 'subagent_invocations'), 'id', 'session_id', 'subagent', 'task', 'provider_id', 'model_id',
    'started_at', 'ended_at', 'status', 'input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens', 'error',
    'parent_invocation_id')) return null;
  const rows = database.prepare(`SELECT id, subagent, task, provider_id, model_id, started_at, ended_at, status, input_tokens,
      output_tokens, cache_read_tokens, cache_write_tokens, error, parent_invocation_id
    FROM subagent_invocations WHERE session_id = ? AND subagent IN ('historian', 'historian_editor', 'recomp')
    ORDER BY started_at DESC, id LIMIT ?`).all(sessionId, HISTORIAN_ROWS + 1);
  const budget = answerBudget();
  const historian: NonNullable<Found['historian']> = [];
  for (const row of rows.slice(0, HISTORIAN_ROWS)) {
    const error = safe(row.error, ERROR_CHARACTERS);
    const run = {
      id: finiteNumber(row.id) ?? 0,
      parent: finiteNumber(row.parent_invocation_id),
      subagent: safe(row.subagent) ?? '',
      task: safe(row.task),
      provider: safe(row.provider_id),
      model: safe(row.model_id),
      startedAt: timestamp(row.started_at),
      endedAt: timestamp(row.ended_at),
      status: safe(row.status) ?? '',
      input: finiteNumber(row.input_tokens) ?? 0,
      output: finiteNumber(row.output_tokens) ?? 0,
      cacheRead: finiteNumber(row.cache_read_tokens) ?? 0,
      cacheWrite: finiteNumber(row.cache_write_tokens) ?? 0,
      error,
    };
    if (!budget.fits(run)) break;
    historian.push(run);
  }
  const overhead = database.prepare(`SELECT subagent, COUNT(*) AS invocations, SUM(input_tokens) AS input, SUM(output_tokens) AS output,
      SUM(cache_read_tokens) AS read, SUM(cache_write_tokens) AS write
    FROM subagent_invocations WHERE session_id = ? GROUP BY subagent ORDER BY subagent`).all(sessionId).map((row) => ({
    subagent: safe(row.subagent) ?? '',
    invocations: finiteNumber(row.invocations) ?? 0,
    input: finiteNumber(row.input) ?? 0,
    output: finiteNumber(row.output) ?? 0,
    cacheRead: finiteNumber(row.read) ?? 0,
    cacheWrite: finiteNumber(row.write) ?? 0,
  }));
  return { historian, historianTruncated: rows.length > historian.length, overhead };
};

/** Assistant messages with token figures. They are counted in batches, because each one is parsed. */
const countRequests = async (openCode: DatabaseSync, store: Store, sessionId: string): Promise<number> => {
  const v2 = store.harness === 'opencode2';
  const predicate = v2
    ? "type = 'assistant' AND json_extract(data, '$.tokens') IS NOT NULL"
    : "json_extract(data, '$.role') = 'assistant' AND COALESCE(CAST(json_extract(data, '$.tokens.total') AS INTEGER), 0) > 0";
  // All of them: filtering here would read every row in one statement instead of only the index.
  const ids = openCode.prepare(`SELECT id FROM ${store.messages} WHERE session_id = ?`).all(sessionId).map((row) => stringValue(row.id));
  let total = 0;
  for (let from = 0; from < ids.length; from += COUNT_BATCH) {
    await eventLoopTurn();
    total += count(openCode, `${store.messages} WHERE id IN (SELECT value FROM json_each(?)) AND ${predicate}`,
      JSON.stringify(ids.slice(from, from + COUNT_BATCH)));
  }
  return total;
};

const detailOf = async (magicContext: DatabaseSync, openCode: DatabaseSync, store: Store, session: SessionRow): Promise<Found> => {
  const unavailable: string[] = [];
  const need = <T>(part: string, readable: boolean, read: () => T): T | null => {
    if (readable) return read();
    unavailable.push(part);
    return null;
  };
  const columns = (table: string) => tableColumns(magicContext, table);
  const id = session.id;
  const { readable: metaReadable, meta } = readMeta(magicContext, id);
  if (!metaReadable) unavailable.push('meta');
  const historianRuns = need('historianRuns', columns('historian_runs').has('session_id'),
    () => count(magicContext, 'historian_runs WHERE session_id = ?', id));
  const compartmentCount = need('compartments', columns('compartments').has('session_id'),
    () => count(magicContext, 'compartments WHERE session_id = ?', id));
  const factCount = need('facts', columns('session_facts').has('session_id'),
    () => count(magicContext, 'session_facts WHERE session_id = ?', id));
  const notes = need('notes', notesReadable(magicContext), () => ({
    session: count(magicContext, "notes WHERE session_id = ? AND type = 'session' AND status = 'active'", id),
    smart: session.identity ? storedPaths(magicContext, 'notes', session.identity).reduce((sum, stored) =>
      sum + count(magicContext, "notes WHERE project_path = ? AND type = 'smart' AND status != 'dismissed'", stored), 0) : 0,
  }));
  const invocations = readHistorian(magicContext, id);
  if (!invocations) unavailable.push('historian');
  const { readable: tokensReadable, tokens } = readTokens(magicContext, id);
  if (!tokensReadable) unavailable.push('tokens');
  const messages = tableColumns(openCode, store.messages);
  const messagesReadable = hasColumns(messages, 'session_id', 'data', ...store.harness === 'opencode2' ? ['type'] : []);
  if (!messagesReadable) unavailable.push('messages');
  const cacheEventsCount = messagesReadable ? await countRequests(openCode, store, id) : null;
  const directory = session.directory || session.worktree;
  return {
    id,
    harness: session.harness,
    title: redactSecretText(session.title),
    project: session.identity,
    projectName: displayName(session),
    path: directory ? redactSecretText(directory) : null,
    messagesCount: messagesReadable ? count(openCode, `${store.messages} WHERE session_id = ?`, id) : null,
    cacheEventsCount,
    historianRuns,
    compartmentCount,
    factCount,
    noteCount: notes?.session ?? null,
    smartNoteCount: notes?.smart ?? null,
    meta,
    tokens,
    historian: invocations?.historian ?? null,
    historianTruncated: invocations?.historianTruncated ?? false,
    overhead: invocations?.overhead ?? null,
    unavailable,
  };
};

export const readSessionDetail = async (paths: Paths, sessionId: string, now = () => new Date()): Promise<SessionDetail> => {
  const { state, value } = await readBoth(paths, async (magicContext, openCode) => {
    const sessions = readSessions(magicContext, openCode);
    if (!sessions) return null;
    const session = sessions.find((candidate) => candidate.id === sessionId);
    if (!session) return { session: null };
    await eventLoopTurn();
    return { session: await detailOf(magicContext, openCode, STORES.find((store) => store.harness === session.harness)!, session) };
  });
  return answer(value?.session?.unavailable.length ? 'partial' : state, { session: value?.session ?? null }, now);
};

// ── Compartments, facts, notes ──────────────────────────────

/** A page of 100 entries. Null: this database cannot answer. */
const pageOf = async <Row, Entry>(rows: Row[] | null, entry: (row: Row) => Entry) => {
  if (!rows) return null;
  const budget = answerBudget();
  const items: Entry[] = [];
  for (const [index, row] of rows.slice(0, RECORD_PAGE).entries()) {
    if (index % ENTRY_BATCH === 0) await eventLoopTurn();
    const value = entry(row);
    if (!budget.fits(value)) break;
    items.push(value);
  }
  return { items, hasMore: rows.length > items.length, truncated: budget.truncated };
};

const envelopeOf = (page: { hasMore: boolean; truncated: boolean } | null, offset: number) =>
  ({ offset, hasMore: page?.hasMore ?? false, truncated: page?.truncated ?? false });

const boundaryTimes = async (openCodeDatabase: string, sessionId: string, ids: string[]): Promise<Map<string, number>> => {
  const { value } = await readFrom(openCodeDatabase, (openCode) => {
    for (const store of STORES) {
      if (!hasColumns(tableColumns(openCode, store.sessions), 'id') || !openCode.prepare(`SELECT 1 FROM ${store.sessions} WHERE id = ?`).get(sessionId)) continue;
      if (!hasColumns(tableColumns(openCode, store.messages), 'id', 'time_created')) return null;
      return new Map(openCode.prepare(`SELECT id, time_created AS time FROM ${store.messages} WHERE id IN (SELECT value FROM json_each(?))`)
        .all(JSON.stringify(ids)).map((row) => [stringValue(row.id) ?? '', finiteNumber(row.time) ?? 0]));
    }
    return null;
  });
  return value ?? new Map();
};

export const readCompartments = async (paths: Paths, sessionId: string, offset = 0, now = () => new Date()): Promise<Compartments> => {
  const { state, value } = await readFrom(paths.magicContextDatabase, (magicContext) => {
    const columns = tableColumns(magicContext, 'compartments');
    if (!hasColumns(columns, 'id', 'session_id', 'sequence', 'title', 'content')) return null;
    const optional = ['start_message', 'end_message', 'start_message_id', 'end_message_id', 'created_at', 'importance',
      'episode_type', 'p1', 'p2', 'p3', 'p4', 'legacy'];
    return magicContext.prepare(`SELECT id, sequence, title, content, ${optional.map((name) => columns.has(name) ? name : `NULL AS ${name}`).join(', ')}
      FROM compartments WHERE session_id = ? ORDER BY sequence DESC, id DESC LIMIT ? OFFSET ?`).all(sessionId, RECORD_PAGE + 1, offset);
  });
  const boundaries = (value ?? []).flatMap((row) => [stringValue(row.start_message_id), stringValue(row.end_message_id)])
    .filter((id): id is string => id !== null);
  const times = boundaries.length ? await boundaryTimes(paths.openCodeDatabase, sessionId, boundaries) : new Map<string, number>();
  const page = await pageOf(value, (row) => {
    const parts = [row.title, row.content, row.p1, row.p2, row.p3, row.p4].map((text) => clipped(text));
    const [title, content, p1, p2, p3, p4] = parts.map((part) => part.text) as (string | null)[];
    const startMessageId = stringValue(row.start_message_id);
    const endMessageId = stringValue(row.end_message_id);
    return {
      id: finiteNumber(row.id) ?? 0,
      sequence: finiteNumber(row.sequence) ?? 0,
      startMessage: finiteNumber(row.start_message),
      endMessage: finiteNumber(row.end_message),
      startMessageId,
      endMessageId,
      startTime: timestamp(times.get(startMessageId ?? '') ?? null),
      endTime: timestamp(times.get(endMessageId ?? '') ?? null),
      title: title ?? '',
      content: content ?? '',
      p1: p1 ?? null,
      p2: p2 ?? null,
      p3: p3 ?? null,
      p4: p4 ?? null,
      importance: finiteNumber(row.importance) ?? 50,
      episodeType: safe(row.episode_type),
      legacy: (finiteNumber(row.legacy) ?? 0) !== 0,
      createdAt: timestamp(row.created_at),
      cut: parts.some((part) => part.cut),
    };
  });
  return answer(state, { compartments: page?.items ?? null, ...envelopeOf(page, offset) }, now);
};

export const readSessionFacts = async (paths: Pick<Paths, 'magicContextDatabase'>, sessionId: string, offset = 0, now = () => new Date()): Promise<SessionFacts> => {
  const { state, value } = await readFrom(paths.magicContextDatabase, (magicContext) =>
    hasColumns(tableColumns(magicContext, 'session_facts'), 'id', 'session_id', 'category', 'content', 'created_at', 'updated_at')
      ? magicContext.prepare(`SELECT id, category, content, created_at, updated_at FROM session_facts WHERE session_id = ?
          ORDER BY category, created_at DESC, id LIMIT ? OFFSET ?`).all(sessionId, RECORD_PAGE + 1, offset)
      : null);
  const page = await pageOf(value, (row) => {
    const content = clipped(row.content);
    return {
      id: finiteNumber(row.id) ?? 0,
      category: safe(row.category) ?? '',
      content: content.text ?? '',
      createdAt: timestamp(row.created_at),
      updatedAt: timestamp(row.updated_at),
      cut: content.cut,
    };
  });
  return answer(state, { facts: page?.items ?? null, ...envelopeOf(page, offset) }, now);
};

/** The session's own active notes, or with `smart` the smart notes of its project. */
export const readSessionNotes = async (paths: Paths, sessionId: string, options: { smart?: boolean; offset?: number } = {}, now = () => new Date()): Promise<SessionNotes> => {
  const offset = options.offset ?? 0;
  const select = (magicContext: DatabaseSync, where: string, values: string[], order: 'ASC' | 'DESC') => {
    const columns = tableColumns(magicContext, 'notes');
    const late = ['last_checked_at', 'ready_at', 'ready_reason'].map((name) => columns.has(name) ? name : `NULL AS ${name}`);
    return magicContext.prepare(`SELECT id, type, status, content, session_id, project_path, surface_condition, created_at, updated_at, ${late.join(', ')}
      FROM notes WHERE ${where} ORDER BY created_at ${order}, id LIMIT ? OFFSET ?`).all(...values, RECORD_PAGE + 1, offset);
  };
  const { state, value } = options.smart
    ? await readBoth(paths, (magicContext, openCode) => {
      const sessions = notesReadable(magicContext) ? readSessions(magicContext, openCode) : null;
      if (!sessions) return null;
      const identity = sessions.find((session) => session.id === sessionId)?.identity;
      const stored = identity ? storedPaths(magicContext, 'notes', identity) : [];
      return stored.length ? select(magicContext,
        `project_path IN (${stored.map(() => '?').join(', ')}) AND type = 'smart' AND status != 'dismissed'`, stored, 'ASC') : [];
    })
    : await readFrom(paths.magicContextDatabase, (magicContext) => notesReadable(magicContext)
      ? select(magicContext, "session_id = ? AND type = 'session' AND status = 'active'", [sessionId], 'DESC')
      : null);
  const page = await pageOf(value, (row) => {
    const content = clipped(row.content);
    const surfaceCondition = safe(row.surface_condition);
    const readyReason = safe(row.ready_reason);
    return {
      id: finiteNumber(row.id) ?? 0,
      type: safe(row.type) ?? '',
      status: safe(row.status) ?? '',
      content: content.text ?? '',
      surfaceCondition,
      createdAt: timestamp(row.created_at),
      updatedAt: timestamp(row.updated_at),
      lastCheckedAt: timestamp(row.last_checked_at),
      readyAt: timestamp(row.ready_at),
      readyReason,
      cut: content.cut,
      version: noteVersion.of(row),
      editable: !content.cut && redactSecretText(stringValue(row.content) ?? '') === (stringValue(row.content) ?? ''),
    };
  });
  return answer(state, { notes: page?.items ?? null, ...envelopeOf(page, offset) }, now);
};

// ── Routes ──────────────────────────────────────────────────

const isSessionId = (value: string): boolean => /^[A-Za-z0-9_-]{1,128}$/.test(value);
const isOffset = (value: string): boolean => /^\d{1,7}$/.test(value);
const isOn = (value: string): boolean => value === '1';
const paged = { session: isSessionId, offset: isOffset };

/** Route entries in the shape of `dashboard-routes.ts`. */
export const sessionRoutes = {
  '/dashboard/sessions': {
    params: {
      harness: (value: string) => STORES.some((store) => store.harness === value),
      project: isProjectId,
      search: (value: string) => value.length <= 200,
      subagents: isOn,
      offset: isOffset,
    },
    read: (config: ServiceConfig, query: Record<string, string>) => readSessionList(config.paths, {
      harness: query.harness, project: query.project, search: query.search, subagents: query.subagents === '1', offset: Number(query.offset ?? 0),
    }),
  },
  '/dashboard/sessions/detail': {
    params: { session: isSessionId },
    required: ['session'],
    read: (config: ServiceConfig, query: Record<string, string>) => readSessionDetail(config.paths, query.session!),
  },
  '/dashboard/sessions/compartments': {
    params: paged,
    required: ['session'],
    read: (config: ServiceConfig, query: Record<string, string>) => readCompartments(config.paths, query.session!, Number(query.offset ?? 0)),
  },
  '/dashboard/sessions/facts': {
    params: paged,
    required: ['session'],
    read: (config: ServiceConfig, query: Record<string, string>) => readSessionFacts(config.paths, query.session!, Number(query.offset ?? 0)),
  },
  '/dashboard/sessions/notes': {
    params: { ...paged, smart: isOn },
    required: ['session'],
    read: (config: ServiceConfig, query: Record<string, string>) =>
      readSessionNotes(config.paths, query.session!, { smart: query.smart === '1', offset: Number(query.offset ?? 0) }),
  },
};
