import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { compartmentsSchema, sessionDetailSchema, sessionFactsSchema, sessionNotesSchema, sessionsSchema } from '../dashboard-records-shared.js';
import { parseDto } from '../dashboard-shared.js';
import { assertCutToHostLimit, insert, WIDE, removeRoots, temporaryRoot, watchStatements } from './dashboard-fixtures.js';
import {
  readCompartments, readSessionDetail, readSessionFacts, readSessionList, readSessionNotes, sessionRoutes,
} from './dashboard-session-detail.js';

afterEach(removeRoots);

const SECRET = 'Zq9fK2mXv7';
const GIT = `git:${'a'.repeat(40)}`;
const OTHER = `git:${'b'.repeat(40)}`;
const T = 1_790_000_000_000;

const CONTEXT = `
  CREATE TABLE session_projects (session_id TEXT, harness TEXT, project_path TEXT);
  CREATE TABLE session_meta (session_id TEXT PRIMARY KEY, harness TEXT, is_subagent INTEGER, last_response_time INTEGER,
    cache_ttl TEXT, counter INTEGER, last_nudge_tokens INTEGER, last_nudge_band TEXT, last_context_percentage REAL,
    last_input_tokens INTEGER, compartment_in_progress INTEGER, system_prompt_hash TEXT, memory_block_count INTEGER,
    new_work_tokens INTEGER, total_input_tokens INTEGER, system_prompt_tokens INTEGER, memory_block_cache TEXT,
    cached_m0_bytes BLOB, cached_m1_bytes BLOB);
  CREATE TABLE compartments (id INTEGER PRIMARY KEY, session_id TEXT, sequence INTEGER, start_message INTEGER, end_message INTEGER,
    start_message_id TEXT, end_message_id TEXT, title TEXT, content TEXT, created_at INTEGER, importance INTEGER,
    episode_type TEXT, p1 TEXT, p2 TEXT, p3 TEXT, p4 TEXT, legacy INTEGER);
  CREATE TABLE session_facts (id INTEGER PRIMARY KEY, session_id TEXT, category TEXT, content TEXT, created_at INTEGER, updated_at INTEGER);
  CREATE TABLE notes (id INTEGER PRIMARY KEY, type TEXT, status TEXT, content TEXT, session_id TEXT, project_path TEXT,
    surface_condition TEXT, created_at INTEGER, updated_at INTEGER, last_checked_at INTEGER, ready_at INTEGER, ready_reason TEXT);
  CREATE TABLE subagent_invocations (id INTEGER PRIMARY KEY, session_id TEXT, harness TEXT, subagent TEXT, task TEXT,
    provider_id TEXT, model_id TEXT, started_at INTEGER, ended_at INTEGER, status TEXT, input_tokens INTEGER,
    output_tokens INTEGER, cache_read_tokens INTEGER, cache_write_tokens INTEGER, error TEXT, parent_invocation_id INTEGER);
  CREATE TABLE historian_runs (session_id TEXT);
  CREATE TABLE memories (id INTEGER PRIMARY KEY, project_path TEXT, status TEXT);
`;

const OPENCODE = `
  CREATE TABLE project (id TEXT, name TEXT, worktree TEXT);
  CREATE TABLE session_v2 (id TEXT PRIMARY KEY, project_id TEXT, parent_id TEXT, title TEXT, directory TEXT,
    time_updated INTEGER, time_archived INTEGER);
  CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, data TEXT);
`;

type Row = Record<string, SQLInputValue>;
type Fill = (context: DatabaseSync, openCode: DatabaseSync) => void;

const stores = async (fill: Fill = () => undefined, contextSchema = CONTEXT) => {
  const root = await temporaryRoot();
  const paths = { magicContextDatabase: path.join(root, 'context.db'), openCodeDatabase: path.join(root, 'opencode.db') };
  const context = new DatabaseSync(paths.magicContextDatabase);
  const openCode = new DatabaseSync(paths.openCodeDatabase);
  context.exec(contextSchema);
  openCode.exec(OPENCODE);
  fill(context, openCode);
  context.close();
  openCode.close();
  return paths;
};

