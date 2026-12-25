// MIT License, Copyright (c) 2025 Ufuk Altinok, for the ported rules. See THIRD_PARTY_NOTICES.md.
// The Cache view: recent OpenCode sessions and the cache health of their model requests. The rules
// follow the Magic Context dashboard v0.21.7 (src-tauri/src/db.rs). From message rows only IDs,
// times, and token, model and finish fields are read.
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import { cardSummary, prompt } from '../dashboard-cache-model.js';
import type { CacheEvent, CacheEvents, CacheSessions, ReadState, Severity } from '../dashboard-shared.js';
import { hasColumns, readBothKept } from './dashboard-db.js';
import { STORES, type Harness } from './dashboard-sessions.js';
import { finiteNumber, stringValue, tableColumns, type DataPaths } from './diagnostics.js';
import { redactSecretText } from './redaction.js';

type CachePaths = Pick<DataPaths, 'magicContextDatabase' | 'openCodeDatabase'>;
type Store = (typeof STORES)[number];
type Decision = { decision: string; reason: string | null; emergency: boolean };

const LISTED_SESSIONS = 10;
/** A smaller prompt by this many tokens means that Magic Context reclaimed context. */
const DROP_TOKENS = 15_000;

const readableStores = (openCode: DatabaseSync): Array<Store & { sessionColumns: Set<string>; messageColumns: Set<string> }> => STORES
  .map((store) => ({ ...store, sessionColumns: tableColumns(openCode, store.sessions), messageColumns: tableColumns(openCode, store.messages) }))
  .filter((store) => hasColumns(store.sessionColumns, 'id', 'time_updated')
    && hasColumns(store.messageColumns, 'id', 'session_id', 'time_created', 'data', ...store.harness === 'opencode2' ? ['type', 'seq'] : []));

type ReadableStore = ReturnType<typeof readableStores>[number];

/** Which rows of the message table are model requests with token counts. */
const requests = (store: Store): string => store.harness === 'opencode2'
  ? "type = 'assistant' AND json_extract(data, '$.tokens') IS NOT NULL"
  : "json_extract(data, '$.role') = 'assistant' AND COALESCE(CAST(json_extract(data, '$.tokens.total') AS INTEGER), 0) > 0";

const firstRequest = (openCode: DatabaseSync, store: Store, sessionId: string): number | null => finiteNumber(openCode.prepare(
  `SELECT time_created FROM ${store.messages} WHERE session_id = ? AND ${requests(store)} ORDER BY ${store.harness === 'opencode2' ? 'seq' : 'time_created'} LIMIT 1`,
).get(sessionId)?.time_created);

/** Rows of this harness win. Without any, rows of the other OpenCode harness apply. */
const ofHarness = <T extends Record<string, unknown>>(rows: T[], harness: string): T[] => {
  const exact = rows.filter((row) => row.harness === harness);
  return exact.length ? exact : rows.filter((row) => row.harness === 'opencode' || row.harness === 'opencode2');
};

