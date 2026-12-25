import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { dreamerSchema, dreamRunChangesSchema, dreamRunsSchema } from '../dashboard-records-shared.js';
import { parseDto } from '../dashboard-shared.js';
import { assertCutToHostLimit, insert, WIDE, removeRoots, temporaryRoot } from './dashboard-fixtures.js';
import { dreamerRoutes, readDreamer, readDreamRunChanges, readDreamRuns } from './dashboard-dreamer.js';

afterEach(removeRoots);

const SECRET = 'Zq9fK2mXv7';
const GIT = `git:${'a'.repeat(40)}`;
const OTHER = `git:${'b'.repeat(40)}`;
const BASE = 1_790_000_000_000;

const SCHEMA = `
  CREATE TABLE dream_state (key TEXT, value TEXT);
  CREATE TABLE task_schedule_state (project_path TEXT, task TEXT, schedule TEXT, last_run_at INTEGER, next_due_at INTEGER,
    last_status TEXT, last_error TEXT, retry_count INTEGER);
  CREATE TABLE dream_runs (id INTEGER PRIMARY KEY, project_path TEXT, started_at INTEGER, finished_at INTEGER, holder_id TEXT,
    tasks_json TEXT, tasks_succeeded INTEGER, tasks_failed INTEGER, smart_notes_surfaced INTEGER, smart_notes_pending INTEGER,
    memory_changes_json TEXT, parent_session_id TEXT);
  CREATE TABLE subagent_invocations (session_id TEXT, subagent TEXT, task TEXT, started_at INTEGER, input_tokens INTEGER,
    output_tokens INTEGER, cache_read_tokens INTEGER, cache_write_tokens INTEGER);
  CREATE TABLE memories (id INTEGER PRIMARY KEY, project_path TEXT, category TEXT, content TEXT, status TEXT,
    created_at INTEGER, updated_at INTEGER, superseded_by_memory_id INTEGER);
  CREATE TABLE session_projects (session_id TEXT, harness TEXT, project_path TEXT);
`;

const task = (db: DatabaseSync, row: Record<string, SQLInputValue>) => insert(db, 'task_schedule_state', {
  project_path: GIT, task: 'verify', schedule: '0 3 * * *', last_run_at: BASE, next_due_at: BASE + 1000,
  last_status: 'completed', last_error: null, retry_count: 0, ...row,
});

const run = (db: DatabaseSync, id: number, row: Record<string, SQLInputValue> = {}) => insert(db, 'dream_runs', {
  id, project_path: GIT, started_at: BASE + id * 1000, finished_at: BASE + id * 1000 + 500, holder_id: 'holder',
  tasks_json: JSON.stringify([{ name: 'verify', durationMs: 400, resultChars: 12, status: 'completed' }]),
  tasks_succeeded: 1, tasks_failed: 0, smart_notes_surfaced: 0, smart_notes_pending: 0, memory_changes_json: null, parent_session_id: null, ...row,
});

type Options = { fill?: (db: DatabaseSync) => void; schema?: string; userConfig?: string; projectConfig?: string };

const stores = async ({ fill = () => undefined, schema = SCHEMA, userConfig, projectConfig }: Options = {}) => {
  const root = await temporaryRoot();
  const context = path.join(root, 'context.db');
  const openCode = path.join(root, 'opencode.db');
  const checkout = path.join(root, 'checkout');
  const config = path.join(root, 'magic-context.jsonc');
  await fs.mkdir(path.join(checkout, '.cortexkit'), { recursive: true });
  if (userConfig !== undefined) await fs.writeFile(config, userConfig);
  if (projectConfig !== undefined) await fs.writeFile(path.join(checkout, '.cortexkit', 'magic-context.jsonc'), projectConfig);
  const db = new DatabaseSync(context);
  db.exec(schema);
  if (schema === SCHEMA) db.exec(`INSERT INTO session_projects VALUES ('ses_1', 'opencode2', '${GIT}')`);
  fill(db);
  db.close();
  const other = new DatabaseSync(openCode);
  other.exec(`CREATE TABLE project (id TEXT, name TEXT, worktree TEXT);
    CREATE TABLE session_v2 (id TEXT, project_id TEXT, directory TEXT, time_updated INTEGER);
    INSERT INTO project VALUES ('p1', 'Zeta', '${checkout}');
    INSERT INTO session_v2 VALUES ('ses_1', 'p1', '${checkout}', 1)`);
  other.close();
  return { magicContextDatabase: context, openCodeDatabase: openCode, magicContextUserConfig: config, checkout };
};