const session = (context: DatabaseSync, openCode: DatabaseSync, id: string, row: Row = {}, identity = GIT) => {
  insert(openCode, 'session_v2', { id, project_id: 'p1', title: `title ${id}`, directory: '/srv/alpha', time_updated: T, ...row });
  if (identity) insert(context, 'session_projects', { session_id: id, harness: 'opencode2', project_path: identity });
};

const listed = () => stores((context, openCode) => {
  insert(openCode, 'project', { id: 'p1', name: 'Alpha', worktree: '/srv/alpha' });
  session(context, openCode, 'ses_old', { time_updated: T - 10 });
  session(context, openCode, 'ses_new', { title: `fix api_key=${SECRET}`, time_updated: T + 10 });
  session(context, openCode, 'ses_sub');
  session(context, openCode, 'ses_archived', { time_archived: T });
  session(context, openCode, 'ses_beta', { project_id: null, directory: '/srv/beta' }, OTHER);
  insert(context, 'session_meta', { session_id: 'ses_sub', harness: 'opencode2', is_subagent: 1 });
  insert(context, 'memories', { id: 1, project_path: GIT, status: 'active' });
});

const ids = (result: { sessions: { id: string }[] | null }) => result.sessions?.map((entry) => entry.id);

describe('dashboard session list', () => {
  test('lists sessions newest first without archived and subagent sessions', async () => {
    const result = await readSessionList(await listed());
    assert.ok(parseDto(sessionsSchema, JSON.stringify(result)));
    assert.deepEqual([result.state, ids(result), result.total, result.hasMore], ['ready', ['ses_new', 'ses_beta', 'ses_old'], 3, false]);
    assert.deepEqual(result.sessions.map((entry: any) => entry.projectName), ['Alpha', 'beta', 'Alpha']);
    assert.equal(JSON.stringify(result).includes(SECRET), false);
  });

  test('filters by project, harness, search and subagents', async () => {
    const paths = await listed();
    assert.deepEqual(ids(await readSessionList(paths, { project: OTHER })), ['ses_beta']);
    assert.deepEqual(ids(await readSessionList(paths, { harness: 'opencode' })), []);
    assert.deepEqual(ids(await readSessionList(paths, { search: ' BETA ' })), ['ses_beta']);
    assert.deepEqual(ids(await readSessionList(paths, { search: 'ses_ol' })), ['ses_old']);
    assert.deepEqual(ids(await readSessionList(paths, { subagents: true })), ['ses_new', 'ses_sub', 'ses_beta', 'ses_old']);
  });

  test('cannot be used to find a hidden credential', async () => {
    assert.deepEqual(ids(await readSessionList(await listed(), { search: SECRET.slice(0, 4) })), []);
  });

  test('offers the projects of memories as filter choices', async () => {
    assert.deepEqual((await readSessionList(await listed())).projects, [{ identity: GIT, label: 'Alpha', path: '/srv/alpha' }]);
  });

  test('reads the session tables once and lets other work run between the list and the filter choices', async () => {
    const paths = await listed();
    const watch = watchStatements();
    const result = await readSessionList(paths, {}).finally(watch.stop);
    assert.deepEqual(result.projects?.map((project) => project.identity), [GIT]);
    const reads = watch.calls.filter((call) => call.sql.includes('FROM session_v2 s'));
    assert.equal(reads.length, 1);
    assert.ok(watch.calls.find((call) => call.sql.includes('FROM memories'))!.turn > reads[0]!.turn, 'no turn after the sessions were read');
  });

  test('returns pages of 50', async () => {
    const paths = await stores((context, openCode) => {
      for (let n = 1; n <= 51; n += 1) session(context, openCode, `ses_${String(n).padStart(2, '0')}`, { time_updated: T + n });
    });
    const first = await readSessionList(paths);
    assert.deepEqual([first.sessions.length, first.total, first.hasMore, first.sessions[0].id], [50, 51, true, 'ses_51']);
    const second = await readSessionList(paths, { offset: 50 });
    assert.deepEqual([ids(second), second.hasMore], [['ses_01'], false]);
  });

  test('tells a missing database from an empty one', async () => {
    const paths = await stores();
    assert.deepEqual([(await readSessionList(paths)).sessions, (await readSessionList(paths)).total], [[], 0]);
    const missing = await readSessionList({ ...paths, openCodeDatabase: path.join(await temporaryRoot(), 'none.db') });
    assert.deepEqual([missing.state, missing.sessions, missing.total], ['missing', null, null]);
  });
});

