// The Dreamer view: lease, tracked projects with their task schedules, run history, and the memories
// that a run changed. Queries, order, limits, and labels follow the Magic Context dashboard v0.21.7
// (src-tauri/src/db.rs and components/DreamerPanel).
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import type { Dreamer, DreamRunChanges, DreamRuns, DreamRunTaskRecord } from '../dashboard-records-shared.js';
import type { ConfigFileState, ReadState } from '../dashboard-shared.js';
import type { ServiceConfig } from './config.js';
import { hasColumns, readBoth, readFrom } from './dashboard-db.js';
import {
  identityOf, isProjectId, isRowId, placeholders, readProjectIndex, safeText, shortIdentity, storedPaths, answerBudget,
  type ProjectIndex,
} from './dashboard-memories.js';
import { finiteNumber, stringValue, tableColumns, timestamp } from './diagnostics.js';
import { redactSecretText } from './redaction.js';

const MAX_RUNS = 50;
const MAX_PROJECTS = 200;
const MAX_TASKS_PER_RUN = 100;
const MAX_CHANGES = 500;
/** Memory rows that the search by time looks at. */
const CHANGE_ROWS = MAX_CHANGES * 3;
const MAX_TEXT = 4_000;
const MAX_CONFIG_BYTES = 256 * 1024;

// The dashboard's task registry and the default schedule of each task. An empty schedule is off.
const TASK_DEFAULTS: Record<string, string> = {
  'map-memories': '0 2 * * *', verify: '0 3 * * *', 'verify-broad': '0 4 * * 0', curate: '0 4 * * 0',
  'compress-cues': '0 4 * * *', 'classify-memories': '0 6 * * *', retrospective: '0 5 * * *', 'maintain-docs': '',
  'evaluate-smart-notes': '0 3 * * *', 'review-user-memories': '0 3 * * *', 'promote-primers': '0 3 * * *',
  'refresh-primers': '0 3 * * *',
};

/** `smart_notes.enabled: false` in the user file hides the task that evaluates smart notes. */
const visibleTasks = (userConfig: Record<string, unknown>): string[] => {
  const off = isObject(userConfig.smart_notes) && userConfig.smart_notes.enabled === false;
  return Object.keys(TASK_DEFAULTS).filter((task) => !off || task !== 'evaluate-smart-notes');
};

export type DreamerPaths = { magicContextDatabase: string; openCodeDatabase: string; magicContextUserConfig?: string };

const envelope = (state: ReadState, now: () => Date) => ({ schemaVersion: 1 as const, observedAt: now().toISOString(), state });

// ── Configuration files ─────────────────────────────────────

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

// The scanner below is a copy of the one in `dashboard-config.ts`, which does not export it.
/**
 * The file without comments and trailing commas, read in one pass. A repository supplies project
 * files, so the time must not grow faster than the file. Null for a comment or string left open.
 */
const strictJson = (text: string): string | null => {
  const parts: string[] = [];
  // Where the last comma sits, while only space and comments follow it.
  let comma = -1;
  let index = 0;
  while (index < text.length) {
    const character = text[index]!;
    const pair = character === '/' ? text[index + 1] : undefined;
    if (character === '"') {
      let end = index + 1;
      while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
      if (end >= text.length) return null;
      parts.push(text.slice(index, end + 1));
      comma = -1;
      index = end + 1;
    } else if (pair === '/') {
      const end = text.indexOf('\n', index);
      parts.push(' ');
      index = end < 0 ? text.length : end;
    } else if (pair === '*') {
      const end = text.indexOf('*/', index + 2);
      if (end < 0) return null;
      parts.push(' ');
      index = end + 2;
    } else {
      if ((character === '}' || character === ']') && comma >= 0) parts[comma] = '';
      if (character === ',') comma = parts.length;
      else if (!/\s/.test(character)) comma = -1;
      parts.push(character);
      index += 1;
    }
  }
  return parts.join('');
};