const tasksOf = (project: { tasks: { task: string }[] }, name: string) => project.tasks.find((entry) => entry.task === name) as Record<string, unknown>;

describe('dashboard dreamer state', () => {
  test('shows the lease and every task of each tracked project, sorted by name', async () => {
    const paths = await stores({ fill: (db) => {
      db.exec(`INSERT INTO dream_state VALUES ('dreaming_lease_holder', 'host-1'), ('last_dream_at', '${BASE}'), ('private', 'x')`);
      task(db, {});
      task(db, { project_path: OTHER, task: 'curate', last_status: 'failed', last_error: `no access, api_key=${SECRET}`, retry_count: 2 });
      task(db, { project_path: OTHER, task: 'retired-task' });
    } });
    const result = await readDreamer(paths);
    assert.ok(parseDto(dreamerSchema, JSON.stringify(result)));
    assert.equal(result.state, 'ready');
    assert.deepEqual(result.lease, { holder: 'host-1', lastRunAt: new Date(BASE).toISOString() });
    assert.equal(result.userConfig, 'absent');
    assert.deepEqual(result.projects.map((project: { name: string }) => project.name), [`git:${'b'.repeat(10)}…`, 'Zeta']);
    assert.deepEqual(result.projects[1].tasks.map((entry: { task: string }) => entry.task), ['map-memories', 'verify', 'verify-broad',
      'curate', 'compress-cues', 'classify-memories', 'retrospective', 'maintain-docs', 'evaluate-smart-notes',
      'review-user-memories', 'promote-primers', 'refresh-primers']);
    assert.deepEqual([tasksOf(result.projects[1], 'maintain-docs').schedule, tasksOf(result.projects[1], 'curate').schedule], ['', '0 4 * * 0']);
    const failed = tasksOf(result.projects[0], 'curate');
    assert.deepEqual([failed.lastStatus, failed.retryCount], ['failed', 2]);
    assert.equal(JSON.stringify(result).includes(SECRET), false);
    assert.deepEqual((await readDreamer(paths, { project: OTHER })).projects.map((project: { identity: string }) => project.identity), [OTHER]);
  });

  test('shows the project schedule over the user schedule, and a next run only for the stored schedule', async () => {
    const paths = await stores({
      userConfig: '{ // user\n "dreamer": { "tasks": { "verify": { "schedule": "1 1 * * *" }, "curate": { "schedule": "2 2 * * *" }, } } }',
      projectConfig: '{ "dreamer": { "tasks": { "curate": { "schedule": "" } } } }',
      fill: (db) => { task(db, { schedule: '1 1 * * *' }); task(db, { task: 'curate', schedule: '2 2 * * *' }); },
    });
    const [project] = (await readDreamer(paths)).projects;
    assert.deepEqual([project.hasProjectConfig, project.configState], [true, 'ready']);
    assert.deepEqual([tasksOf(project, 'verify').schedule, tasksOf(project, 'verify').nextDueAt], ['1 1 * * *', new Date(BASE + 1000).toISOString()]);
    assert.deepEqual([tasksOf(project, 'curate').schedule, tasksOf(project, 'curate').nextDueAt], ['', null]);
  });

  test('shows unknown schedules, not default ones, when a configuration cannot be read', async () => {
    const broken = await stores({ userConfig: '{ broken', fill: (db) => task(db, {}) });
    const first = await readDreamer(broken);
    assert.deepEqual([first.state, first.userConfig, tasksOf(first.projects[0], 'verify').schedule], ['partial', 'cannot_parse', null]);
    const linked = await stores({ fill: (db) => task(db, {}) });
    const outside = path.join(await temporaryRoot(), 'outside.jsonc');
    await fs.writeFile(outside, '{ "dreamer": { "tasks": { "verify": { "schedule": "9 9 * * *" } } } }');
    await fs.symlink(outside, path.join(linked.checkout, '.cortexkit', 'magic-context.jsonc'));
    const second = await readDreamer(linked);
    assert.deepEqual([second.state, second.projects[0].configState, tasksOf(second.projects[0], 'verify').schedule], ['partial', 'refused', null]);
  });

  test('hides the smart-note task when the user turns smart notes off', async () => {
    const names = async (userConfig: string) => (await readDreamer(await stores({ userConfig, fill: (db) => task(db, {}) })))
      .projects[0].tasks.map((entry: { task: string }) => entry.task);
    const off = await names('{ "smart_notes": { "enabled": false } }');
    assert.deepEqual([off.length, off.includes('evaluate-smart-notes')], [11, false]);
    assert.equal((await names('{ "smart_notes": { "enabled": true } }')).length, 12);
    assert.equal((await names('{ "smart_notes": { "enabled": "no" } }')).length, 12);
  });

  test('reads magic-context.json when there is no .jsonc file, as Magic Context does', async () => {
    const paths = await stores({ fill: (db) => task(db, {}) });
    await fs.writeFile(paths.magicContextUserConfig.slice(0, -1), '{ "smart_notes": { "enabled": false } }');
    await fs.rm(paths.magicContextUserConfig, { force: true });
    const result = await readDreamer(paths);
    assert.deepEqual([result.userConfig, result.projects[0].tasks.length], ['ready', 11]);
  });

  test('reads a hostile configuration file in one pass', async () => {
    for (const userConfig of ['/*'.repeat(120_000), '"' + '\\"'.repeat(120_000)]) {
      const paths = await stores({ userConfig, fill: (db) => task(db, {}) });
      const started = performance.now();
      const result = await readDreamer(paths);
      assert.equal(result.userConfig, 'cannot_parse');
      assert.ok(performance.now() - started < 2_000);
    }
  });

  test('shows missing tables as unavailable', async () => {
    const result = await readDreamer(await stores({ schema: 'CREATE TABLE other (id INTEGER)' }));
    assert.deepEqual([result.state, result.lease, result.projects], ['unsupported', null, null]);
    const onlyState = await readDreamer(await stores({ schema: 'CREATE TABLE dream_state (key TEXT, value TEXT)' }));
    assert.deepEqual([onlyState.state, onlyState.lease, onlyState.projects], ['partial', { holder: null, lastRunAt: null }, null]);
  });
});