const attribution = (magicContext: DatabaseSync, harness: string, sessionId: string) => {
  const columns = tableColumns(magicContext, 'transform_decisions');
  const readable = hasColumns(columns, 'session_id', 'harness', 'message_id', 'decision', 'materialize_reason', 'emergency');
  const decisions = new Map<string, Decision>();
  if (readable) {
    const rows = magicContext.prepare('SELECT harness, message_id, decision, materialize_reason, emergency FROM transform_decisions WHERE session_id = ?').all(sessionId);
    for (const row of ofHarness(rows, harness)) {
      decisions.set(stringValue(row.message_id) ?? '', {
        decision: stringValue(row.decision) ?? '',
        reason: stringValue(row.materialize_reason),
        emergency: Boolean(finiteNumber(row.emergency)),
      });
    }
  }
  const meta = tableColumns(magicContext, 'session_meta');
  let limit = 0;
  let failed = false;
  if (hasColumns(meta, 'session_id', 'harness', 'last_usage_context_limit')) {
    const rows = magicContext.prepare('SELECT harness, last_usage_context_limit AS context_limit FROM session_meta WHERE session_id = ? AND last_usage_context_limit > 0').all(sessionId);
    limit = finiteNumber(ofHarness(rows, harness)[0]?.context_limit) ?? 0;
  }
  if (hasColumns(meta, 'session_id', 'harness', 'last_transform_error')) {
    // Only whether an error was recorded. Its text is never read.
    const rows = magicContext.prepare("SELECT harness FROM session_meta WHERE session_id = ? AND TRIM(COALESCE(last_transform_error, '')) != ''").all(sessionId);
    failed = ofHarness(rows, harness).length > 0;
  }
  let ttl: string | null = null;
  if (hasColumns(meta, 'session_id', 'harness', 'cache_ttl')) {
    const rows = magicContext.prepare('SELECT harness, cache_ttl FROM session_meta WHERE session_id = ? AND cache_ttl IS NOT NULL').all(sessionId);
    ttl = stringValue(ofHarness(rows, harness)[0]?.cache_ttl);
  }
  return { decisions, limit, failed, ttl, complete: readable };
};

/** Every reason that Magic Context records when it rebuilds the prompt. */
const REBUILD_REASONS = new Set(['system_hash', 'model_change', 'project_memory_epoch', 'ttl_idle', 'explicit_flush', 'user_flush',
  'fit_retry', 'pending_materialization', 'variant_change', 'recomp', 'boundary_repair', 'host_history_change', 'thinking_hold',
  'mutation_drift', 'max_mutation_id', 'first_render', 'pressure_refold', 'upgrade_state', 'cached_m1_missing', 'project_change',
  'compartment_render_epoch', 'm1_delta', 'ttl_expiry', 'epoch_change', 'coverage_fold', 'profile_transition', 'host_compaction',
  'tag_identity_repair', 'latest_turn_thinking_removed']);
/** Written when the host stops replaying its last good request. `first_changed=` names the first block that differs. */
const FROZEN_RELEASE = 'lkg_frozen_release:';

/** Not every recorded pass changed what the provider was sent, so not every one can explain a cache loss. */
const changedPrompt = ({ decision, reason }: Decision): boolean => {
  if (decision === 'execute') return true;
  if (reason === null) return false;
  if (reason.startsWith(FROZEN_RELEASE)) return !reason.slice(FROZEN_RELEASE.length).split(';').includes('first_changed=none');
  return REBUILD_REASONS.has(reason);
};

const decisionCause = (decision: Decision | undefined): string | null => {
  if (!decision) return null;
  if (decision.decision === 'error') return 'transform_failed';
  if (decision.emergency) return 'pressure_refold';
  if (!changedPrompt(decision)) return null;
  if (decision.reason !== null) return redactSecretText(decision.reason);
  return decision.decision === 'execute' ? 'execute' : null;
};

const MINUTE = 60_000;
const TTL_UNIT: Record<string, number> = { '': 1, s: 1_000, m: MINUTE, h: 60 * MINUTE };

type Lifetime = { shortest: number; longest: number };

/** How long the cached prompt lasts: what Magic Context recorded for the session, else what the provider documents. */
const cacheLifetime = (recorded: string | null, provider: string | null): Lifetime | null => {
  const [, amount, unit = ''] = /^(\d+)(s|m|h)?$/.exec(recorded?.trim() ?? '') ?? [];
  const ms = Number(amount ?? 0) * TTL_UNIT[unit]!;
  // `never` and other words are no duration.
  if (ms > 0) return { shortest: ms, longest: ms };
  return provider === 'anthropic' ? { shortest: 5 * MINUTE, longest: 60 * MINUTE } : null;
};