const parseJsonc = (text: string): Record<string, unknown> | null => {
  const strict = strictJson(text.replace(/^\uFEFF/, ''));
  if (strict === null) return null;
  try {
    const value: unknown = JSON.parse(strict);
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
};

type Loaded = { state: ConfigFileState; config: Record<string, unknown> };

const failed = (error: unknown): Loaded => {
  const code = (error as NodeJS.ErrnoException).code;
  return { state: code === 'ENOENT' || code === 'ENOTDIR' ? 'absent' : code === 'ELOOP' ? 'refused' : 'unreadable', config: {} };
};

const loadOne = async (filePath: string, flags = 0): Promise<Loaded> => {
  let handle: Awaited<ReturnType<typeof fs.open>> | null = null;
  try {
    // Non-blocking, so that a pipe in place of the file cannot hold the service.
    handle = await fs.open(filePath, constants.O_RDONLY | constants.O_NONBLOCK | flags);
    if (!(await handle.stat()).isFile()) return { state: 'unreadable', config: {} };
    const buffer = Buffer.alloc(MAX_CONFIG_BYTES + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead > MAX_CONFIG_BYTES) return { state: 'too_large', config: {} };
    const config = parseJsonc(buffer.subarray(0, bytesRead).toString('utf8'));
    return config ? { state: 'ready', config } : { state: 'cannot_parse', config: {} };
  } catch (error) {
    return failed(error);
  } finally {
    await handle?.close().catch(() => undefined);
  }
};

/** Magic Context reads `magic-context.json` when there is no `magic-context.jsonc`. */
const loadEitherName = async (jsonc: string, load: (filePath: string) => Promise<Loaded>): Promise<Loaded> => {
  const first = await load(jsonc);
  return first.state === 'absent' && jsonc.endsWith('.jsonc') ? load(jsonc.slice(0, -1)) : first;
};

/** A repository must not be able to point its config file at another file through a link. */
const loadProjectFile = (directory: string): Promise<Loaded> => loadEitherName(
  path.join(directory, '.cortexkit', 'magic-context.jsonc'),
  async (file) => {
    try {
      await fs.lstat(file);
      if (await fs.realpath(file) !== path.join(await fs.realpath(directory), '.cortexkit', path.basename(file))) return { state: 'refused', config: {} };
    } catch (error) {
      return failed(error);
    }
    return loadOne(file, constants.O_NOFOLLOW);
  });

const known = ({ state }: Loaded): boolean => state === 'ready' || state === 'absent';

const dreamerBlock = (config: Record<string, unknown>): Record<string, unknown> => isObject(config.dreamer) ? config.dreamer : {};

const schedules = (config: Record<string, unknown>): Map<string, string> => {
  const tasks = dreamerBlock(config).tasks;
  return new Map(Object.entries(isObject(tasks) ? tasks : {}).flatMap(([name, value]): [string, string][] =>
    isObject(value) && typeof value.schedule === 'string' ? [[name, value.schedule]] : []));
};

// ── Project names ───────────────────────────────────────────

const projectIndex = async (paths: DreamerPaths): Promise<ProjectIndex | null> => (await readBoth(paths, readProjectIndex)).value;

const directoryName = (directory: string): string => path.basename(directory) || directory;

// ── State and projects ──────────────────────────────────────

const readLease = (database: DatabaseSync): Dreamer['lease'] => {
  if (!hasColumns(tableColumns(database, 'dream_state'), 'key', 'value')) return null;
  const values = new Map(database.prepare("SELECT key, value FROM dream_state WHERE key IN ('dreaming_lease_holder', 'last_dream_at')").all()
    .map((row) => [stringValue(row.key), stringValue(row.value)]));
  const holder = values.get('dreaming_lease_holder');
  const lastRun = Number(values.get('last_dream_at'));
  return { holder: holder ? redactSecretText(holder) : null, lastRunAt: lastRun > 1e12 ? timestamp(lastRun) : null };
};

type TaskStates = Map<string, Map<string, Record<string, SQLOutputValue>>>;

const readTaskStates = (database: DatabaseSync): TaskStates | null => {
  if (!hasColumns(tableColumns(database, 'task_schedule_state'),
    'project_path', 'task', 'schedule', 'last_run_at', 'next_due_at', 'last_status', 'last_error', 'retry_count')) return null;
  const states: TaskStates = new Map();
  const rows = database.prepare(`SELECT project_path, task, schedule, last_run_at, next_due_at, last_status, last_error, retry_count
    FROM task_schedule_state`).all();
  for (const row of rows) {
    const stored = stringValue(row.project_path);
    if (!stored) continue;
    const identity = identityOf(stored);
    states.set(identity, (states.get(identity) ?? new Map()).set(stringValue(row.task) ?? '', row));
  }
  return states;
};

export const readDreamer = async (paths: DreamerPaths, query: { project?: string } = {}, now = () => new Date()): Promise<Dreamer> => {
  const { state, value } = await readFrom(paths.magicContextDatabase, (database) => {
    const lease = readLease(database);
    const states = readTaskStates(database);
    return lease || states ? { lease, states } : null;
  });
  const user: Loaded = paths.magicContextUserConfig ? await loadEitherName(paths.magicContextUserConfig, (file) => loadOne(file)) : { state: 'absent', config: {} };
  if (!value?.states) {
    return { ...envelope(value ? 'partial' : state, now), lease: value?.lease ?? null, userConfig: user.state, projects: null, truncated: false };
  }

  const index = await projectIndex(paths);
  const global = schedules(user.config);
  let complete = value.lease !== null && index !== null && known(user);
  const wanted = [...value.states].filter(([identity]) => !query.project || identity === query.project);
  const projects: NonNullable<Dreamer['projects']> = [];
  for (const [identity, states] of wanted.slice(0, MAX_PROJECTS)) {
    const named = index?.projects.get(identity);
    const candidate = named?.path || index?.directories.get(identity);
    const directory = candidate && await fs.stat(candidate).then((info) => info.isDirectory(), () => false) ? candidate : null;
    const project: Loaded = !index ? { state: 'unreadable', config: {} }
      : directory ? await loadProjectFile(directory) : { state: 'absent', config: {} };
    complete &&= known(project);
    const own = schedules(project.config);
    const tasks = visibleTasks(user.config).map((task) => {
      const row = states.get(task);
      // A file that cannot be read may set any schedule, so none is shown.
      const schedule = !known(project) ? null : own.get(task) ?? (known(user) ? global.get(task) ?? TASK_DEFAULTS[task]! : null);
      return {
        task,
        schedule: schedule === null ? null : redactSecretText(schedule),
        lastRunAt: timestamp(row?.last_run_at),
        // The stored next run belongs to the stored schedule. After a change it is stale.
        nextDueAt: row && schedule !== null && stringValue(row.schedule) === schedule ? timestamp(row.next_due_at) : null,
        lastStatus: safeText(row?.last_status),
        lastError: safeText(row?.last_error)?.slice(0, MAX_TEXT) ?? null,
        retryCount: finiteNumber(row?.retry_count) ?? 0,
      };
    });
    projects.push({
      identity: redactSecretText(identity),
      name: redactSecretText(named?.name
        ?? (directory ? directoryName(directory) : identity.startsWith('git:') ? shortIdentity(identity) : identity)),
      configState: project.state,
      hasProjectConfig: Object.keys(dreamerBlock(project.config)).length > 0,
      tasks,
    });
  }
  projects.sort((a, b) => a.name.localeCompare(b.name));
  const budget = answerBudget();
  const shown = projects.filter(budget.fits);
  return {
    ...envelope(complete ? 'ready' : 'partial', now),
    lease: value.lease,
    userConfig: user.state,
    projects: shown,
    truncated: budget.truncated || wanted.length > MAX_PROJECTS,
  };
};

// ── Runs ────────────────────────────────────────────────────

const RUN_COLUMNS = ['id', 'project_path', 'started_at', 'finished_at', 'holder_id', 'tasks_json', 'tasks_succeeded',
  'tasks_failed', 'smart_notes_surfaced', 'smart_notes_pending'];

const decoded = (value: SQLOutputValue | undefined): unknown => {
  const text = stringValue(value);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const amount = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) ? value : null;
// Redacted first, then cut, so that a cut can never leave the start of a credential.
const note = (value: unknown): string | null => typeof value === 'string' && value ? redactSecretText(value).slice(0, MAX_TEXT) : null;

const taskOf = (value: Record<string, unknown>): DreamRunTaskRecord => {
  const failure = isObject(value.failure) ? value.failure : null;
  const backlog = isObject(value.backlog) ? value.backlog : null;
  return {
    name: note(value.name) ?? '',
    durationMs: amount(value.durationMs),
    resultChars: amount(value.resultChars),
    status: note(value.status),
    skipReason: note(value.skipReason),
    error: note(value.error),
    progress: note(value.progress),
    failure: failure && {
      failureClass: note(failure.failure_class),
      modelAttempted: note(failure.model_attempted),
      providerError: note(failure.provider_error),
      timeoutMs: amount(failure.timeout_ms),
      refusalReason: note(failure.refusal_reason),
    },
    backlog: backlog && {
      pendingAtStart: amount(backlog.pendingAtStart),
      totalAtStart: amount(backlog.totalAtStart),
      pendingAtEnd: amount(backlog.pendingAtEnd),
      totalAtEnd: amount(backlog.totalAtEnd),
      processed: amount(backlog.processed),
    },
    tokens: null,
  };
};

/**
 * Tokens per task of a run. A run that recorded its session counts only that session. Older runs
 * count by time alone.
 */
const tokenReader = (database: DatabaseSync) => {
  if (!hasColumns(tableColumns(database, 'subagent_invocations'), 'session_id', 'subagent', 'task', 'started_at',
    'input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens')) return null;
  const sql = (session: string) => `SELECT task, COALESCE(SUM(input_tokens), 0) AS input, COALESCE(SUM(output_tokens), 0) AS output,
      COALESCE(SUM(cache_read_tokens), 0) AS read, COALESCE(SUM(cache_write_tokens), 0) AS write,
      COALESCE(SUM(input_tokens + output_tokens + cache_read_tokens + cache_write_tokens), 0) AS total
    FROM subagent_invocations WHERE subagent = 'dreamer' ${session} AND started_at >= ? AND started_at <= ? GROUP BY task`;
  const bySession = database.prepare(sql('AND session_id = ?'));
  const byTime = database.prepare(sql(''));
  return (session: string | null, from: number, to: number): Map<string, DreamRunTaskRecord['tokens']> =>
    new Map((session === null ? byTime.all(from, to) : bySession.all(session, from, to)).map((row) => [safeText(row.task) ?? '', {
      total: finiteNumber(row.total) ?? 0,
      input: finiteNumber(row.input) ?? 0,
      output: finiteNumber(row.output) ?? 0,
      cacheRead: finiteNumber(row.read) ?? 0,
      cacheWrite: finiteNumber(row.write) ?? 0,
    }]));
};

export const readDreamRuns = async (paths: DreamerPaths, query: { project?: string } = {}, now = () => new Date()): Promise<DreamRuns> => {
  const index = await projectIndex(paths);
  const { state, value } = await readFrom(paths.magicContextDatabase, (database) => {
    const columns = tableColumns(database, 'dream_runs');
    if (!hasColumns(columns, ...RUN_COLUMNS)) return null;
    const stored = query.project ? storedPaths(database, 'dream_runs', query.project) : null;
    const optional = ['memory_changes_json', 'parent_session_id'].map((name) => columns.has(name) ? name : `NULL AS ${name}`);
    const rows = stored?.length === 0 ? [] : database.prepare(`SELECT ${[...RUN_COLUMNS, ...optional].join(', ')} FROM dream_runs
      ${stored ? `WHERE project_path IN (${placeholders(stored)})` : ''} ORDER BY finished_at DESC, id DESC LIMIT ${MAX_RUNS}`)
      .all(...stored ?? []);
    const tokens = tokenReader(database);
    const budget = answerBudget();
    let complete = tokens !== null && index !== null;
    const runs = rows.map((row): NonNullable<DreamRuns['runs']>[number] => {
      const identity = identityOf(stringValue(row.project_path) ?? '');
      const started = finiteNumber(row.started_at);
      const finished = finiteNumber(row.finished_at);
      const list = decoded(row.tasks_json);
      const tasks = Array.isArray(list) && list.every(isObject) ? list.slice(0, MAX_TASKS_PER_RUN).map(taskOf) : null;
      complete &&= tasks !== null;
      if (tasks && tokens && started !== null && finished !== null) {
        const spent = tokens(stringValue(row.parent_session_id), started, finished);
        for (const task of tasks) task.tokens = spent.get(task.name) ?? null;
      }
      const changes = decoded(row.memory_changes_json);
      return {
        id: finiteNumber(row.id) ?? 0,
        identity: redactSecretText(identity),
        projectName: redactSecretText(index?.projects.get(identity)?.name
          ?? (identity.startsWith('git:') ? `${identity.slice(0, 14)}…` : identity)),
        startedAt: timestamp(row.started_at),
        finishedAt: timestamp(row.finished_at),
        durationMs: started !== null && finished !== null ? finished - started : null,
        holderId: safeText(row.holder_id),
        tasksSucceeded: finiteNumber(row.tasks_succeeded),
        tasksFailed: finiteNumber(row.tasks_failed),
        smartNotesSurfaced: finiteNumber(row.smart_notes_surfaced),
        smartNotesPending: finiteNumber(row.smart_notes_pending),
        memoryChanges: isObject(changes) ? {
          written: amount(changes.written), deleted: amount(changes.deleted), archived: amount(changes.archived), merged: amount(changes.merged),
        } : null,
        tasks,
      };
    }).filter(budget.fits);
    return { runs, truncated: budget.truncated, complete };
  });
  return {
    ...envelope(value && !value.complete ? 'partial' : state, now),
    runs: value?.runs ?? null,
    truncated: value?.truncated ?? false,
  };
};

// ── Memories that a run changed ─────────────────────────────

type Changes = NonNullable<DreamRunChanges['changes']>;
type Change = Changes['written'][number];

const changeOf = (row: Record<string, SQLOutputValue>): Change => ({
  id: finiteNumber(row.id) ?? 0,
  category: safeText(row.category) ?? '',
  content: safeText(row.content) ?? '',
  status: safeText(row.status) ?? '',
});

/** `cut` tells that a limit left something out. */
type Found = { changes: Changes; cut: boolean };

const recorded = (database: DatabaseSync, changes: Record<string, unknown>): Found => {
  const read = database.prepare('SELECT id, category, content, status FROM memories WHERE id = ?');
  let cut = false;
  const list = (key: string): Change[] => {
    const ids = (Array.isArray(changes[key]) ? changes[key] as unknown[] : []).filter((id): id is number => Number.isSafeInteger(id));
    cut ||= ids.length > MAX_CHANGES;
    // A memory that was deleted since the run is left out.
    return ids.slice(0, MAX_CHANGES).flatMap((id) => { const row = read.get(id); return row ? [changeOf(row)] : []; });
  };
  return { changes: { written: list('writtenIds'), archived: list('archivedIds'), merged: list('mergedIds') }, cut };
};

/** The dashboard's reconstruction for runs without IDs: what changed between start and end. */
const byTime = (database: DatabaseSync, project: string, from: number, to: number): Found => {
  const changes: Changes = { written: [], archived: [], merged: [] };
  const stored = storedPaths(database, 'memories', identityOf(project));
  if (!stored.length) return { changes, cut: false };
  const rows = database.prepare(`SELECT id, category, content, status, created_at, updated_at, superseded_by_memory_id FROM memories
      WHERE project_path IN (${placeholders(stored)}) AND ((created_at >= ? AND created_at <= ?) OR (updated_at >= ? AND updated_at <= ?))
      ORDER BY id LIMIT ${CHANGE_ROWS + 1}`).all(...stored, from, to, from, to);
  const within = (value: SQLOutputValue | undefined) => { const at = finiteNumber(value); return at !== null && at >= from && at <= to; };
  for (const row of rows.slice(0, CHANGE_ROWS)) {
    // The final state decides, so a memory that a run wrote and merged counts as merged.
    if (row.superseded_by_memory_id !== null && within(row.updated_at)) changes.merged.push(changeOf(row));
    else if (row.status === 'archived' && within(row.updated_at)) changes.archived.push(changeOf(row));
    else if (within(row.created_at)) changes.written.push(changeOf(row));
  }
  return { changes, cut: rows.length > CHANGE_ROWS };
};

export const readDreamRunChanges = async (databasePath: string, run: number, now = () => new Date()): Promise<DreamRunChanges> => {
  const { state, value } = await readFrom(databasePath, (database) => {
    const columns = tableColumns(database, 'dream_runs');
    if (!hasColumns(columns, 'id', 'project_path', 'started_at', 'finished_at')
      || !hasColumns(tableColumns(database, 'memories'), 'id', 'project_path', 'category', 'content', 'status', 'created_at', 'updated_at', 'superseded_by_memory_id')) return null;
    const row = database.prepare(`SELECT project_path, started_at, finished_at,
        ${columns.has('memory_changes_json') ? 'memory_changes_json' : 'NULL AS memory_changes_json'} FROM dream_runs WHERE id = ?`).get(run);
    if (!row) return { changes: null, approximate: false, truncated: false };
    const stored = decoded(row.memory_changes_json);
    const exact = isObject(stored) && ['writtenIds', 'archivedIds', 'mergedIds'].some((key) => key in stored);
    const found = exact ? recorded(database, stored)
      : byTime(database, stringValue(row.project_path) ?? '', finiteNumber(row.started_at) ?? 0, finiteNumber(row.finished_at) ?? 0);
    const budget = answerBudget();
    const bounded = (list: Change[]) => list.slice(0, MAX_CHANGES).filter(budget.fits);
    const { written, archived, merged } = found.changes;
    const changes = { written: bounded(written), archived: bounded(archived), merged: bounded(merged) };
    return {
      changes,
      approximate: !exact,
      truncated: found.cut || budget.truncated || [written, archived, merged].some((list) => list.length > MAX_CHANGES),
    };
  });
  return {
    ...envelope(state, now),
    changes: value?.changes ?? null,
    approximate: value?.approximate ?? false,
    truncated: value?.truncated ?? false,
  };
};

// ── Routes ──────────────────────────────────────────────────

/** Route entries in the shape of `dashboard-routes.ts`. */
export const dreamerRoutes = {
  '/dashboard/dreamer': {
    params: { project: isProjectId },
    read: (config: ServiceConfig, query: Record<string, string>) => readDreamer(config.paths, { project: query.project }),
  },
  '/dashboard/dreamer/runs': {
    params: { project: isProjectId },
    read: (config: ServiceConfig, query: Record<string, string>) => readDreamRuns(config.paths, { project: query.project }),
  },
  '/dashboard/dreamer/changes': {
    params: { run: isRowId },
    required: ['run'],
    read: (config: ServiceConfig, query: Record<string, string>) => readDreamRunChanges(config.paths.magicContextDatabase, Number(query.run)),
  },
};