describe('dashboard dream runs', () => {
  test('returns the 50 newest runs with their tokens', async () => {
    const paths = await stores({ fill: (db) => {
      for (let id = 1; id <= 55; id += 1) run(db, id);
      const spend = db.prepare('INSERT INTO subagent_invocations VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
      spend.run('ses_child', 'dreamer', 'verify', BASE + 55_000, 1, 2, 3, 4);
      spend.run('ses_child', 'dreamer', 'verify', BASE + 55_100, 10, 20, 30, 40);
      spend.run('ses_child', 'historian', 'verify', BASE + 55_100, 999, 999, 999, 999);
      spend.run('ses_other', 'dreamer', 'verify', BASE + 54_100, 5, 0, 0, 0);
      db.exec("UPDATE dream_runs SET parent_session_id = 'ses_child' WHERE id = 54");
    } });
    const result = await readDreamRuns(paths);
    assert.ok(parseDto(dreamRunsSchema, JSON.stringify(result)));
    assert.deepEqual([result.state, result.runs.length, result.runs[0].id, result.runs.at(-1).id], ['ready', 50, 55, 6]);
    assert.equal(result.runs[0].projectName, 'Zeta');
    assert.equal(result.runs[0].durationMs, 500);
    assert.deepEqual(result.runs[0].tasks[0].tokens, { total: 110, input: 11, output: 22, cacheRead: 33, cacheWrite: 44 });
    // A run with a session counts only that session.
    assert.equal(result.runs[1].tasks[0].tokens, null);
  });

  test('filters by project identity and redacts every task text', async () => {
    const paths = await stores({ fill: (db) => {
      run(db, 1, { project_path: OTHER, tasks_failed: 1, memory_changes_json: '{"written":2,"writtenIds":[1,2]}', tasks_json: JSON.stringify([{
        name: 'verify', durationMs: 1, resultChars: 0, status: 'failed', error: `bad password=${SECRET}`, progress: `${'x '.repeat(3000)}`,
        skipReason: `token=${SECRET}`, extra: SECRET,
        failure: { failure_class: 'auth', model_attempted: 'm', provider_error: `Authorization: Bearer ${SECRET}`, timeout_ms: null, child_session_id: 'ses_x' },
        backlog: { pendingAtStart: 3, totalAtStart: 4, pendingAtEnd: 1, totalAtEnd: 4, processed: 2 },
      }]) });
      run(db, 2);
    } });
    const result = await readDreamRuns(paths, { project: OTHER });
    assert.deepEqual(result.runs.map((entry: { id: number }) => entry.id), [1]);
    const [only] = result.runs;
    assert.deepEqual(only.memoryChanges, { written: 2, deleted: null, archived: null, merged: null });
    assert.deepEqual(only.tasks[0].backlog, { pendingAtStart: 3, totalAtStart: 4, pendingAtEnd: 1, totalAtEnd: 4, processed: 2 });
    assert.equal(only.tasks[0].failure.failureClass, 'auth');
    assert.equal(only.tasks[0].progress.length, 4000);
    assert.equal(only.projectName, 'git:bbbbbbbbbb…');
    assert.equal(JSON.stringify(result).includes(SECRET), false);
  });

  test('redacts before it cuts a long text', async () => {
    const paths = await stores({ fill: (db) => run(db, 1, { tasks_json: JSON.stringify([{ name: 'verify', error: `${'y '.repeat(1995)}api_key=${SECRET}` }]) }) });
    const [only] = (await readDreamRuns(paths)).runs;
    assert.equal(only.tasks[0].error.includes(SECRET.slice(0, 2)), false);
  });

  test('marks an unreadable task list and missing token table as unavailable', async () => {
    const damaged = await readDreamRuns(await stores({ fill: (db) => run(db, 1, { tasks_json: 'not json' }) }));
    assert.deepEqual([damaged.state, damaged.runs[0].tasks], ['partial', null]);
    const noTokens = await readDreamRuns(await stores({ fill: (db) => { run(db, 1); db.exec('DROP TABLE subagent_invocations'); } }));
    assert.deepEqual([noTokens.state, noTokens.runs[0].tasks[0].tokens], ['partial', null]);
    const none = await readDreamRuns(await stores({ schema: 'CREATE TABLE other (id INTEGER)' }));
    assert.deepEqual([none.state, none.runs], ['unsupported', null]);
  });
});

describe('dashboard dream run changes', () => {
  const memory = (db: DatabaseSync, id: number, row: Record<string, SQLInputValue> = {}) => insert(db, 'memories', {
    id, project_path: GIT, category: 'NAMING', content: `note ${id}`, status: 'active', created_at: 1, updated_at: 1, superseded_by_memory_id: null, ...row,
  });

  test('returns the memories that a run recorded, in its order', async () => {
    const paths = await stores({ fill: (db) => {
      memory(db, 1, { content: `password=${SECRET}` });
      memory(db, 2);
      run(db, 1, { memory_changes_json: '{"writtenIds":[2,99,1],"archivedIds":[],"mergedIds":[2]}' });
    } });
    const result = await readDreamRunChanges(paths.magicContextDatabase, 1);
    assert.ok(parseDto(dreamRunChangesSchema, JSON.stringify(result)));
    assert.equal(result.approximate, false);
    assert.deepEqual([result.changes.written.map((entry: { id: number }) => entry.id), result.changes.merged.length], [[2, 1], 1]);
    assert.equal(JSON.stringify(result).includes(SECRET), false);
  });

  test('finds changes by the time of a run that recorded counts only', async () => {
    const inside = BASE + 1100;
    const paths = await stores({ fill: (db) => {
      memory(db, 1, { created_at: inside, updated_at: inside });
      memory(db, 2, { created_at: inside, updated_at: inside, status: 'archived' });
      memory(db, 3, { created_at: inside, updated_at: inside, status: 'archived', superseded_by_memory_id: 1 });
      memory(db, 4, { created_at: inside, updated_at: inside, project_path: OTHER });
      memory(db, 5);
      run(db, 1, { memory_changes_json: '{"written":1}' });
    } });
    const result = await readDreamRunChanges(paths.magicContextDatabase, 1);
    const listed = (entries: { id: number }[]) => entries.map((entry) => entry.id);
    assert.deepEqual([result.approximate, listed(result.changes.written), listed(result.changes.archived), listed(result.changes.merged)], [true, [1], [2], [3]]);
  });

  test('tells an unknown run from a database without runs', async () => {
    const paths = await stores();
    const unknown = await readDreamRunChanges(paths.magicContextDatabase, 7);
    assert.deepEqual([unknown.state, unknown.changes], ['ready', null]);
    const none = await readDreamRunChanges((await stores({ schema: 'CREATE TABLE other (id INTEGER)' })).magicContextDatabase, 7);
    assert.deepEqual([none.state, none.changes], ['unsupported', null]);
  });
});

describe('dashboard dreamer routes', () => {
  test('takes only fixed, checked parameters', async () => {
    assert.deepEqual(Object.keys(dreamerRoutes), ['/dashboard/dreamer', '/dashboard/dreamer/runs', '/dashboard/dreamer/changes']);
    assert.ok(dreamerRoutes['/dashboard/dreamer/runs'].params.project(GIT));
    assert.equal(dreamerRoutes['/dashboard/dreamer'].params.project('../x'), false);
    assert.equal(dreamerRoutes['/dashboard/dreamer/changes'].params.run('1; DROP'), false);
    assert.deepEqual(dreamerRoutes['/dashboard/dreamer/changes'].required, ['run']);
    const paths = await stores({ fill: (db) => run(db, 3) });
    assert.equal((await dreamerRoutes['/dashboard/dreamer/runs'].read({ paths }, {})).runs[0].id, 3);
    assert.ok((await dreamerRoutes['/dashboard/dreamer/changes'].read({ paths }, { run: '3' })).changes);
  });
});

describe('answer size', () => {
  test('cuts the schedules of many projects to the size the host takes', async () => {
    const paths = await stores({ fill: (db) => {
      for (let n = 0; n < 200; n += 1) {
        for (const name of ['verify', 'curate', 'map-memories', 'verify-broad', 'compress-cues', 'classify-memories',
          'retrospective', 'maintain-docs', 'evaluate-smart-notes', 'review-user-memories', 'promote-primers']) {
          task(db, { project_path: `git:${n.toString(16).padStart(40, '0')}`, task: name, last_error: 'x'.repeat(4_000) });
        }
      }
    } });
    assertCutToHostLimit(await readDreamer(paths));
  });

  test('counts every text of a run', async () => {
    const paths = await stores({ fill: (db) => {
      const tasks = Array.from({ length: 40 }, (_, n) => ({ name: `t${n}`, failure: { model_attempted: 'x'.repeat(4_000) } }));
      for (let n = 1; n <= 50; n += 1) run(db, n, { tasks_json: JSON.stringify(tasks) });
    } });
    assertCutToHostLimit(await readDreamRuns(paths));
  });

  test('counts the bytes of the changed memories', async () => {
    const paths = await stores({ fill: (db) => {
      const ids = Array.from({ length: 1_000 }, (_, n) => n + 1);
      for (const id of ids) insert(db, 'memories', { id, project_path: GIT, category: 'c', content: WIDE.repeat(3_000), status: 'active' });
      run(db, 1, { memory_changes_json: JSON.stringify({ writtenIds: ids.slice(0, 500), archivedIds: ids.slice(500) }) });
    } });
    assertCutToHostLimit(await readDreamRunChanges(paths.magicContextDatabase, 1));
  });
});

describe('cut change lists', () => {
  const memory = (db: DatabaseSync, id: number, row: Record<string, SQLInputValue> = {}) => insert(db, 'memories', {
    id, project_path: GIT, category: 'c', content: 'x', status: 'active', created_at: 0, updated_at: 0, ...row,
  });

  test('says that recorded IDs beyond 500 were left out', async () => {
    const paths = await stores({ fill: (db) => {
      const ids = Array.from({ length: 501 }, (_, n) => n + 1);
      for (const id of ids) memory(db, id);
      run(db, 1, { memory_changes_json: JSON.stringify({ writtenIds: ids }) });
    } });
    const result = await readDreamRunChanges(paths.magicContextDatabase, 1);
    assert.deepEqual([result.changes!.written.length, result.truncated], [500, true]);
  });

  test('says that the search by time stopped at its row limit', async () => {
    const paths = await stores({ fill: (db) => {
      run(db, 1);
      // Touched during the run without being written, merged or archived, and one real change after them.
      for (let id = 1; id <= 1_500; id += 1) memory(db, id, { updated_at: BASE + 1_100 });
      memory(db, 1_501, { created_at: BASE + 1_100 });
    } });
    const result = await readDreamRunChanges(paths.magicContextDatabase, 1);
    assert.deepEqual([result.approximate, result.truncated], [true, true]);
  });
});