/** A loss on the provider's side, for a request that Magic Context recorded no change to. */
const providerLoss = (previous: CacheEvent, event: CacheEvent, lifetime: Lifetime | null, writesReported: boolean): { cause: string; idle?: number } | null => {
  if (!lifetime) return null;
  const gap = event.time - previous.time;
  if (gap > lifetime.longest) return { cause: 'cache_expired', idle: Math.floor(gap / MINUTE) };
  // The least the next request reads of an unchanged prompt. With cache writes, its uncached input counts as well.
  const floor = prompt(previous) - Math.max(64, previous.input);
  const comparable = event.read + (writesReported ? event.input : 0);
  const missed = gap >= 0 && gap < lifetime.shortest && previous.read > 0 && comparable < floor && prompt(event) >= floor;
  return missed ? { cause: 'provider_miss' } : null;
};

/** What one message row tells about one model request. */
type Request = Pick<CacheEvent, 'id' | 'time' | 'input' | 'read' | 'write' | 'provider' | 'model'> & { finish: string | null; parent: string | null };

const requestColumns = (store: Store): string => {
  const v2 = store.harness === 'opencode2';
  return `id, time_created AS time,
    CAST(json_extract(data, '$.tokens.input') AS INTEGER) AS input,
    CAST(json_extract(data, '$.tokens.cache.read') AS INTEGER) AS read,
    CAST(json_extract(data, '$.tokens.cache.write') AS INTEGER) AS write,
    ${v2 ? 'NULL' : "CAST(json_extract(data, '$.finish') AS TEXT)"} AS finish,
    ${v2 ? 'NULL' : "CAST(json_extract(data, '$.parentID') AS TEXT)"} AS parent,
    CAST(COALESCE(json_extract(data, '$.providerID'), json_extract(data, '$.model.providerID')) AS TEXT) AS provider,
    CAST(COALESCE(json_extract(data, '$.modelID'), json_extract(data, '$.model.id')) AS TEXT) AS model`;
};

const toRequest = (row: Record<string, SQLOutputValue>): Request => ({
  id: stringValue(row.id) ?? '',
  time: finiteNumber(row.time) ?? 0,
  input: finiteNumber(row.input) ?? 0,
  read: finiteNumber(row.read) ?? 0,
  write: finiteNumber(row.write) ?? 0,
  finish: stringValue(row.finish),
  parent: stringValue(row.parent),
  provider: stringValue(row.provider),
  model: stringValue(row.model),
});

/** A message as last read. `request` is null while the message is no model request. */
type KeptRow = { updated: number | null; request: Request | null };

// The messages of the windows read last, so that a read parses only the rows that changed.
const keptRows = new Map<string, Map<SQLOutputValue, KeptRow>>();
const WINDOWS_KEPT = 32;

/** The newest `window` model requests of a session, oldest first. */
const newestRequests = (openCode: DatabaseSync, path: string, store: ReadableStore, sessionId: string, window: number): Request[] => {
  if (!store.messageColumns.has('time_updated')) {
    return openCode.prepare(`SELECT ${requestColumns(store)} FROM ${store.messages} WHERE session_id = ? AND ${requests(store)} ORDER BY time_created DESC LIMIT ?`)
      .all(sessionId, window).map(toRequest).reverse();
  }
  const key = JSON.stringify([path, store.harness, sessionId, window]);
  let kept = keptRows.get(key);
  // Which messages there are, without reading their data.
  const newest = openCode.prepare(`SELECT id, time_updated AS updated FROM ${store.messages} WHERE session_id = ?${
    store.harness === 'opencode2' ? " AND type = 'assistant'" : ''} ORDER BY time_created DESC LIMIT ?`);
  const fetch = openCode.prepare(`SELECT ${requestColumns(store)} FROM ${store.messages} WHERE id IN (SELECT value FROM json_each(?)) AND ${requests(store)}`);
  // Some messages are no requests, so ask for more of them than the window holds.
  for (let asked = window + 64; ; asked *= 2) {
    const messages = newest.all(sessionId, asked);
    const changed = messages.filter((message) => {
      const before = kept?.get(message.id!);
      return !before || before.updated === null || before.updated !== finiteNumber(message.updated);
    }).map((message) => message.id!);
    const fetched = new Map(changed.length ? fetch.all(JSON.stringify(changed)).map((row) => [row.id!, toRequest(row)]) : []);
    const reread = new Set(changed);
    kept = new Map(messages.map((message) => [message.id!, reread.has(message.id!)
      ? { updated: finiteNumber(message.updated), request: fetched.get(message.id!) ?? null }
      : kept!.get(message.id!)!]));
    const found = [...kept.values()].flatMap(({ request }) => request ? [request] : []);
    if (found.length >= window || messages.length < asked) {
      keptRows.delete(key);
      keptRows.set(key, kept);
      // A map keeps its insertion order, so the first key was read longest ago.
      if (keptRows.size > WINDOWS_KEPT) keptRows.delete(keptRows.keys().next().value!);
      return found.slice(0, window).reverse();
    }
  }
};

