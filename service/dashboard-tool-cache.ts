// Claude Code and Codex in the Cache view: their sessions and the cache health of their requests, as
// the Magic Context dashboard v0.21.7 shows them (src-tauri/src/external_cache_sessions.rs, db.rs).
// From their files only IDs, times, the folder name, model, token and finish fields are kept, never
// message text. Magic Context records no causes for these tools, and the dashboard shows none.
import os from 'node:os';
import path from 'node:path';
import { cardSummary } from '../dashboard-cache-model.js';
import type { Tool, ToolEvents, ToolSessions } from '../dashboard-records-shared.js';
import type { CacheEvent, ReadState, Severity } from '../dashboard-shared.js';
import type { ServiceConfig } from './config.js';
import { hasColumns, readFrom } from './dashboard-db.js';
import { compareText } from './dashboard-memories.js';
import { fileState, finiteNumber, tableColumns } from './diagnostics.js';
import { redactSecretText } from './redaction.js';
import { createScanner, SCAN_LIMITS, type Parser, type ScanLimits, type ScanResult } from './tool-scan.js';

const TOOLS: Tool[] = ['claude_code', 'codex'];
const LISTED_SESSIONS = 50;
const WINDOW = 200;
/** Requests kept of one file: the largest window of the view. */
const KEPT_REQUESTS = 1000;
/** A longer text is no ID or name, and hiding credentials in it would take long. */
const LABEL_INPUT = 4_096;
/** The session folders are walked at most this often, as the directory listing of v0.21.7, in milliseconds. */
const LISTING_EVERY = 5_000;
/** A smaller prompt by this many tokens is marked as a drop. */
const DROP_TOKENS = 15_000;

type Request = {
  /** The message ID of Claude Code as it is sent. Codex has none: its ID is the session and the line. */
  id: string | null;
  session: string;
  time: number;
  line: number;
  input: number;
  read: number;
  write: number;
  limit: number;
  model: string | null;
  finish: string;
};

type FileState = {
  /** The file name, which names the session when the content does not. */
  stem: string;
  session: string;
  folder: string;
  requests: Map<string, Request>;
  /** Older requests were left out, so the first kept one is not the first of the session. */
  trimmed: boolean;
  last: number;
};

type Entry = Record<string, unknown>;

const object = (value: unknown): Entry | null => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Entry : null;
const string = (value: unknown): string | null => typeof value === 'string' ? value : null;
const integer = (value: unknown): number => Number.isSafeInteger(value) ? value as number : 0;
const identifier = (value: unknown): string | null => {
  const text = string(value);
  return text !== null && text.length <= LABEL_INPUT ? text : null;
};
/** A name as it is shown. Redacted first, then cut, so that a cut can never leave the start of a credential. */
const label = (value: unknown): string | null => {
  const text = identifier(value);
  return text === null ? null : redactSecretText(text).slice(0, 256);
};
const isSessionId = (value: string): boolean => /^[A-Za-z0-9_-]{1,128}$/.test(value);
const folderName = (value: unknown): string => {
  const directory = string(value);
  return directory ? label(path.basename(directory) || directory) ?? '' : '';
};

const timeOf = (value: unknown): number | null => {
  if (Number.isSafeInteger(value)) return value as number;
  if (typeof value !== 'string') return null;
  if (/^-?\d{1,15}$/.test(value)) return Number(value);
  const time = /^\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/.test(value) ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? null : time;
};

const parsed = (line: Buffer): Entry | null => {
  try {
    return object(JSON.parse(line.toString('utf8')));
  } catch {
    return null;
  }
};

const chronological = (a: Request, b: Request): number => a.time - b.time || a.line - b.line;

const keep = (state: FileState, key: string, request: Request): void => {
  state.requests.set(key, request);
  state.last = Math.max(state.last, request.time);
  if (state.requests.size < KEPT_REQUESTS * 2) return;
  const oldest = [...state.requests].sort((a, b) => chronological(a[1], b[1])).slice(0, state.requests.size - KEPT_REQUESTS);
  for (const [dropped] of oldest) state.requests.delete(dropped);
  state.trimmed = true;
};

const start = (file: string): FileState =>
  ({ stem: path.basename(file, '.jsonl'), session: '', folder: '', requests: new Map(), trimmed: false, last: 0 });

