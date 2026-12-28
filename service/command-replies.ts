// The replies of the /ctx-* commands. Magic Context keeps them in memory for its terminal app; this reads
// them as that app does, and never acknowledges one, so the terminal still gets them. The texts stay in
// the memory of this service: they go to no file, log, notification, or model.
import { createHash } from 'node:crypto';
import type { CommandReplies, CommandReply, ReplyChannel, ReplyCommand } from '../shared.js';
import { openDatabase } from './database-wait.js';
import { loadSqlite, tableColumns } from './diagnostics.js';
import { STORES } from './dashboard-sessions.js';
import { discoverRpcProcesses, validateProjectDirectory } from './magic-context-rpc.js';
import { redactSecretText } from './redaction.js';

/** One read of a session in this time, however many windows ask. A window asks each 5 seconds. */
export const READ_INTERVAL_MS = 4_500;
export const MAX_REPLY_CHARS = 8_000;
const TIMEOUT_MS = 1_000;
// Magic Context queues at most 100 entries, and the second hello can send the session-less ones again.
const MAX_FRAMES = 256;
const MAX_FRAME_CHARS = 64 * 1024;
const MAX_READ_CHARS = 4 * 1024 * 1024;
const MAX_PROCESSES = 4;
const MAX_SESSIONS = 20;
const MAX_STORED = 20;
const MAX_SEEN = 500;
const MAX_SHOWN = 5;