/** The newest `window` requests of a session, oldest first, each graded against the one before it. */
const sessionEvents = (magicContext: DatabaseSync, openCode: DatabaseSync, path: string, store: ReadableStore, sessionId: string, window: number): { events: CacheEvent[]; complete: boolean } => {
  const rows = newestRequests(openCode, path, store, sessionId, window);
  const { decisions, limit, failed, ttl, complete } = attribution(magicContext, store.harness, sessionId);
  const first = firstRequest(openCode, store, sessionId);
  const events: CacheEvent[] = rows.map(({ finish: _finish, parent: _parent, provider, model, ...counts }) => ({
    ...counts,
    hit: 0,
    severity: 'stable',
    cause: null,
    turn: '',
    limit: 0,
    estimated: false,
    drop: false,
    provider,
    model,
  }));
  // A session without a single cache read reports no cache figures, so nothing can be graded.
  const reportsCache = events.some((event) => event.read > 0);
  const writesReported = events.some((event) => event.write > 0);
  const largest = events.reduce((most, event) => Math.max(most, event.input + event.read + event.write), 0);
  let turn = '';
  let continues = false;
  events.forEach((event, index) => {
    const row = rows[index]!;
    const previous = events[index - 1];
    const promptTokens = event.input + event.read + event.write;
    // OpenCode 1 records the user message of each step. Without it, a step that follows a tool call
    // continues the turn. The dashboard reads neither from OpenCode 2, so each step is a turn there.
    turn = row.parent ?? (continues && turn ? turn : event.id);
    continues = ['tool-calls', 'toolUse', 'tool_use'].includes(row.finish ?? '');
    event.turn = turn;
    event.limit = limit || largest;
    event.estimated = !limit && largest > 0;
    event.hit = promptTokens > 0 ? event.read / promptTokens : 0;
    const decided = decisionCause(decisions.get(event.id));
    let severity: Severity = 'stable';
    let cause: string | null = null;
    if (!reportsCache) {
      severity = 'unknown';
    } else if (!previous) {
      if (first !== null && event.time <= first) [severity, cause] = ['info', 'first_message'];
    } else if (previous.read > 0) {
      // The next request should read what was read before plus what was added to the cache.
      const expected = previous.read + (previous.write > 0 ? previous.write : previous.input);
      const retained = event.read === 0 ? 0 : event.read / expected;
      event.hit = retained;
      severity = event.read === 0 ? 'full_bust' : retained >= 0.95 ? 'stable' : retained >= 0.80 ? 'warning' : 'bust';
      if (severity === 'bust' || severity === 'full_bust') {
        // What Magic Context recorded comes first. The provider's side only fills the gap it leaves.
        const recorded = decided ?? (failed ? 'transform_failed' : null);
        const lost = recorded === null ? providerLoss(previous, event, cacheLifetime(ttl, event.provider), writesReported) : null;
        cause = recorded ?? lost?.cause ?? 'unattributed';
        if (lost?.idle !== undefined) event.idle = lost.idle;
      } else if (severity === 'warning') cause = decided;
    }
    event.drop = Boolean(previous) && previous!.input + previous!.read + previous!.write - promptTokens >= DROP_TOKENS;
    if (event.drop) cause ??= decided;
    event.severity = severity;
    event.cause = cause;
  });
  return { events, complete };
};