const claudeLine = (state: FileState, line: Buffer, index: number): void => {
  // Most lines are conversation. They are not even parsed.
  if (!line.includes('"usage"')) return;
  const entry = parsed(line);
  if (!entry || entry.type !== 'assistant' || entry.isSidechain === true) return;
  const message = object(entry.message);
  const usage = object(message?.usage);
  if (!message || !usage) return;
  const input = integer(usage.input_tokens);
  const read = integer(usage.cache_read_input_tokens);
  const write = integer(usage.cache_creation_input_tokens);
  if (input + read + write + integer(usage.output_tokens) === 0) return;
  const raw = identifier(message.id) ?? identifier(entry.uuid);
  const session = string(entry.sessionId);
  const time = timeOf(entry.timestamp);
  if (raw === null || session === null || time === null) return;
  // Requests are told apart by the ID in the file, which stays in memory. An ID that cannot be sent as
  // it is gets a number of its own, so that two requests never look like one.
  const id = raw.length <= 256 && redactSecretText(raw) === raw ? raw : state.requests.get(raw)?.id ?? `hidden-request-${index}`;
  if (!state.session && isSessionId(session)) state.session = session;
  state.folder ||= folderName(entry.cwd);
  // One message is written once for each of its blocks. The last line counts.
  keep(state, raw, { id, session: '', time, line: index, input, read, write, limit: 0, model: label(message.model), finish: label(message.stop_reason) ?? '' });
};

const firstString = (source: Entry | null, ...keys: string[]): string | null => {
  for (const key of keys) {
    const value = string(source?.[key]);
    if (value !== null) return value;
  }
  return null;
};

const codexLine = (state: FileState, line: Buffer, index: number): void => {
  if (!line.includes('token_count') && !line.includes('session_meta')) return;
  const entry = parsed(line);
  if (!entry) return;
  const payload = object(entry.payload);
  if (entry.type === 'session_meta') {
    const session = firstString(payload, 'id', 'session_id', 'sessionId') ?? firstString(entry, 'session_id', 'sessionId', 'id');
    state.session = session !== null && isSessionId(session) ? session : '';
    state.folder = folderName(firstString(payload, 'cwd', 'worktree', 'directory') ?? firstString(entry, 'cwd', 'worktree', 'directory'));
    return;
  }
  if (entry.type !== 'event_msg' || payload?.type !== 'token_count') return;
  const info = object(payload.info);
  const usage = object(info?.last_token_usage);
  const time = timeOf(entry.timestamp);
  if (!info || !usage || time === null) return;
  const read = integer(usage.cached_input_tokens);
  // Codex counts the cached tokens as part of the input.
  const input = integer(usage.input_tokens) - read;
  if (Math.max(integer(usage.total_tokens), input + read + integer(usage.output_tokens)) === 0) return;
  keep(state, String(index), { id: null, session: state.session, time, line: index, input, read, write: 0,
    limit: integer(info.model_context_window), model: label(info.model), finish: '' });
};

const PARSERS: Record<Tool, Parser<FileState>> = {
  claude_code: { start, line: claudeLine },
  codex: { start, line: codexLine },
};

type Session = { tool: Tool; id: string; state: FileState };

/** The newest file of each session. */
const sessionsOf = (tool: Tool, result: ScanResult<FileState>): Session[] => {
  const found = new Map<string, Session>();
  for (const { state } of result.files) {
    const id = state.session || (isSessionId(state.stem) ? state.stem : '');
    if (!id || !state.requests.size) continue;
    const known = found.get(id);
    if (!known || state.last > known.state.last) found.set(id, { tool, id, state });
  }
  return [...found.values()];
};