const detailed = () => stores((context, openCode) => {
  insert(openCode, 'project', { id: 'p1', name: 'Alpha', worktree: '/srv/alpha' });
  session(context, openCode, 'ses_one');
  session(context, openCode, 'ses_two');
  const message = (id: string, sid: string, type: string, seq: number, data: object) =>
    insert(openCode, 'session_message', { id, session_id: sid, type, seq, time_created: T + seq, data: JSON.stringify(data) });
  message('msg_1', 'ses_one', 'user', 1, { text: 'hello' });
  message('msg_2', 'ses_one', 'assistant', 2, { content: [], tokens: { input: 1 } });
  message('msg_3', 'ses_one', 'assistant', 3, { content: [] });
  message('msg_4', 'ses_two', 'user', 1, { text: 'other' });
  insert(context, 'session_meta', {
    session_id: 'ses_one', harness: 'opencode2', is_subagent: 0, last_response_time: T, cache_ttl: '5m', counter: 7,
    last_nudge_tokens: 10, last_nudge_band: 'none', last_context_percentage: 42.5, last_input_tokens: 1000,
    compartment_in_progress: 1, system_prompt_hash: 'abc', memory_block_count: 3, new_work_tokens: 5,
    total_input_tokens: 2000, system_prompt_tokens: 100, memory_block_cache: 'm'.repeat(40),
    cached_m0_bytes: Buffer.from(`x<session-history>${'h'.repeat(63)}</session-history>y`),
    cached_m1_bytes: Buffer.from('<new-compartments></new-compartments>'),
  });
  for (const [id, sid, sequence] of [[1, 'ses_one', 1], [2, 'ses_one', 2], [3, 'ses_two', 1]] as const) {
    insert(context, 'compartments', {
      id, session_id: sid, sequence, start_message: 1, end_message: 2, start_message_id: 'msg_1', end_message_id: 'msg_2',
      title: `part ${id}`, content: `did ${id}`, created_at: T, importance: null, episode_type: 'fix',
      p1: `api_key=${SECRET}`, p2: null, p3: null, p4: null, legacy: null,
    });
  }
  insert(context, 'session_facts', { id: 1, session_id: 'ses_one', category: 'B', content: 'second', created_at: T, updated_at: T });
  insert(context, 'session_facts', { id: 2, session_id: 'ses_one', category: 'A', content: `token=${SECRET}`, created_at: T, updated_at: T });
  insert(context, 'session_facts', { id: 3, session_id: 'ses_two', category: 'A', content: 'not mine', created_at: T, updated_at: T });
  const note = (id: number, row: Row) => insert(context, 'notes', {
    id, type: 'session', status: 'active', content: `note ${id}`, session_id: 'ses_one', project_path: null,
    surface_condition: null, created_at: T + id, updated_at: T + id, last_checked_at: null, ready_at: null, ready_reason: null, ...row,
  });
  note(1, {});
  note(2, { content: `password=${SECRET}` });
  note(3, { status: 'dismissed' });
  note(4, { session_id: 'ses_two' });
  note(5, { type: 'smart', status: 'ready', session_id: null, project_path: GIT, ready_reason: 'done' });
  note(6, { type: 'smart', status: 'dismissed', session_id: null, project_path: GIT });
  note(7, { type: 'smart', status: 'pending', session_id: null, project_path: OTHER });
  const run = (id: number, row: Row) => insert(context, 'subagent_invocations', {
    id, session_id: 'ses_one', harness: 'opencode2', subagent: 'historian', task: null, provider_id: 'p', model_id: 'm',
    started_at: T + id, ended_at: T + id + 1000, status: 'completed', input_tokens: 10, output_tokens: 2,
    cache_read_tokens: 4, cache_write_tokens: 1, error: null, parent_invocation_id: null, ...row,
  });
  run(1, {});
  run(2, { subagent: 'dreamer' });
  run(3, { subagent: 'recomp', status: 'failed', error: `bad api_key=${SECRET}`, parent_invocation_id: 1 });
  run(4, { session_id: 'ses_two' });
  insert(context, 'historian_runs', { session_id: 'ses_one' });
});