const answer = <T extends object>(state: ReadState, data: T, now: () => Date) =>
  ({ schemaVersion: 1 as const, observedAt: now().toISOString(), state, ...data });

export const readCacheEvents = async (paths: CachePaths, sessionId: string, window: number, now = () => new Date()): Promise<CacheEvents> => {
  const { state, value } = await readBothKept(paths, (magicContext, openCode) => {
    const stores = readableStores(openCode);
    if (!stores.length) return null;
    const store = stores.find((candidate) => openCode.prepare(`SELECT 1 FROM ${candidate.sessions} WHERE id = ?`).get(sessionId));
    return store ? sessionEvents(magicContext, openCode, paths.openCodeDatabase, store, sessionId, window) : { events: [], complete: true };
  });
  return answer(value && !value.complete ? 'partial' : state, { session: sessionId, events: value?.events ?? [] }, now);
};

type Candidate = { store: ReadableStore; id: string; title: string; activity: number; subagent: boolean };

/** After this time the newest message of every session is looked up again, in milliseconds. */
const ALL_SESSIONS_EVERY = 10_000;

/** The change time of the newest message of each OpenCode 2 session, as last looked up. */
type Newest = { allReadAt: number; row: number; times: Map<string, number>; listed: string[] };
const newestByDatabase = new Map<string, Newest>();

const lastRow = (openCode: DatabaseSync, store: ReadableStore): number =>
  finiteNumber(openCode.prepare(`SELECT max(rowid) AS last FROM ${store.messages}`).get()?.last) ?? 0;

/**
 * Looking up every session costs most of a list read, and the page asks each second. In between,
 * only the sessions listed last and those with a new message are looked up.
 */
const newestMessages = (openCode: DatabaseSync, path: string, store: ReadableStore, now: number): Newest => {
  const newestOf = (session: string) => `SELECT m.time_updated FROM ${store.messages} m WHERE m.session_id = ${session} ORDER BY m.seq DESC LIMIT 1`;
  const kept = newestByDatabase.get(path);
  const row = lastRow(openCode, store);
  if (!kept || now < kept.allReadAt || now - kept.allReadAt >= ALL_SESSIONS_EVERY) {
    const rows = openCode.prepare(`SELECT s.id AS id, (${newestOf('s.id')}) AS updated FROM ${store.sessions} s`).all();
    const next = { allReadAt: now, row, listed: kept?.listed ?? [], times: new Map(rows.map((found) => [String(found.id), Number(found.updated ?? 0)])) };
    newestByDatabase.set(path, next);
    return next;
  }
  // A new message has a higher row number than those before it.
  const added = openCode.prepare(`SELECT session_id FROM ${store.messages} WHERE rowid > ?`).all(kept.row).map((found) => String(found.session_id));
  const one = openCode.prepare(newestOf('?'));
  for (const id of new Set([...kept.listed, ...added])) kept.times.set(id, Number(one.get(id)?.time_updated ?? 0));
  kept.row = row;
  return kept;
};