/** The newest `window` requests, oldest first, graded as the dashboard grades a session's timeline. */
const grade = ({ tool, id, state }: Session, window: number): CacheEvent[] => {
  const all = [...state.requests.values()].sort(chronological);
  const requests = all.slice(-window);
  const fromStart = !state.trimmed && all.length <= window;
  const noWrites = tool === 'codex';
  const reportsCache = noWrites || requests.some((request) => request.read > 0);
  let turn = '';
  return requests.map((request, index) => {
    const previous = requests[index - 1];
    const requestId = request.id ?? `${request.session || id}-tc-${request.line}`;
    turn = previous && ['tool-calls', 'toolUse', 'tool_use'].includes(previous.finish) ? turn : requestId;
    const prompt = request.input + request.read + request.write;
    let severity: Severity = 'stable';
    let cause: string | null = null;
    let hit = prompt > 0 ? request.read / prompt : 0;
    if (!reportsCache) {
      severity = 'unknown';
    } else if (!previous) {
      if (fromStart) [severity, cause] = ['info', 'first_message'];
    } else if (noWrites) {
      const share = request.read + request.input;
      const retained = share > 0 ? request.read / share : 0;
      severity = share <= 0 ? 'unknown' : request.read === 0 ? 'full_bust' : retained >= 0.95 ? 'stable' : retained >= 0.80 ? 'warning' : 'bust';
      if (share > 0) hit = retained;
    } else if (previous.read > 0) {
      // The next request should read what was read before plus what was added to the cache.
      const retained = request.read / (previous.read + (previous.write > 0 ? previous.write : previous.input));
      severity = request.read === 0 ? 'full_bust' : retained >= 0.95 ? 'stable' : retained >= 0.80 ? 'warning' : 'bust';
      hit = retained;
    }
    return {
      id: requestId,
      time: request.time,
      input: request.input,
      read: request.read,
      write: request.write,
      hit,
      severity,
      cause,
      turn,
      limit: request.limit,
      estimated: false,
      drop: Boolean(previous) && previous!.input + previous!.read + previous!.write - prompt >= DROP_TOKENS,
      provider: tool === 'claude_code' ? 'anthropic' : null,
      model: request.model,
    };
  });
};

type Sources = { roots: Record<Tool, string>; magicContextDatabase: string; limits?: ScanLimits };

export const createToolCache = ({ roots, magicContextDatabase, limits = SCAN_LIMITS }: Sources) => {
  const scanners = Object.fromEntries(TOOLS.map((tool) => [tool, createScanner(roots[tool], PARSERS[tool], limits)])) as
    Record<Tool, ReturnType<typeof createScanner<FileState>>>;

  const listings = new Map<Tool, { at: number; result: ScanResult<FileState> }>();
  /** `at` is the time of the walk. Unread bytes are read on with the next request, without a new walk. */
  const listing = async (tool: Tool, budget: { left: number }, now: number): Promise<ScanResult<FileState>> => {
    const last = listings.get(tool);
    const recent = last !== undefined && now >= last.at && now - last.at < LISTING_EVERY;
    if (recent && last.result.complete) return last.result;
    const result = await scanners[tool].scan(budget, recent);
    listings.set(tool, { at: recent ? last.at : now, result });
    return result;
  };

  const scan = async (tools: Tool[], now: number) => {
    const results: [Tool, ScanResult<FileState>][] = [];
    // Each tool has its own part of the bytes of a request, so that the backlog of one cannot hide the
    // other. What a tool leaves of its part goes to the next one.
    let unused = 0;
    for (const tool of tools) {
      const budget = { left: Math.floor(limits.requestBytes / tools.length) + unused };
      results.push([tool, await listing(tool, budget, now)]);
      unused = Math.max(0, budget.left);
    }
    const present = results.filter(([, result]) => !result.absent);
    const state: ReadState = !present.length ? 'missing'
      : present.every(([, result]) => result.complete && !result.truncated && !result.unreadable) ? 'ready' : 'partial';
    return {
      state,
      absent: results.filter(([, result]) => result.absent).map(([tool]) => tool),
      pendingFiles: present.reduce((sum, [, result]) => sum + result.pendingFiles, 0),
      pendingBytes: present.reduce((sum, [, result]) => sum + result.pendingBytes, 0),
      truncated: present.some(([, result]) => result.truncated),
      sessions: present.flatMap(([tool, result]) => sessionsOf(tool, result)),
    };
  };

  /** The sessions that Magic Context holds state for. Null: its store is there but cannot be read. */
  const managedAmong = async (ids: string[]): Promise<Set<string> | null> => {
    const store = path.join(path.dirname(magicContextDatabase), 'store.db');
    if (await fileState(store) === 'missing') return new Set();
    const { value } = await readFrom(store, (database) => {
      if (!hasColumns(tableColumns(database, 'mc_cache_state'), 'session_id')) return new Set<string>();
      const statement = database.prepare('SELECT 1 FROM mc_cache_state WHERE session_id = ? OR (session_id >= ? AND session_id < ?) LIMIT 1');
      return new Set(ids.filter((id) => statement.get(id, `${id}\u241F`, `${id}\u2420`) !== undefined));
    });
    return value;
  };

  /** The context window that Magic Context recorded for a session of this tool. */
  const recordedLimit = async (tool: Tool, sessionId: string): Promise<number> => {
    const { value } = await readFrom(magicContextDatabase, (database) => {
      if (!hasColumns(tableColumns(database, 'session_meta'), 'session_id', 'harness', 'last_usage_context_limit')) return 0;
      const names = tool === 'codex' ? ['codex'] : ['claude_code', 'claude-code', 'claudecode', 'cc'];
      const row = database.prepare(`SELECT last_usage_context_limit AS size FROM session_meta
        WHERE session_id = ? AND harness IN (${names.map(() => '?').join(', ')}) AND last_usage_context_limit > 0`).get(sessionId, ...names);
      return finiteNumber(row?.size) ?? 0;
    });
    return value ?? 0;
  };

  const envelope = (state: ReadState, now: () => Date) => ({ schemaVersion: 1 as const, observedAt: now().toISOString(), state });

  return {
    sessions: async (query: { harness?: Tool; unmanaged?: boolean; window?: number } = {}, now = () => new Date()): Promise<ToolSessions> => {
      const { state, absent, pendingFiles, pendingBytes, truncated, sessions } = await scan(query.harness ? [query.harness] : TOOLS, now().getTime());
      sessions.sort((a, b) => b.state.last - a.state.last || compareText(a.id, b.id));
      const managed = await managedAmong(sessions.map((session) => session.id));
      const shown = sessions.filter((session) => query.unmanaged || managed?.has(session.id));
      return {
        ...envelope(state === 'ready' && !managed ? 'partial' : state, now),
        sessions: state === 'missing' ? null : shown.slice(0, LISTED_SESSIONS).map((session) => ({
          harness: session.tool,
          id: session.id,
          folder: session.state.folder,
          lastActivity: new Date(session.state.last).toISOString(),
          managed: managed?.has(session.id) ?? false,
          ...cardSummary(grade(session, query.window ?? WINDOW)),
        })),
        unmanaged: query.unmanaged ? 0 : sessions.length - shown.length,
        absent,
        pendingFiles,
        pendingBytes,
        truncated,
      };
    },

    events: async (tool: Tool, sessionId: string, window = WINDOW, now = () => new Date()): Promise<ToolEvents> => {
      const { state, sessions } = await scan([tool], now().getTime());
      const session = sessions.find((candidate) => candidate.id === sessionId);
      const events = session ? grade(session, window) : [];
      const recorded = events.some((event) => event.limit <= 0) ? await recordedLimit(tool, sessionId) : 0;
      const largest = events.reduce((most, event) => Math.max(most, event.input + event.read + event.write), 0);
      for (const event of events) {
        if (event.limit > 0) continue;
        event.limit = recorded || largest;
        event.estimated = !recorded && largest > 0;
      }
      const managed = await managedAmong([sessionId]);
      if (!managed?.has(sessionId)) for (const event of events) event.managed = false;
      return { ...envelope(state === 'ready' && !managed ? 'partial' : state, now), harness: tool, session: sessionId, events };
    },
  };
};