type Endpoint = Awaited<ReturnType<typeof discoverRpcProcesses>>[number];
type Parsed = Pick<CommandReply, 'command' | 'kind' | 'failed'> & { message: string; dialog: boolean };
/** `queue` names the read, the process, and the number of the entry in its queue. */
type Stored = Omit<CommandReply, 'id'> & { order: number; dialog: boolean; queue: { read: number; pid: number; entry: number } };
type Session = {
  seen: Set<string>; stored: Stored[]; channel: ReplyChannel; readAt: number; reading: Promise<CommandReplies> | null;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Sends both hellos at once: the first asks for the queue of the session, and the second leaves the session
 * again. Magic Context counts a socket on the session as a terminal, and then /ctx-recomp waits for that
 * terminal to confirm. Null when the read fails.
 */
const readQueue = (endpoint: Endpoint, sessionId: string, timeoutMs: number): Promise<unknown[] | null> =>
  new Promise((resolve) => {
    // The token goes in a header: Magic Context takes it in the address only for old terminal apps.
    const socket = new WebSocket(`ws://127.0.0.1:${endpoint.port}/ws`, { headers: { authorization: `Bearer ${endpoint.token}` } } as unknown as string[]);
    const entries: unknown[] = [];
    let accepted = 0;
    let frames = 0;
    let chars = 0;
    let settled = false;
    const finish = (value: unknown[] | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.close();
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    socket.onopen = () => {
      socket.send(JSON.stringify({ type: 'hello', token: endpoint.token, sessionId, protocol: 2 }));
      socket.send(JSON.stringify({ type: 'hello', token: endpoint.token, protocol: 2 }));
    };
    socket.onerror = () => finish(null);
    socket.onclose = () => finish(null);
    socket.onmessage = (event: MessageEvent) => {
      if (settled || typeof event.data !== 'string') return;
      chars += event.data.length;
      frames += 1;
      if (frames > MAX_FRAMES || chars > MAX_READ_CHARS) return finish(null);
      if (event.data.length > MAX_FRAME_CHARS) return;
      let frame: unknown;
      try {
        frame = JSON.parse(event.data);
      } catch {
        return finish(null);
      }
      if (!isRecord(frame) || frame.type === 'error') return finish(null);
      if (frame.type === 'hello-ack') {
        if (endpoint.instance_id !== undefined && frame.instanceId !== endpoint.instance_id) return finish(null);
        accepted += 1;
        // The queue of the session came before the answer to the second hello.
        if (accepted === 2) finish(entries);
        return;
      }
      if (frame.type === 'notification') entries.push(frame.notification);
    };
  });

const DIALOG_COMMANDS: Record<string, ReplyCommand> = {
  Flush: 'flush', Embed: 'embed', Wrapup: 'wrapup', Recomp: 'recomp', 'Magic Context dream run': 'dream',
};

// The toasts of the commands have no title. Magic Context sends other notices the same way, so only these
// texts are taken. A fourth value marks a refusal.
const TOASTS: Array<[RegExp, ReplyCommand | null, CommandReply['kind'], true?]> = [
  [/^Usage: \/ctx-embed\b/, 'embed', 'usage'],
  [/^(Usage: \/ctx-wrapup\b|messages_to_keep must be a positive integer$)/, 'wrapup', 'usage'],
  [/^Flush started$/, 'flush', 'notice'],
  [/^Embedding started;/, 'embed', 'notice'],
  [/^Wrapup started;/, 'wrapup', 'notice'],
  [/^Dream run started;/, 'dream', 'notice'],
  // Refusals of /ctx-dream that Magic Context sends as warnings.
  [/^Dreaming is not configured for this project\.$/, 'dream', 'result', true],
  [/^Unknown task "[\s\S]*"\. Valid tasks: /, 'dream', 'result', true],
];
const ERRORS: Array<[RegExp, ReplyCommand | null]> = [
  [/^(Dream run failed|Dreaming is unavailable): /, 'dream'],
  [/\(MC-C05\)$/, 'flush'],
  [/^Cannot run \/ctx-wrapup: /, 'wrapup'],
  [/^History compression is paused\b.*\(MC-C09\)$/, 'wrapup'],
  // Only /ctx-wrapup sends these: /ctx-recomp shows its own error for them.
  [/^(History recovery |The owning instance could not accept history recovery\.)/, 'wrapup'],
  [/^(no session|db unavailable|unavailable|(Flush|Embed|Wrapup) request failed|Rust module client is unavailable)$/, null],
];

const failedHeading = (message: string): boolean => /^## [^\n]*— Failed/.test(message);

/** Only the entries that are the reply of a command. */
const parseEntry = (entry: Record<string, unknown>): Parsed | null => {
  const { type, payload } = entry;
  if (!isRecord(payload)) return null;
  const { action, title, message, variant } = payload;
  if (type === 'action') {
    if (action === 'show-status-dialog') return { command: 'status', kind: 'status', failed: false, message: '', dialog: true };
    if (action === 'show-recomp-dialog') return { command: 'recomp', kind: 'confirm', failed: false, message: '', dialog: true };
    if (action !== 'show-result-dialog' || typeof title !== 'string' || typeof message !== 'string') return null;
    // A result of the session is the answer to something the user did, also under a title that is not known yet.
    const command = Object.hasOwn(DIALOG_COMMANDS, title) ? DIALOG_COMMANDS[title]! : null;
    return { command, kind: 'result', failed: failedHeading(message), message, dialog: true };
  }
  if (type !== 'toast' || typeof message !== 'string') return null;
  const toast = { message, dialog: false };
  if (title !== undefined) {
    // A wrapup says what it is about to do under the general title.
    if (message.startsWith('Magic Wrapup started — ')) return { ...toast, command: 'wrapup', kind: 'notice', failed: false };
    // A rebuild or a wrapup reports its progress as a toast under its own heading.
    const heading = /^## Magic (Recomp|Wrapup)(?=$|\n| —)([^\n]*)/.exec(message);
    if (!heading) return null;
    const rest = heading[2]!.trim();
    return {
      ...toast, command: heading[1] === 'Recomp' ? 'recomp' : 'wrapup',
      kind: !rest || rest.startsWith('— Resumed') ? 'notice' : 'result', failed: failedHeading(message),
    };
  }
  const known = TOASTS.find(([pattern]) => pattern.test(message));
  if (known) return { ...toast, command: known[1], kind: known[2], failed: known[3] === true };
  const error = variant === 'error' ? ERRORS.find(([pattern]) => pattern.test(message)) : undefined;
  return error ? { ...toast, command: error[1], kind: 'result', failed: true } : null;
};

/** The replies to show, newest first. */
const shown = (stored: readonly Stored[]): CommandReply[] => {
  const newestFirst = [...stored].sort((left, right) => right.order - left.order);
  const kept = newestFirst.filter((reply, index) => {
    const newer = newestFirst.slice(0, index);
    // Each status dialog shows the same current values, and each confirmation says the same.
    if (reply.kind === 'status') return !newer.some((other) => other.kind === 'status');
    // A later /ctx-recomp entry says what came of a rebuild that waited for a confirmation.
    if (reply.kind === 'confirm') return !newer.some((other) => other.command === 'recomp');
    // A started notice gives its place to what the same command said later.
    if (reply.kind === 'notice') {
      if (newer.some((other) => other.command === reply.command && other.kind !== 'usage')) return false;
      // A dream run with nothing to do ends before Magic Context says that it started: its summary is the
      // entry before the notice, in the same read.
      const { read, pid, entry } = reply.queue;
      return reply.command !== 'dream' || !stored.some((other) => other.command === 'dream' && other.kind === 'result'
        && other.queue.read === read && other.queue.pid === pid && other.queue.entry === entry - 1);
    }
    // A rebuild can report its end both as a toast and as a result.
    return reply.dialog || !newestFirst.some((other) => other.dialog && other.command === reply.command && other.text === reply.text);
  });
  return kept.slice(0, MAX_SHOWN).map(({ order, dialog: _dialog, queue: _queue, ...reply }) => ({ id: String(order), ...reply }));
};

/**
 * The folder of a session, as OpenCode recorded it, and null for a session that OpenCode does not know.
 * Fails when that cannot be said, such as for a busy database.
 */
export const sessionDirectory = async (databasePath: string, sessionId: string): Promise<string | null> => {
  const sqlite = await loadSqlite();
  if (!sqlite) throw new Error('sqlite-unavailable');
  let database: ReturnType<typeof openDatabase> | null = null;
  try {
    database = openDatabase(sqlite, databasePath);
    let readable = false;
    for (const store of STORES) {
      const columns = tableColumns(database, store.sessions);
      if (!columns.has('id') || !columns.has('directory')) continue;
      readable = true;
      const row = database.prepare(`SELECT directory FROM ${store.sessions} WHERE id = ?`).get(sessionId);
      if (!row) continue;
      if (typeof row.directory !== 'string' || !validateProjectDirectory(row.directory)) throw new Error('session-folder-invalid');
      return row.directory;
    }
    if (!readable) throw new Error('session-table-missing');
    return null;
  } finally {
    database?.close();
  }
};

export const createCommandReplies = ({ storageDir, directoryOf, now = Date.now, timeoutMs = TIMEOUT_MS }: {
  storageDir: string;
  directoryOf: (sessionId: string) => string | null | Promise<string | null>;
  now?: () => number;
  timeoutMs?: number;
}) => {
  const sessions = new Map<string, Session>();
  let order = 0;
  let reads = 0;

  const sessionState = (sessionId: string): Session => {
    const state = sessions.get(sessionId) ?? { seen: new Set<string>(), stored: [], channel: 'none' as const, readAt: -Infinity, reading: null };
    // The session that was asked for last is the last to be forgotten.
    sessions.delete(sessionId);
    sessions.set(sessionId, state);
    for (const [id] of sessions) {
      if (sessions.size <= MAX_SESSIONS) break;
      sessions.delete(id);
    }
    return state;
  };

  const keep = (state: Session, sessionId: string, pid: number, entries: unknown[]): void => {
    reads += 1;
    const own = entries.flatMap((entry) => isRecord(entry) && entry.sessionId === sessionId
      && Number.isSafeInteger(entry.id) && (entry.id as number) > 0 ? [entry] : []);
    for (const entry of own.sort((left, right) => (left.id as number) - (right.id as number))) {
      const parsed = parseEntry(entry);
      if (!parsed) continue;
      // The numbers start again with each process, and when the plugin's code is loaded anew in one process.
      // The instance ID cannot tell the second case: a reload that keeps the code gives a new ID and keeps
      // the queue with its numbers, so a key with the ID would show each of its replies twice.
      const key = `${pid}:${entry.id as number}:${createHash('sha256').update(`${parsed.command}\n${parsed.kind}\n${parsed.message}`).digest('hex').slice(0, 16)}`;
      if (state.seen.has(key)) continue;
      state.seen.add(key);
      if (state.seen.size > MAX_SEEN) state.seen.delete(state.seen.values().next().value!);
      const text = redactSecretText(parsed.message);
      order += 1;
      state.stored.push({
        command: parsed.command, kind: parsed.kind, failed: parsed.failed, dialog: parsed.dialog,
        text: text.slice(0, MAX_REPLY_CHARS), truncated: text.length > MAX_REPLY_CHARS,
        seenAt: new Date(now()).toISOString(), order, queue: { read: reads, pid, entry: entry.id as number },
      });
      if (state.stored.length > MAX_STORED) state.stored.shift();
    }
  };

  const result = (sessionId: string, state: Session): CommandReplies =>
    ({ schemaVersion: 1, sessionId, channel: state.channel, replies: shown(state.stored) });

  const lookUp = async (sessionId: string): Promise<Endpoint[] | null> => {
    try {
      const directory = await directoryOf(sessionId);
      return directory ? await discoverRpcProcesses({ storageDir, directory, limit: MAX_PROCESSES }) : [];
    } catch {
      return null;
    }
  };

  const refresh = async (sessionId: string, state: Session): Promise<CommandReplies> => {
    const processes = await lookUp(sessionId);
    if (!processes) {
      state.channel = 'unchecked';
      return result(sessionId, state);
    }
    const queues = await Promise.all(processes.map(async (endpoint) => ({ pid: endpoint.pid, entries: await readQueue(endpoint, sessionId, timeoutMs) })));
    for (const { pid, entries } of queues) {
      if (entries) keep(state, sessionId, pid, entries);
    }
    // A failed read keeps what was read before.
    state.channel = !processes.length ? 'none' : queues.some((queue) => queue.entries) ? 'ready' : 'error';
    return result(sessionId, state);
  };

  return {
    read: async (sessionId: string): Promise<CommandReplies> => {
      const state = sessionState(sessionId);
      // A slow read is shared: no second one starts beside it.
      if (state.reading) return state.reading;
      if (now() - state.readAt < READ_INTERVAL_MS) return result(sessionId, state);
      state.readAt = now();
      state.reading = refresh(sessionId, state).finally(() => { state.reading = null; });
      return state.reading;
    },
  };
};