describe('dashboard session detail', () => {
  test('gives the header, meta, token breakdown, Historian table and overhead without message text', async () => {
    const result = await readSessionDetail(await detailed(), 'ses_one');
    assert.ok(parseDto(sessionDetailSchema, JSON.stringify(result)));
    const { session: found } = result;
    assert.deepEqual([result.state, found.harness, found.project, found.projectName, found.path], ['ready', 'opencode2', GIT, 'Alpha', '/srv/alpha']);
    assert.deepEqual([found.messagesCount, found.cacheEventsCount, found.historianRuns], [3, 1, 1]);
    assert.deepEqual([found.compartmentCount, found.factCount, found.noteCount, found.smartNoteCount], [2, 2, 2, 1]);
    assert.deepEqual([found.meta.counter, found.meta.contextPercentage, found.meta.cacheTtl, found.meta.compartmentInProgress], [7, 42.5, '5m', true]);
    // History block 100 bytes and new compartments 37 bytes, at four bytes a token.
    assert.deepEqual(found.tokens, { totalInput: 1000, systemPrompt: 100, compartments: 35, facts: 0, memories: 10,
      conversation: 855, compartmentCount: 2, factCount: 2, memoryCount: 3 });
    assert.deepEqual(found.historian.map((entry: any) => [entry.id, entry.subagent, entry.parent]), [[3, 'recomp', 1], [1, 'historian', null]]);
    assert.deepEqual(found.overhead.map((entry: any) => [entry.subagent, entry.invocations]), [['dreamer', 1], ['historian', 1], ['recomp', 1]]);
    assert.deepEqual(found.unavailable, []);
    const body = JSON.stringify(result);
    for (const hidden of [SECRET, 'hello', 'hhhh', 'mmmm', 'did 1', 'second', 'note 1']) assert.equal(body.includes(hidden), false, hidden);
  });

  test('counts the requests of a long session in small batches and lets other work run', async () => {
    const paths = await stores((context, openCode) => {
      session(context, openCode, 'ses_long');
      for (let n = 0; n < 90; n += 1) insert(openCode, 'session_message', { id: `msg_${n}`, session_id: 'ses_long',
        type: n < 70 ? 'assistant' : 'user', seq: n, time_created: T + n, data: JSON.stringify(n % 10 === 0 ? {} : { tokens: { total: 1 } }) });
      insert(openCode, 'session_message', { id: 'other', session_id: 'ses_other', type: 'assistant', seq: 1, time_created: T,
        data: JSON.stringify({ tokens: {} }) });
    });
    const watch = watchStatements();
    const found = (await readSessionDetail(paths, 'ses_long').finally(watch.stop)).session!;
    assert.deepEqual([found.messagesCount, found.cacheEventsCount], [90, 63]);
    const counting = watch.calls.filter((call) => call.sql.includes('$.tokens'));
    // Every message is listed, the 20 of the user too: 90 in all.
    assert.deepEqual(counting.map((call) => JSON.parse(call.values[0] as string).length), [25, 25, 25, 15]);
    assert.ok(counting.every((call, index) => index === 0 || call.turn > counting[index - 1]!.turn), 'no turn between two batches');
  });

  test('lists the messages to count from an index, without reading their rows', async () => {
    const paths = await stores((context, openCode) => {
      // The two indexes that OpenCode 2 has on its messages.
      openCode.exec(`CREATE INDEX by_type ON session_message (session_id, type, seq);
        CREATE INDEX by_time ON session_message (session_id, time_created, id);`);
      session(context, openCode, 'ses_a');
    });
    const watch = watchStatements();
    await readSessionDetail(paths, 'ses_a').finally(watch.stop);
    const list = watch.calls.find((call) => call.sql.startsWith('SELECT id FROM session_message'))!;
    const openCode = new DatabaseSync(paths.openCodeDatabase, { readOnly: true });
    const plan = openCode.prepare(`EXPLAIN QUERY PLAN ${list.sql}`).all('ses_a').map((row) => row.detail).join(' ');
    openCode.close();
    assert.match(plan, /USING COVERING INDEX/);
  });

  test('counts the requests of an OpenCode 1 session', async () => {
    const paths = await stores((context, openCode) => {
      openCode.exec(`CREATE TABLE session (id TEXT PRIMARY KEY, project_id TEXT, parent_id TEXT, title TEXT, directory TEXT, time_updated INTEGER);
        CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, data TEXT);`);
      insert(openCode, 'session', { id: 'ses_v1', title: 'old', directory: '/srv/alpha', time_updated: T });
      for (const [n, data] of [{ role: 'assistant', tokens: { total: 5 } }, { role: 'assistant', tokens: { total: 0 } }, { role: 'user' }].entries()) {
        insert(openCode, 'message', { id: `msg_${n}`, session_id: 'ses_v1', time_created: T + n, data: JSON.stringify(data) });
      }
    });
    const found = (await readSessionDetail(paths, 'ses_v1')).session!;
    assert.deepEqual([found.harness, found.messagesCount, found.cacheEventsCount], ['opencode', 3, 1]);
  });

  test('lists and opens a session of both stores once, from OpenCode 2', async () => {
    const paths = await stores((context, openCode) => {
      openCode.exec(`CREATE TABLE session (id TEXT PRIMARY KEY, project_id TEXT, parent_id TEXT, title TEXT, directory TEXT, time_updated INTEGER);
        CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, data TEXT);`);
      insert(openCode, 'session', { id: 'ses_a', title: 'old copy', directory: '/srv/alpha', time_updated: T - 1 });
      insert(openCode, 'message', { id: 'msg_old', session_id: 'ses_a', time_created: T, data: JSON.stringify({ role: 'user' }) });
      session(context, openCode, 'ses_a', { title: 'migrated' });
    });
    const list = await readSessionList(paths, {});
    assert.deepEqual(list.sessions!.map((entry) => [entry.id, entry.harness, entry.title]), [['ses_a', 'opencode2', 'migrated']]);
    const found = (await readSessionDetail(paths, 'ses_a')).session!;
    assert.deepEqual([found.harness, found.messagesCount], ['opencode2', 0]);
  });

  test('answers an unknown session with no session', async () => {
    const result = await readSessionDetail(await detailed(), 'ses_none');
    assert.deepEqual([result.state, result.session], ['ready', null]);
  });

  test('pages the compartments newest sequence first, with times and hidden credentials', async () => {
    const result = await readCompartments(await detailed(), 'ses_one');
    assert.ok(parseDto(compartmentsSchema, JSON.stringify(result)));
    assert.deepEqual(result.compartments.map((entry: any) => entry.sequence), [2, 1]);
    const [first] = result.compartments;
    assert.deepEqual([first.importance, first.legacy, first.startTime, first.endTime, first.cut],
      [50, false, new Date(T + 1).toISOString(), new Date(T + 2).toISOString(), false]);
    assert.equal(JSON.stringify(result).includes(SECRET), false);
  });

  test('pages compartments by 100 and cuts a long text after hiding credentials', async () => {
    const paths = await stores((context) => {
      for (let n = 1; n <= 101; n += 1) {
        insert(context, 'compartments', { id: n, session_id: 'ses_one', sequence: n, title: 't', created_at: T,
          content: n === 101 ? `${'x'.repeat(15_990)} api_key=${SECRET} end` : 'short' });
      }
    });
    const first = await readCompartments(paths, 'ses_one');
    assert.deepEqual([first.compartments.length, first.hasMore, first.compartments[0].cut], [100, true, true]);
    assert.equal(Array.from(first.compartments[0].content).length, 16_000);
    assert.equal(JSON.stringify(first).includes(SECRET.slice(0, 3)), false);
    const second = await readCompartments(paths, 'ses_one', 100);
    assert.deepEqual([second.compartments.map((entry: any) => entry.sequence), second.hasMore], [[1], false]);
  });

  test('lets other work run while it hides credentials in a long page', async () => {
    const paths = await stores((context) => {
      for (let n = 1; n <= 40; n += 1) {
        insert(context, 'compartments', { id: n, session_id: 'ses_a', sequence: n, title: `t${n}`, content: 'c' });
        insert(context, 'session_facts', { id: n, session_id: 'ses_a', category: 'c', content: `f${n}`, created_at: n, updated_at: n });
        insert(context, 'notes', { id: n, type: 'session', status: 'active', session_id: 'ses_a', content: `n${n}`, created_at: n, updated_at: n });
      }
    });
    for (const [table, read] of [['FROM compartments', readCompartments], ['FROM session_facts', readSessionFacts], ['FROM notes', readSessionNotes]] as const) {
      const watch = watchStatements();
      const result = await read(paths, 'ses_a').finally(watch.stop);
      assert.equal(result.state, 'ready');
      const after = watch.turns() - watch.calls.find((call) => call.sql.includes(table))!.turn;
      assert.ok(after >= 3, `${table}: ${after} turns after the rows were read`);
    }
  });

  test('orders facts by category, and notes and smart notes as the dashboard does', async () => {
    const paths = await detailed();
    const facts = await readSessionFacts(paths, 'ses_one');
    assert.ok(parseDto(sessionFactsSchema, JSON.stringify(facts)));
    assert.deepEqual(facts.facts.map((entry: any) => entry.id), [2, 1]);
    const notes = await readSessionNotes(paths, 'ses_one');
    assert.ok(parseDto(sessionNotesSchema, JSON.stringify(notes)));
    assert.deepEqual(notes.notes.map((entry: any) => entry.id), [2, 1]);
    const smart = await readSessionNotes(paths, 'ses_one', { smart: true });
    assert.deepEqual(smart.notes.map((entry: any) => [entry.id, entry.status, entry.readyReason]), [[5, 'ready', 'done']]);
    assert.equal(JSON.stringify([facts, notes, smart]).includes(SECRET), false);
  });

  // The dashboard sorts these by time only, so SQLite gives equal times in the order of the IDs.
  test('lists facts, session notes and Historian runs with equal times in ID order', async () => {
    const paths = await stores((context, openCode) => {
      session(context, openCode, 'ses_one');
      for (const id of [1, 2, 3]) {
        insert(context, 'session_facts', { id, session_id: 'ses_one', category: 'c', content: `f${id}`, created_at: 5, updated_at: 5 });
        insert(context, 'notes', { id, type: 'session', status: 'active', session_id: 'ses_one', content: `n${id}`, created_at: 5, updated_at: 5 });
        insert(context, 'subagent_invocations', { id, session_id: 'ses_one', subagent: 'historian', started_at: 5, status: 'completed' });
      }
    });
    const ids = (entries: any[]) => entries.map((entry) => entry.id);
    assert.deepEqual(ids((await readSessionFacts(paths, 'ses_one')).facts), [1, 2, 3]);
    assert.deepEqual(ids((await readSessionNotes(paths, 'ses_one')).notes), [1, 2, 3]);
    assert.deepEqual(ids((await readSessionDetail(paths, 'ses_one')).session.historian as any[]), [1, 2, 3]);
  });

  test('shows missing tables and columns as unavailable', async () => {
    const paths = await stores((context, openCode) => session(context, openCode, 'ses_one'),
      `CREATE TABLE session_projects (session_id TEXT, harness TEXT, project_path TEXT);
       CREATE TABLE session_meta (session_id TEXT, harness TEXT, counter INTEGER);
       INSERT INTO session_meta VALUES ('ses_one', 'opencode2', 0)`);
    const detail = await readSessionDetail(paths, 'ses_one');
    assert.ok(parseDto(sessionDetailSchema, JSON.stringify(detail)));
    const { session: found } = detail;
    assert.equal(detail.state, 'partial');
    assert.deepEqual([found.historianRuns, found.compartmentCount, found.factCount, found.noteCount, found.historian, found.overhead, found.tokens],
      [null, null, null, null, null, null, null]);
    assert.deepEqual([found.meta.counter, found.meta.inputTokens, found.meta.cacheTtl], [0, null, null]);
    assert.deepEqual(found.unavailable, ['historianRuns', 'compartments', 'facts', 'notes', 'historian', 'tokens']);
    for (const read of [readCompartments, readSessionFacts, readSessionNotes]) {
      const result = await read(paths, 'ses_one');
      assert.equal(result.state, 'unsupported');
      assert.equal(result.compartments ?? result.facts ?? result.notes ?? null, null);
    }
  });
});