// ── Routes ──────────────────────────────────────────────────

const WINDOWS = ['200', '400', '600', '800', '1000'];
const isTool = (value: string): boolean => TOOLS.includes(value as Tool);

const instances = new Map<string, ReturnType<typeof createToolCache>>();

/** One scanner per store, so that requests continue the same scan. */
const toolCache = (config: ServiceConfig) => {
  const database = config.paths.magicContextDatabase;
  let instance = instances.get(database);
  if (!instance) {
    const home = os.homedir();
    instance = createToolCache({
      roots: { claude_code: path.join(home, '.claude', 'projects'), codex: path.join(home, '.codex', 'sessions') },
      magicContextDatabase: database,
    });
    instances.set(database, instance);
  }
  return instance;
};

/** Route entries in the shape of `dashboard-routes.ts`. */
export const toolCacheRoutes = {
  '/dashboard/cache/tools': {
    params: { harness: isTool, unmanaged: (value: string) => value === '1', window: (value: string) => WINDOWS.includes(value) },
    read: (config: ServiceConfig, query: Record<string, string>) => toolCache(config).sessions({
      harness: query.harness as Tool | undefined, unmanaged: query.unmanaged === '1', window: Number(query.window ?? WINDOW),
    }),
  },
  '/dashboard/cache/tools/events': {
    params: { harness: isTool, session: isSessionId, limit: (value: string) => WINDOWS.includes(value) },
    required: ['harness', 'session'],
    read: (config: ServiceConfig, query: Record<string, string>) =>
      toolCache(config).events(query.harness as Tool, query.session!, Number(query.limit ?? WINDOW)),
  },
};
