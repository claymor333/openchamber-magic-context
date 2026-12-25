import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { workspacesSchema } from '../dashboard-records-shared.js';
import { parseDto } from '../dashboard-shared.js';
import { removeRoots, temporaryRoot } from './dashboard-fixtures.js';
import { readWorkspaces, workspaceRoutes } from './dashboard-workspaces.js';
import { assertCutToHostLimit, WIDE } from './dashboard-fixtures.js';

afterEach(removeRoots);

const SECRET = 'Zq9fK2mXv7';
const GIT = `git:${'a'.repeat(40)}`;
const OTHER = `git:${'b'.repeat(40)}`;
const ALL = ['PROJECT_RULES', 'ARCHITECTURE', 'CONSTRAINTS', 'CONFIG_VALUES', 'NAMING'];

const TABLES = `
  CREATE TABLE schema_migrations (version INTEGER);
  CREATE TABLE workspaces (id INTEGER PRIMARY KEY, name TEXT, created_at INTEGER, updated_at INTEGER, share_categories TEXT);
  CREATE TABLE workspace_members (workspace_id INTEGER, project_path TEXT, display_name TEXT, display_path TEXT, added_at INTEGER);
`;
const MEMORIES = 'CREATE TABLE memories (id INTEGER PRIMARY KEY, project_path TEXT, status TEXT);';

const store = async (sql: string) => {
  const file = path.join(await temporaryRoot(), 'context.db');
  const db = new DatabaseSync(file);
  db.exec(sql);
  db.close();
  return file;
};

describe('dashboard workspaces', () => {
  test('lists workspaces and members by name with their live memory counts', async () => {
    const file = await store(`${TABLES}${MEMORIES}
      INSERT INTO schema_migrations VALUES (35), (10001);
      INSERT INTO workspaces VALUES (1, 'zulu', 100, 200, '["NAMING","ARCHITECTURE","NAMING"]'),
        (2, 'alpha password=${SECRET}', 100, 200, NULL), (3, 'mid', 1, 1, '["OTHER"]'), (4, 'none', 1, 1, '[]');
      INSERT INTO workspace_members VALUES (1, '${OTHER}', 'b-member', '/srv/b', 5), (1, '${GIT}', 'a-member', '/srv/a', 6);
      INSERT INTO memories VALUES (1, '${GIT}', 'active'), (2, '${GIT}', 'permanent'), (3, '${GIT}', 'archived'), (4, '${OTHER}', 'active')`);
    const result = await readWorkspaces(file);
    assert.ok(parseDto(workspacesSchema, JSON.stringify(result)));
    assert.equal(result.state, 'ready');
    assert.deepEqual(result.workspaces.map((entry: { id: number }) => entry.id), [2, 3, 4, 1]);
    assert.deepEqual(result.workspaces.map((entry: { shareCategories: string[] }) => entry.shareCategories),
      [ALL, ALL, [], ['ARCHITECTURE', 'NAMING']]);
    assert.deepEqual(result.workspaces[3].members, [
      { identity: GIT, name: 'a-member', path: '/srv/a', memories: 2, addedAt: new Date(6000).toISOString() },
      { identity: OTHER, name: 'b-member', path: '/srv/b', memories: 1, addedAt: new Date(5000).toISOString() },
    ]);
    assert.equal(JSON.stringify(result).includes(SECRET), false);
  });

  test('says that the schema has no workspaces yet, never that there are none', async () => {
    for (const sql of [`${TABLES} INSERT INTO schema_migrations VALUES (34), (10000)`, 'CREATE TABLE other (id INTEGER)']) {
      const result = await readWorkspaces(await store(sql));
      assert.deepEqual([result.state, result.workspaces], ['unsupported', null]);
    }
    const empty = await readWorkspaces(await store(`${TABLES}${MEMORIES} INSERT INTO schema_migrations VALUES (35)`));
    assert.deepEqual([empty.state, empty.workspaces], ['ready', []]);
  });

  test('shows the memory count as unavailable without a memory table', async () => {
    const result = await readWorkspaces(await store(`${TABLES} INSERT INTO schema_migrations VALUES (35);
      INSERT INTO workspaces VALUES (1, 'w', 1, 1, NULL); INSERT INTO workspace_members VALUES (1, '${GIT}', 'a', '/srv/a', 1)`));
    assert.deepEqual([result.state, result.workspaces[0].members[0].memories], ['partial', null]);
  });

  test('has one route without parameters', async () => {
    assert.deepEqual(Object.keys(workspaceRoutes), ['/dashboard/workspaces']);
    assert.deepEqual(workspaceRoutes['/dashboard/workspaces'].params, {});
  });
});

describe('answer size', () => {
  test('counts the bytes of the workspaces and their members', async () => {
    const file = await store(TABLES);
    const db = new DatabaseSync(file);
    db.exec('INSERT INTO schema_migrations VALUES (35)');
    for (let n = 1; n <= 200; n += 1) {
      db.prepare('INSERT INTO workspaces VALUES (?, ?, 1, 1, NULL)').run(n, WIDE.repeat(15_000));
    }
    db.close();
    assertCutToHostLimit(await readWorkspaces(file));
  });
});