const candidates = (magicContext: DatabaseSync, openCode: DatabaseSync, newest: (store: ReadableStore) => Newest): Candidate[] | null => {
  const stores = readableStores(openCode);
  if (!stores.length) return null;
  const meta = tableColumns(magicContext, 'session_meta');
  const flagged = new Set(hasColumns(meta, 'session_id', 'harness', 'is_subagent')
    ? magicContext.prepare("SELECT session_id FROM session_meta WHERE harness IN ('opencode', 'opencode2') AND is_subagent != 0").all().map((row) => stringValue(row.session_id))
    : []);
  const owned = new Set<string>();
  const found: Candidate[] = [];
  for (const store of stores) {
    const has = (name: string) => store.sessionColumns.has(name);
    // OpenCode 2 updates its session row only at a new prompt. The newest message follows a running turn.
    const messageTimes = store.harness === 'opencode2' && store.messageColumns.has('time_updated') ? newest(store).times : null;
    const rows = openCode.prepare(`
      SELECT s.id AS id, ${has('title') ? 's.title' : 'NULL'} AS title, ${has('parent_id') ? 's.parent_id' : 'NULL'} AS parent_id,
        ${has('time_archived') ? 's.time_archived' : 'NULL'} AS archived, s.time_updated AS activity
      FROM ${store.sessions} s
    `).all();
    for (const row of rows) {
      const id = stringValue(row.id);
      if (!id || owned.has(id)) continue;
      owned.add(id);
      if (row.archived !== null) continue;
      found.push({
        store,
        id,
        title: stringValue(row.title) ?? '',
        activity: Math.max(finiteNumber(row.activity) ?? 0, messageTimes?.get(id) ?? 0),
        // Most sessions have no parent, and a schema that rejects each empty value is slow here.
        subagent: flagged.has(id) || (row.parent_id !== null && row.parent_id !== ''),
      });
    }
  }
  return found.sort((a, b) => b.activity - a.activity || b.id.localeCompare(a.id));
};

type Card = ReturnType<typeof cardSummary> & { complete: boolean };

// The page asks each second, so the steps of a session are read again only after it moved.
const cards = new Map<string, Card>();
const CARDS_KEPT = 100;

const cardOf = (magicContext: DatabaseSync, openCode: DatabaseSync, paths: CachePaths, candidate: Candidate, window: number): Card => {
  const key = JSON.stringify([paths.openCodeDatabase, candidate.store.harness, candidate.id, candidate.activity, window]);
  let card = cards.get(key);
  if (!card) {
    const loaded = sessionEvents(magicContext, openCode, paths.openCodeDatabase, candidate.store, candidate.id, window);
    card = { ...cardSummary(loaded.events), complete: loaded.complete };
    cards.set(key, card);
    // A map keeps its insertion order, so the first key is the oldest.
    if (cards.size > CARDS_KEPT) cards.delete(cards.keys().next().value!);
  }
  return card;
};

export const readCacheSessions = async (paths: CachePaths, subagents: boolean, window: number, harness: Harness | null = null, now = () => new Date()): Promise<CacheSessions> => {
  const { state, value } = await readBothKept(paths, (magicContext, openCode) => {
    let newest: Newest | undefined;
    const found = candidates(magicContext, openCode, (store) => newest = newestMessages(openCode, paths.openCodeDatabase, store, now().getTime()));
    if (!found) return null;
    const sessions: CacheSessions['sessions'] = [];
    let complete = true;
    for (const candidate of found) {
      if (sessions.length === LISTED_SESSIONS) break;
      if ((harness && candidate.store.harness !== harness) || (candidate.subagent && !subagents) || firstRequest(openCode, candidate.store, candidate.id) === null) continue;
      const { complete: whole, ...summary } = cardOf(magicContext, openCode, paths, candidate, window);
      complete &&= whole;
      sessions.push({
        id: candidate.id,
        harness: candidate.store.harness,
        title: redactSecretText(candidate.title),
        subagent: candidate.subagent,
        // OpenCode stores milliseconds.
        lastActivity: candidate.activity > 0 ? new Date(candidate.activity).toISOString() : null,
        ...summary,
      });
    }
    if (newest) newest.listed = sessions.map((session) => session.id);
    return { sessions, complete };
  });
  return answer(value && !value.complete ? 'partial' : state, { sessions: value?.sessions ?? [] }, now);
};