describe('dashboard session routes', () => {
  test('takes only fixed, checked parameters', () => {
    assert.deepEqual(Object.keys(sessionRoutes), ['/dashboard/sessions', '/dashboard/sessions/detail',
      '/dashboard/sessions/compartments', '/dashboard/sessions/facts', '/dashboard/sessions/notes']);
    const list = sessionRoutes['/dashboard/sessions'].params;
    assert.deepEqual(Object.keys(list), ['harness', 'project', 'search', 'subagents', 'offset']);
    assert.equal(list.harness('pi'), false);
    assert.equal(list.project('/etc'), false);
    assert.equal(list.search('x'.repeat(201)), false);
    assert.equal(list.subagents('yes'), false);
    for (const route of Object.keys(sessionRoutes).slice(1)) {
      assert.deepEqual(sessionRoutes[route].required, ['session']);
      assert.equal(sessionRoutes[route].params.session("x' OR 1=1"), false);
    }
  });

  test('hands the parameters to the reader', async () => {
    const result = await sessionRoutes['/dashboard/sessions/notes'].read({ paths: await detailed() }, { session: 'ses_one', smart: '1' });
    assert.deepEqual(result.notes.map((entry: any) => entry.id), [5]);
  });
});

describe('answer size', () => {
  test('counts the bytes of a page of sessions', async () => {
    const paths = await stores((context, openCode) => {
      for (let n = 0; n < 50; n += 1) session(context, openCode, `ses_${n}`, { title: WIDE.repeat(60_000) });
    });
    assertCutToHostLimit(await readSessionList(paths, {}) as { truncated: boolean });
  });

  test('counts the bytes of compartments and notes', async () => {
    const paths = await stores((context) => {
      for (let n = 1; n <= 100; n += 1) {
        insert(context, 'compartments', { id: n, session_id: 'ses_a', sequence: n, title: 't', content: WIDE.repeat(16_000), p1: WIDE.repeat(16_000) });
        insert(context, 'notes', { id: n, type: 'session', status: 'active', session_id: 'ses_a', content: WIDE.repeat(16_000),
          surface_condition: WIDE.repeat(16_000), created_at: n, updated_at: n });
      }
    });
    assertCutToHostLimit(await readCompartments(paths, 'ses_a'));
    assertCutToHostLimit(await readSessionNotes(paths, 'ses_a'));
  });
});
