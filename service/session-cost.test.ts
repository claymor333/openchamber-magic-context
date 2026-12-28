// The cost of a session and its subagents, from the session rows of an invented OpenCode database.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, test } from 'node:test';
import { readSessionCost, SESSION_TREE_LIMIT } from './session-cost.js';

type Row = [id: string, parent: string | null, cost: number | null];

const folders: string[] = [];
afterEach(async () => { for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true }); });

/** `table` is the session table: OpenCode 2 has `session_v2`, OpenCode 1 has `session`. */
const database = async (rows: Row[], table = 'session_v2', columns = 'id TEXT PRIMARY KEY, parent_id TEXT, cost REAL'): Promise<string> => {
  const folder = await mkdtemp(path.join(tmpdir(), 'mc-cost-'));
  folders.push(folder);
  const file = path.join(folder, 'opencode.db');
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE ${table} (${columns})`);
  const insert = db.prepare(`INSERT INTO ${table} (id, parent_id${columns.includes('cost') ? ', cost' : ''}) VALUES (?, ?${columns.includes('cost') ? ', ?' : ''})`);
  for (const [id, parent, cost] of rows) insert.run(...(columns.includes('cost') ? [id, parent, cost] : [id, parent]));
  db.close();
  return file;
};

const cost = async (rows: Row[], id = 'ses_root') => readSessionCost(await database(rows), id);

describe('the cost of a session', () => {
  test('adds the subagents of every level, and leaves out other sessions', async () => {
    assert.deepEqual(await cost([
      ['ses_root', null, 1.5], ['ses_a', 'ses_root', 0.25], ['ses_b', 'ses_a', 0.125], ['ses_c', 'ses_root', 1],
      ['ses_other', null, 40], ['ses_elsewhere', 'ses_other', 2],
    ]), { schemaVersion: 1, sessionId: 'ses_root', state: 'ready', total: 2.875, own: 1.5, subagents: 1.375, subagentCount: 3 });
  });

  test('has no total when one cost is unknown, and does not count it as zero', async () => {
    assert.deepEqual(await cost([['ses_root', null, 1], ['ses_a', 'ses_root', 1], ['ses_b', 'ses_a', null]]),
      { schemaVersion: 1, sessionId: 'ses_root', state: 'ready', total: null, own: null, subagents: null, subagentCount: 2 });
  });

  test('counts each session once when parent IDs run in a circle', async () => {
    const result = await cost([['ses_root', 'ses_b', 1], ['ses_a', 'ses_root', 2], ['ses_b', 'ses_a', 4]]);
    assert.deepEqual([result.total, result.own, result.subagents, result.subagentCount], [7, 1, 6, 2]);
  });

  test('has no total for more sessions than it reads', async () => {
    const rows: Row[] = [['ses_root', null, 1]];
    for (let index = 0; index < SESSION_TREE_LIMIT; index += 1) rows.push([`ses_${index}`, 'ses_root', 1]);
    const result = await cost(rows);
    assert.deepEqual([result.state, result.total], ['ready', null]);
  });

  test('has no values for a session that OpenCode does not know', async () => {
    assert.deepEqual(await cost([['ses_root', null, 1]], 'ses_none'),
      { schemaVersion: 1, sessionId: 'ses_none', state: 'ready', total: null, own: null, subagents: null, subagentCount: 0 });
  });

  test('reads the sessions of OpenCode 1 too', async () => {
    const file = await database([['ses_root', null, 3], ['ses_a', 'ses_root', 1]], 'session');
    assert.equal((await readSessionCost(file, 'ses_root')).total, 4);
  });

  test('has no total without a cost column', async () => {
    const file = await database([['ses_root', null, null]], 'session', 'id TEXT PRIMARY KEY, parent_id TEXT');
    const result = await readSessionCost(file, 'ses_root');
    assert.deepEqual([result.state, result.total], ['ready', null]);
  });

  test('says that it could not read, for a missing or a foreign database', async () => {
    assert.equal((await readSessionCost('/nonexistent/opencode.db', 'ses_root')).state, 'unavailable');
    const file = await database([], 'session_v2', 'id TEXT PRIMARY KEY, parent_id TEXT, cost REAL');
    const db = new DatabaseSync(file);
    db.exec('DROP TABLE session_v2');
    db.close();
    assert.equal((await readSessionCost(file, 'ses_root')).state, 'unavailable');
  });
});

/** A session row with what OpenCode stores of the link that OpenChamber makes, and of the archive. */
type LinkedRow = { id: string; cost: number; parent?: string; metadata?: unknown; archived?: boolean };

const linkedCost = async (rows: LinkedRow[], id = 'ses_root') => {
  const file = await database([], 'session_v2', 'id TEXT PRIMARY KEY, parent_id TEXT, cost REAL, metadata TEXT, time_archived INTEGER');
  const db = new DatabaseSync(file);
  const insert = db.prepare('INSERT INTO session_v2 VALUES (?, ?, ?, ?, ?)');
  for (const row of rows) {
    const metadata = row.metadata === undefined ? null : typeof row.metadata === 'string' ? row.metadata : JSON.stringify(row.metadata);
    insert.run(row.id, row.parent ?? null, row.cost, metadata, row.archived ? 1_798_290_000_000 : null);
  }
  db.close();
  const result = await readSessionCost(file, id);
  return [result.state, result.total, result.own, result.subagents, result.subagentCount];
};

const operator = (parentID: string, extra: Record<string, unknown> = {}) => ({ openchamber: { kind: 'operator-child', parentID, ...extra } });
const workflow = (parentID: string) => ({ openchamber: { kind: 'workflow-agent', parentID } });

describe('the sessions under a session, as OpenChamber counts them', () => {
  const root: LinkedRow = { id: 'ses_root', cost: 1 };

  test('counts a session that OpenChamber started for it, and a workflow agent, at every level and mixed with subagents', async () => {
    assert.deepEqual(await linkedCost([
      root,
      { id: 'ses_native', parent: 'ses_root', cost: 2 },
      { id: 'ses_started', metadata: operator('ses_root'), cost: 4 },
      { id: 'ses_agent', metadata: workflow('ses_root'), cost: 8 },
      { id: 'ses_under_native', metadata: operator('ses_native'), cost: 16 },
      { id: 'ses_under_started', parent: 'ses_started', cost: 32 },
      { id: 'ses_third', metadata: operator('ses_under_native'), cost: 64 },
      { id: 'ses_elsewhere', metadata: operator('ses_other'), cost: 1_000 },
    ]), ['ready', 127, 1, 126, 6]);
  });

  test('follows no other metadata', async () => {
    assert.deepEqual(await linkedCost([
      root,
      { id: 'ses_kind', metadata: { openchamber: { kind: 'lead-review', parentID: 'ses_root' } }, cost: 2 },
      { id: 'ses_no_kind', metadata: { openchamber: { parentID: 'ses_root' } }, cost: 4 },
      { id: 'ses_empty', metadata: operator(''), cost: 8 },
      { id: 'ses_prompted', metadata: { openchamber: { promptedBy: { sessionID: 'ses_root' } } }, cost: 16 },
      { id: 'ses_outside', metadata: { parentID: 'ses_root', kind: 'operator-child' }, cost: 32 },
      { id: 'ses_broken', metadata: '{"openchamber":{"parentID":"ses_root"', cost: 64 },
    ]), ['ready', 1, 1, 0, 0]);
  });

  test('leaves a session that another machine owns, and keeps one with an unreadable owner', async () => {
    const owner = { hub: 'hub', hubLabel: 'Hub', sessionId: 'ses_far' };
    assert.deepEqual(await linkedCost([
      root,
      { id: 'ses_far_owned', metadata: operator('ses_root', { remoteOwner: owner }), cost: 2 },
      { id: 'ses_bad_owner', metadata: operator('ses_root', { remoteOwner: { hub: '' } }), cost: 4 },
    ]), ['ready', 5, 1, 4, 1]);
  });

  test('takes the parent ID of the row before the link in the metadata', async () => {
    const rows: LinkedRow[] = [root, { id: 'ses_two', cost: 5 }, { id: 'ses_both', parent: 'ses_two', metadata: operator('ses_root'), cost: 2 }];
    assert.deepEqual(await linkedCost(rows), ['ready', 1, 1, 0, 0]);
    assert.deepEqual(await linkedCost(rows, 'ses_two'), ['ready', 7, 5, 2, 1]);
  });

  test('leaves out an archived session and all under it', async () => {
    assert.deepEqual(await linkedCost([
      root,
      { id: 'ses_old', parent: 'ses_root', archived: true, cost: 2 },
      { id: 'ses_old_started', metadata: operator('ses_root'), archived: true, cost: 4 },
      { id: 'ses_under_old', parent: 'ses_old', cost: 8 },
      { id: 'ses_live', parent: 'ses_root', cost: 16 },
    ]), ['ready', 17, 1, 16, 1]);
  });

  test('counts the archived sessions of an archived session, and not those of a session that is not archived', async () => {
    assert.deepEqual(await linkedCost([
      { id: 'ses_root', cost: 1, archived: true },
      { id: 'ses_old', parent: 'ses_root', archived: true, cost: 2 },
      { id: 'ses_under_old', metadata: operator('ses_old'), archived: true, cost: 4 },
      { id: 'ses_live', parent: 'ses_root', cost: 8 },
      { id: 'ses_old_under_live', parent: 'ses_live', archived: true, cost: 16 },
    ]), ['ready', 15, 1, 14, 3]);
  });

  test('leaves out a session that OpenChamber hides, and all under it', async () => {
    assert.deepEqual(await linkedCost([
      root,
      { id: 'ses_hidden', metadata: { hidden: true, ...operator('ses_root') }, cost: 2 },
      { id: 'ses_hidden_native', parent: 'ses_root', metadata: { hidden: true }, cost: 4 },
      { id: 'ses_under_hidden', parent: 'ses_hidden', cost: 8 },
      { id: 'ses_one', parent: 'ses_root', metadata: { hidden: 1 }, cost: 16 },
    ]), ['ready', 17, 1, 16, 1]);
  });

  test('counts each session once when the two links run in a circle', async () => {
    assert.deepEqual(await linkedCost([
      { id: 'ses_root', metadata: operator('ses_b'), cost: 1 },
      { id: 'ses_a', metadata: operator('ses_root'), cost: 2 },
      { id: 'ses_b', parent: 'ses_a', cost: 4 },
    ]), ['ready', 7, 1, 6, 2]);
  });
});
