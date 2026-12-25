// Tells the user when a history rebuild or a Dreamer run ends. It only reads the Magic Context database.
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';
import { commandText, fill, localeFor } from '../command-view.js';
import { hasColumns, rebuildOutcome, taskNames } from './command-outcomes.js';
import { OPENCODE_HARNESSES, fileState, finiteNumber, loadSqlite, stringValue, tableColumns } from './diagnostics.js';

export const NOTIFY_POLL_MS = 15_000;
// At most one notification of each kind per minute; runs that end in between are grouped.
const COOLDOWN_MS = 60_000;
const BUSY_TIMEOUT_MS = 250;
const MAX_ROWS = 200;
const MAX_PENDING = 50;
const MAX_ATTEMPTS = 3;

type Kind = 'rebuild' | 'dream';
type EndedRun = { failed: boolean; detail: { sections: number } | { tasks: string[] } };
type Notification = { title: string; body: string };

export const createRunNotifier = ({
  databasePath,
  startedAt,
  send,
  readLocale,
}: {
  databasePath: string;
  startedAt: number;
  send: (notification: Notification) => Promise<{ delivered: boolean }>;
  readLocale: () => Promise<string>;
}): { tick: (now?: number) => Promise<void> } => {
  const pending: Record<Kind, EndedRun[]> = { rebuild: [], dream: [] };
  const lastSent: Record<Kind, number> = { rebuild: Number.NEGATIVE_INFINITY, dream: Number.NEGATIVE_INFINITY };
  const attempts: Record<Kind, number> = { rebuild: 0, dream: 0 };
  // Session → row id of the last rebuild pass that was reported.
  const reportedRebuilds = new Map<string, number>();
  let lastDreamId = 0;
  let busy = false;

  const scanRebuilds = (database: DatabaseSyncType, now: number): void => {
    if (!hasColumns(database, 'historian_runs', ['id', 'session_id', 'run_kind', 'created_at'])) return;
    const harness = tableColumns(database, 'historian_runs').has('harness')
      ? ` AND harness IN (${OPENCODE_HARNESSES.map(() => '?').join(', ')})`
      : '';
    const rows = database.prepare(
      `SELECT session_id, MAX(id) AS id FROM historian_runs
       WHERE run_kind = 'recomp' AND created_at >= ?${harness} GROUP BY session_id ORDER BY id LIMIT ${MAX_ROWS}`,
    ).all(startedAt, ...(harness ? OPENCODE_HARNESSES : []));
    for (const row of rows) {
      const session = stringValue(row.session_id);
      const id = finiteNumber(row.id);
      if (!session || id === null || id <= (reportedRebuilds.get(session) ?? 0)) continue;
      const latest = rebuildOutcome(database, session, now)?.latest;
      if (!latest || latest.status === 'running') continue;
      reportedRebuilds.set(session, id);
      pending.rebuild.push({ failed: latest.status === 'failed', detail: { sections: latest.sections } });
    }
  };

  const scanDreams = (database: DatabaseSyncType): void => {
    if (!hasColumns(database, 'dream_runs', ['id', 'finished_at', 'tasks_json', 'tasks_succeeded', 'tasks_failed'])) return;
    const rows = database.prepare(
      `SELECT id, tasks_succeeded, tasks_failed, CASE WHEN length(tasks_json) <= 65536 THEN tasks_json END AS tasks_json
       FROM dream_runs WHERE id > ? AND finished_at >= ? ORDER BY id LIMIT ${MAX_ROWS}`,
    ).all(lastDreamId, startedAt);
    for (const row of rows) {
      lastDreamId = finiteNumber(row.id) ?? lastDreamId;
      const failed = (finiteNumber(row.tasks_failed) ?? 0) > 0;
      // A run whose tasks were all skipped did no work: there is nothing to report.
      if (!failed && (finiteNumber(row.tasks_succeeded) ?? 0) === 0) continue;
      pending.dream.push({ failed, detail: { tasks: taskNames(row.tasks_json) } });
    }
  };

  // A locked or missing database is not an error here: the next tick reads the same rows again.
  const scan = async (now: number): Promise<void> => {
    const sqlite = await loadSqlite();
    if (!sqlite || await fileState(databasePath) !== 'ready') return;
    let database: DatabaseSyncType | null = null;
    try {
      database = new sqlite.DatabaseSync(databasePath, { readOnly: true });
      database.exec(`PRAGMA query_only = ON; PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
      scanRebuilds(database, now);
      scanDreams(database);
    } catch {
      // Retried on the next tick.
    } finally {
      database?.close();
    }
  };

  const compose = async (kind: Kind, runs: EndedRun[]): Promise<Notification> => {
    const text = commandText(localeFor(await readLocale().catch(() => 'en')));
    const failed = runs.filter((run) => run.failed).length;
    const title = kind === 'rebuild'
      ? failed ? text.rebuildFailed : text.rebuildDone
      : failed ? text.dreamFailed : text.dreamDone;
    const [only] = runs;
    const body = runs.length > 1
      ? fill(text.taskCounts, { done: runs.length - failed, failed })
      : 'sections' in only.detail ? fill(text.sections, { count: only.detail.sections }) : only.detail.tasks.join(', ');
    return { title, body };
  };

  const deliver = async (kind: Kind, now: number): Promise<void> => {
    const queue = pending[kind];
    if (!queue.length || now - lastSent[kind] < COOLDOWN_MS) return;
    queue.splice(0, queue.length - MAX_PENDING);
    const count = queue.length;
    try {
      const { delivered } = await send(await compose(kind, queue.slice(0, count)));
      // Not delivered means the user muted the extension, so the runs are dropped.
      if (delivered) lastSent[kind] = now;
    } catch {
      attempts[kind] += 1;
      if (attempts[kind] < MAX_ATTEMPTS) return;
    }
    attempts[kind] = 0;
    queue.splice(0, count);
  };

  return {
    tick: async (now = Date.now()) => {
      if (busy) return;
      busy = true;
      try {
        await scan(now);
        await deliver('rebuild', now);
        await deliver('dream', now);
      } finally {
        busy = false;
      }
    },
  };
};
