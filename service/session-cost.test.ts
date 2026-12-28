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
