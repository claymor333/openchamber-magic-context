// The writes of the Workspaces page (W1 to W3), against the rows that create_workspace,
// delete_workspace, and apply_workspace_changes of dashboard v0.21.7 (workspaces.rs) make.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { after, afterEach, describe, test } from 'node:test';
import { directoryIdentity, insert, removeRoots } from './dashboard-fixtures.js';
import { closeServices } from './dashboard-write-fixtures.js';
import { readProjects } from './dashboard-projects.js';
import {
  ALPHA, BETA, createWorkspaceStore, DELTA, GAMMA, LINKED, LOOSE, SECRET, type WorkspaceStore,
} from './dashboard-writes-workspaces-fixtures.js';

const realHome = process.env.HOME;
afterEach(async () => { process.env.HOME = realHome; await closeServices(); });
after(async () => { await removeRoots(); });

const DONE = { status: 200, body: { done: true } };
/** The hash of an empty file. */
const EMPTY = createHash('sha256').digest('hex');

/**
 * The write is refused with this status and code, and neither the store nor the data folder changes.
 * A read for a version token may leave an empty log file, so an empty one does not count.
 */
const refused = async (store: WorkspaceStore, status: number, code: string, run: () => Promise<{ status: number; body: object }>): Promise<void> => {
  const taken = async () => {
    const { store: files, data } = await store.unchanged();
    return { store: Object.fromEntries(Object.entries(files).filter(([, hash]) => hash !== EMPTY)), data };
  };
  const before = await taken();
  assert.deepEqual(await run(), { status, body: { error: code } });
  assert.deepEqual(await taken(), before);
};

/** A store, the service on it, and HOME set to the store's home folder. */
const setup = async () => {
  const store = await createWorkspaceStore();
  process.env.HOME = store.home;
  const write = await store.start();
  const save = async (id: number, changes: object) => write('workspace-save', { id, version: await store.version(id), ...changes });
  return { store, write, save };
};

const member = (rows: ReturnType<WorkspaceStore['rows']>, identity: string) => rows.members.find((row) => row.project_path === identity);
const workspaceRow = (rows: ReturnType<WorkspaceStore['rows']>, id: number) => rows.workspaces.find((row) => row.id === id)!;

describe('workspace-create (W1)', () => {
  test('adds the workspace as create_workspace does: trimmed name, default categories, no epoch, no copy', async () => {
    const { store, write } = await setup();
    const before = store.rows();
    assert.deepEqual(await write('workspace-create', { name: '  fresh  ' }), DONE);
    const rows = store.rows();
    const added = rows.workspaces[2]!;
    assert.deepEqual([added.name, added.share_categories, added.created_at === added.updated_at, added.created_at > 100], ['fresh', '["CONSTRAINTS"]', true, true]);
    assert.deepEqual([rows.workspaces.slice(0, 2), rows.members, rows.epochs], [before.workspaces, before.members, {}]);
    assert.deepEqual(await store.copies(), []);
  });

  test('refuses an empty name, a name in use, a second click, and a name with a hidden-value mark', async () => {
    const { store, write } = await setup();
    await refused(store, 409, 'not-allowed', () => write('workspace-create', { name: '   ' }));
    await refused(store, 409, 'name-taken', () => write('workspace-create', { name: ' team ' }));
    await refused(store, 409, 'text-not-editable', () => write('workspace-create', { name: 'key <REDACTED>' }));
    assert.deepEqual(await write('workspace-create', { name: 'once' }), DONE);
    await refused(store, 409, 'name-taken', () => write('workspace-create', { name: 'once' }));
    await refused(store, 400, 'invalid-request', () => write('workspace-create', { name: 'x', id: 4 }));
  });

  test('refuses while editing is off', async () => {
    const store = await createWorkspaceStore();
    const write = await store.start({ readSettings: async () => ({}) });
    await refused(store, 403, 'editing-off', () => write('workspace-create', { name: 'fresh' }));
  });
});

describe('workspace-delete (W2)', () => {
  test('deletes the workspace and its members, moves the epoch of the old members, and keeps them', async () => {
    const { store, write } = await setup();
    const before = store.rows();
    assert.deepEqual(await write('workspace-delete', { id: 1, version: await store.version(1) }), DONE);
    const rows = store.rows();
    assert.deepEqual(rows.workspaces.map((row) => row.id), [2]);
    assert.deepEqual(rows.members.map((row) => row.project_path), [GAMMA]);
    assert.deepEqual(rows.epochs, { [ALPHA]: 1, [BETA]: 1 });
    const [copy, ...more] = await store.copies();
    assert.deepEqual([copy!.action, more.length], ['workspace-delete', 0]);
    assert.deepEqual(copy!.kept, [
      { table: 'workspaces', rows: [workspaceRow(before, 1)] },
      { table: 'workspace_members', rows: before.members.filter((row) => row.workspace_id === 1) },
    ]);
  });

  test('refuses an old token, and a second delete', async () => {
    const { store, write } = await setup();
    const version = await store.version(1);
    store.change((database) => database.prepare("UPDATE workspaces SET name = 'renamed' WHERE id = 1").run());
    await refused(store, 409, 'changed', () => write('workspace-delete', { id: 1, version }));
    const fresh = await store.version(1);
    assert.deepEqual(await write('workspace-delete', { id: 1, version: fresh }), DONE);
    await refused(store, 409, 'changed', () => write('workspace-delete', { id: 1, version: fresh }));
  });

  test('refuses a workspace with a managed project', async () => {
    for (const [table, row] of [
      ['authority_managed', { project_path: BETA, context_store_uuid: 'u', marked_at: 1 }],
      ['authority_repair_pending', { project_path: ALPHA, started_at: 1 }],
    ] as const) {
      const { store, write } = await setup();
      const version = await store.version(1);
      store.change((database) => insert(database, table, row));
      await refused(store, 409, 'managed-project', () => write('workspace-delete', { id: 1, version }));
    }
  });
});

describe('workspace-save (W3)', () => {
  test('adds a member with the name and folder of the service list, and moves the epoch of all members', async () => {
    const { store, save } = await setup();
    store.change((database) => database.prepare('DELETE FROM workspace_members WHERE workspace_id = 1').run());
    const before = store.rows();
    assert.deepEqual(await save(2, { add: [{ identity: ALPHA }, { identity: DELTA, name: '  docs ' }] }), DONE);
    const rows = store.rows();
    const alpha = member(rows, ALPHA)!;
    // The name of the dashboard's picker, and the folder as it is on disk, which the page only gets in part.
    assert.deepEqual([alpha.workspace_id, alpha.display_name, alpha.display_path], [2, 'Alpha App', store.folders.alpha]);
    assert.deepEqual([member(rows, DELTA)!.display_name, member(rows, DELTA)!.display_path], ['docs', '']);
    assert.equal(alpha.added_at, workspaceRow(rows, 2).updated_at);
    assert.ok(alpha.added_at > 100);
    assert.deepEqual(member(rows, GAMMA), member(before, GAMMA));
    assert.deepEqual(rows.epochs, { [ALPHA]: 1, [DELTA]: 1, [GAMMA]: 1 });
    // A save that only adds loses nothing.
    assert.deepEqual(await store.copies(), []);
  });

  test('removes a member, keeps the old rows, and moves the epoch of old and new members', async () => {
    const { store, save } = await setup();
    const before = store.rows();
    assert.deepEqual(await save(1, { remove: [ALPHA] }), DONE);
    const rows = store.rows();
    assert.deepEqual(rows.members.map((row) => row.project_path), [BETA, GAMMA]);
    assert.deepEqual(rows.epochs, { [ALPHA]: 1, [BETA]: 1 });
    assert.ok(workspaceRow(rows, 1).updated_at > 100);
    assert.deepEqual((await store.copies()).map((copy) => [copy.action, copy.kept]), [['workspace-save', [
      { table: 'workspaces', rows: [workspaceRow(before, 1)] },
      { table: 'workspace_members', rows: before.members.filter((row) => row.workspace_id === 1) },
    ]]]);
  });

  test('changes the name only without an epoch', async () => {
    const { store, save } = await setup();
    assert.deepEqual(await save(1, { name: ' crew ' }), DONE);
    const rows = store.rows();
    assert.deepEqual([workspaceRow(rows, 1).name, workspaceRow(rows, 1).updated_at > 100, rows.epochs], ['crew', true, {}]);
    assert.equal((await store.copies()).length, 1);
  });

  test('swaps two display names in one save, and moves the epochs', async () => {
    const { store, save } = await setup();
    assert.deepEqual(await save(1, { displayNames: [{ identity: ALPHA, name: 'second' }, { identity: BETA, name: ' first ' }] }), DONE);
    const rows = store.rows();
    assert.deepEqual([member(rows, ALPHA)!.display_name, member(rows, BETA)!.display_name], ['second', 'first']);
    assert.deepEqual([member(rows, ALPHA)!.display_path, member(rows, ALPHA)!.added_at], ['/old/alpha', 5]);
    assert.deepEqual(rows.epochs, { [ALPHA]: 1, [BETA]: 1 });
  });

  test('stores the shared categories in the dashboard order, and moves the epochs only when they differ', async () => {
    const { store, save } = await setup();
    assert.deepEqual(await save(1, { shareCategories: ['NAMING', 'ARCHITECTURE', 'NAMING'] }), DONE);
    assert.deepEqual([workspaceRow(store.rows(), 1).share_categories, store.rows().epochs, await store.copies()], ['["ARCHITECTURE","NAMING"]', {}, []]);
    assert.deepEqual(await save(1, { shareCategories: ['NAMING', 'PROJECT_RULES'] }), DONE);
    assert.deepEqual([workspaceRow(store.rows(), 1).share_categories, store.rows().epochs], ['["PROJECT_RULES","NAMING"]', { [ALPHA]: 1, [BETA]: 1 }]);
    assert.deepEqual(await save(1, { shareCategories: [] }), DONE);
    assert.equal(workspaceRow(store.rows(), 1).share_categories, '[]');
    await refused(store, 400, 'invalid-request', async () => save(1, { shareCategories: ['SECRETS'] }));
  });

  test('does the staged changes in one transaction', async () => {
    const { store, save } = await setup();
    // The epoch is the last statement. When it fails, nothing of the save stays.
    store.change((database) => database.exec(`CREATE TRIGGER no_epoch BEFORE INSERT ON project_state BEGIN SELECT RAISE(ABORT, 'synthetic'); END`));
    await refused(store, 500, 'write-failed', () => save(1, { name: 'crew', remove: [ALPHA], add: [{ identity: DELTA }], shareCategories: ['NAMING'] }));
  });

  test('refuses the home folder, by its identity and through a link to it', async () => {
    const { store, save } = await setup();
    await refused(store, 409, 'not-allowed', () => save(1, { add: [{ identity: store.HOME_PROJECT }] }));
    await refused(store, 409, 'not-allowed', () => save(1, { add: [{ identity: LINKED }] }));
    assert.notEqual(store.HOME_PROJECT, directoryIdentity(store.folders.linked));
  });

  test('refuses what the checks of workspaces.rs refuse', async () => {
    const { store, save } = await setup();
    // A project of another workspace, or one of this workspace.
    await refused(store, 409, 'not-allowed', () => save(1, { add: [{ identity: GAMMA }] }));
    await refused(store, 409, 'not-allowed', () => save(1, { add: [{ identity: ALPHA }] }));
    // Unknown to the service.
    await refused(store, 409, 'not-allowed', () => save(1, { add: [{ identity: `git:${'9'.repeat(40)}` }] }));
    // Twice, or added and removed.
    await refused(store, 409, 'not-allowed', () => save(1, { add: [{ identity: DELTA }, { identity: DELTA }] }));
    await refused(store, 409, 'not-allowed', () => save(1, { add: [{ identity: DELTA }], remove: [DELTA] }));
    await refused(store, 409, 'not-allowed', () => save(1, { remove: [GAMMA] }));
    await refused(store, 409, 'not-allowed', () => save(1, { displayNames: [{ identity: GAMMA, name: 'x' }] }));
    // Names must be there and unique in the final members.
    await refused(store, 409, 'not-allowed', () => save(1, { name: '  ' }));
    await refused(store, 409, 'not-allowed', () => save(1, { displayNames: [{ identity: ALPHA, name: ' ' }] }));
    await refused(store, 409, 'name-taken', () => save(1, { displayNames: [{ identity: ALPHA, name: 'second' }] }));
    await refused(store, 409, 'name-taken', () => save(1, { add: [{ identity: DELTA, name: 'first' }] }));
    await refused(store, 409, 'name-taken', () => save(1, { name: 'other' }));
    // A name that a removal frees can be used in the same save.
    assert.deepEqual(await save(1, { remove: [BETA], displayNames: [{ identity: ALPHA, name: 'second' }] }), DONE);
  });

  test('refuses an old token, a second save, and a workspace that is gone', async () => {
    const { store, write } = await setup();
    const version = await store.version(1);
    store.change((database) => database.prepare("UPDATE workspace_members SET display_name = 'by magic context' WHERE project_path = ?").run(ALPHA));
    await refused(store, 409, 'changed', () => write('workspace-save', { id: 1, version, name: 'crew' }));
    const fresh = await store.version(1);
    assert.deepEqual(await write('workspace-save', { id: 1, version: fresh, name: 'crew' }), DONE);
    await refused(store, 409, 'changed', () => write('workspace-save', { id: 1, version: fresh, name: 'crew' }));
    await refused(store, 409, 'changed', () => write('workspace-save', { id: 7, version: fresh, name: 'x' }));
  });

  test('refuses every change of a workspace with a managed project, a new name too', async () => {
    const { store, save } = await setup();
    store.change((database) => insert(database, 'authority_managed', { project_path: BETA, context_store_uuid: 'u', marked_at: 1 }));
    await refused(store, 409, 'managed-project', () => save(1, { name: 'crew' }));
    await refused(store, 409, 'managed-project', () => save(1, { remove: [BETA] }));
    store.change((database) => { database.prepare('DELETE FROM authority_managed').run(); insert(database, 'authority_repair_pending', { project_path: DELTA, started_at: 1 }); });
    await refused(store, 409, 'managed-project', () => save(2, { add: [{ identity: DELTA }] }));
  });

  test('refuses a display name of an added member with a hidden-value mark, however it is sent', async () => {
    const { store, save } = await setup();
    const add = [{ identity: DELTA }];
    await refused(store, 409, 'text-not-editable', () => save(2, { add, displayNames: [{ identity: DELTA, name: 'key <REDACTED>' }] }));
    await refused(store, 409, 'text-not-editable', () => save(2, { add: [{ identity: DELTA, name: 'key <REDACTED>' }] }));
    assert.deepEqual(await save(2, { add, displayNames: [{ identity: DELTA, name: 'plain' }] }), DONE);
    assert.equal(member(store.rows(), DELTA)!.display_name, 'plain');
  });

  test('refuses a token from before only the categories or only the members changed', async () => {
    for (const [sql, ...values] of [
      ['UPDATE workspaces SET share_categories = ? WHERE id = 1', '["NAMING"]'],
      ['DELETE FROM workspace_members WHERE workspace_id = 1 AND project_path = ?', BETA],
      ['INSERT INTO workspace_members (workspace_id, project_path, display_name, display_path, added_at) VALUES (1, ?, ?, ?, 8)', DELTA, 'late', '/late'],
    ] as const) {
      const { store, write } = await setup();
      const version = await store.version(1);
      store.change((database) => database.prepare(sql).run(...values));
      await refused(store, 409, 'changed', () => write('workspace-save', { id: 1, version, name: 'crew' }));
      await refused(store, 409, 'changed', () => write('workspace-delete', { id: 1, version }));
    }
  });

  test('refuses to save over a name that the page did not get whole', async () => {
    const { store, save } = await setup();
    store.change((database) => {
      database.prepare('UPDATE workspaces SET name = ? WHERE id = 1').run(`team password=${SECRET}`);
      database.prepare('UPDATE workspace_members SET display_name = ? WHERE project_path = ?').run(`token=${SECRET}`, ALPHA);
    });
    await refused(store, 409, 'text-not-editable', () => save(1, { name: 'crew' }));
    await refused(store, 409, 'text-not-editable', () => save(1, { displayNames: [{ identity: ALPHA, name: 'clean' }] }));
    await refused(store, 409, 'text-not-editable', () => save(1, { add: [{ identity: DELTA, name: 'x <GITHUB_TOKEN_REDACTED>' }] }));
    // Removing it saves over nothing; the copy keeps it.
    assert.deepEqual(await save(1, { remove: [ALPHA] }), DONE);
  });
});

describe('workspace-move (P1, the menu on a project card)', () => {
  test('the cards say which one is the home folder, also through a link to it', async () => {
    const { store } = await setup();
    const { cards } = await readProjects({ magicContextDatabase: store.file, openCodeDatabase: path.join(store.root, '.local', 'share', 'opencode', 'opencode.db') });
    assert.deepEqual(cards.filter((card) => card.home).map((card) => card.identity).sort(), [LINKED, store.HOME_PROJECT].sort());
    assert.equal(cards.some((card) => card.identity === ALPHA && card.home === undefined), true);
  });

  const move = async (store: WorkspaceStore, identity: string, to: number, from?: number) => ({
    identity, to: { id: to, version: await store.version(to) },
    ...from === undefined ? {} : { from: { id: from, version: await store.version(from) } },
  });

  test('adds a project that is in no workspace, with the name and folder of the service', async () => {
    const { store, write } = await setup();
    store.change((database) => database.prepare('DELETE FROM workspace_members WHERE project_path = ?').run(ALPHA));
    assert.deepEqual(await write('workspace-move', await move(store, ALPHA, 2)), DONE);
    const rows = store.rows();
    const added = member(rows, ALPHA)!;
    // The folder has a part that every page hides; the stored one is whole.
    assert.deepEqual([added.workspace_id, added.display_name, added.display_path, added.added_at > 7], [2, 'alpha', store.folders.alpha, true]);
    assert.deepEqual(rows.epochs, { [ALPHA]: 1, [GAMMA]: 1 });
    assert.equal(workspaceRow(rows, 2).updated_at > 100, true);
    assert.equal(workspaceRow(rows, 1).updated_at, 100);
    // Nothing is lost.
    assert.deepEqual(await store.copies(), []);
  });

  test('moves a project in one write, with its display name, and moves the epoch of both workspaces', async () => {
    const { store, write } = await setup();
    assert.deepEqual(await write('workspace-move', await move(store, ALPHA, 2, 1)), DONE);
    const rows = store.rows();
    assert.deepEqual(rows.members.filter((row) => row.project_path === ALPHA).map((row) => [row.workspace_id, row.display_name, row.display_path]),
      [[2, 'first', store.folders.alpha]]);
    assert.deepEqual(rows.epochs, { [ALPHA]: 1, [BETA]: 1, [GAMMA]: 1 });
    assert.deepEqual([workspaceRow(rows, 1).updated_at > 100, workspaceRow(rows, 2).updated_at > 100], [true, true]);
    const [copy] = await store.copies();
    assert.deepEqual(copy!.kept.find((entry) => entry.table === 'workspace_members')!.rows.map((row) => row.project_path), [ALPHA, BETA]);
  });

  test('leaves the project where it was when joining the target fails', async () => {
    const { store, write } = await setup();
    store.change((database) => database.exec(`CREATE TRIGGER no_join BEFORE INSERT ON workspace_members BEGIN SELECT RAISE(ABORT, 'synthetic'); END`));
    const body = await move(store, ALPHA, 2, 1);
    await refused(store, 500, 'write-failed', () => write('workspace-move', body));
  });

  test('refuses a display name that the target already has', async () => {
    const { store, write } = await setup();
    store.change((database) => database.prepare("UPDATE workspace_members SET display_name = 'first' WHERE project_path = ?").run(GAMMA));
    const body = await move(store, ALPHA, 2, 1);
    await refused(store, 409, 'name-taken', () => write('workspace-move', body));
  });

  test('refuses the home folder, a project without a card, and a project that the service does not know', async () => {
    const { store, write } = await setup();
    for (const identity of [store.HOME_PROJECT, LINKED, DELTA, `git:${'9'.repeat(40)}`]) {
      const body = await move(store, identity, 2);
      await refused(store, 409, 'not-allowed', () => write('workspace-move', body));
    }
  });

  test('refuses a target that has 200 members, and fills it up to 200', async () => {
    for (const [others, full] of [[199, true], [198, false]] as const) {
      const { store, write } = await setup();
      store.change((database) => {
        for (let at = 0; at < others; at += 1) {
          insert(database, 'workspace_members', { workspace_id: 2, project_path: `dir:extra${at}`, display_name: `extra ${at}`, display_path: '/x', added_at: 9 });
        }
      });
      const body = await move(store, ALPHA, 2, 1);
      if (full) await refused(store, 409, 'not-allowed', () => write('workspace-move', body));
      else assert.deepEqual(await write('workspace-move', body), DONE);
    }
  });

  test('refuses the workspace that the project is already in', async () => {
    const { store, write } = await setup();
    const body = await move(store, ALPHA, 1, 1);
    await refused(store, 409, 'not-allowed', () => write('workspace-move', body));
  });

  test('refuses when the project is not where the page saw it', async () => {
    const { store, write } = await setup();
    // The page saw it in no workspace.
    const unseen = await move(store, ALPHA, 2);
    await refused(store, 409, 'changed', () => write('workspace-move', unseen));
    // The page saw it in another one.
    const wrong = await move(store, LOOSE, 1, 2);
    await refused(store, 409, 'changed', () => write('workspace-move', wrong));
  });

  test('refuses an old token of the target or the source, and a second click', async () => {
    const { store, write } = await setup();
    const body = await move(store, ALPHA, 2, 1);
    store.change((database) => database.prepare("UPDATE workspaces SET name = 'renamed' WHERE id = 2").run());
    await refused(store, 409, 'changed', () => write('workspace-move', body));
    const next = await move(store, ALPHA, 2, 1);
    store.change((database) => database.prepare("UPDATE workspace_members SET display_name = 'new' WHERE project_path = ?").run(BETA));
    await refused(store, 409, 'changed', () => write('workspace-move', next));
    const fresh = await move(store, ALPHA, 2, 1);
    assert.deepEqual(await write('workspace-move', fresh), DONE);
    await refused(store, 409, 'changed', () => write('workspace-move', fresh));
  });

  test('refuses when either workspace, or the project, is managed', async () => {
    const { store, write } = await setup();
    const body = await move(store, ALPHA, 2, 1);
    for (const project of [BETA, GAMMA, ALPHA]) {
      store.change((database) => { database.prepare('DELETE FROM authority_managed').run(); insert(database, 'authority_managed', { project_path: project, context_store_uuid: 'u', marked_at: 1 }); });
      await refused(store, 409, 'managed-project', () => write('workspace-move', body));
    }
    store.change((database) => database.prepare('DELETE FROM workspace_members WHERE project_path = ?').run(ALPHA));
    const join = await move(store, ALPHA, 2);
    await refused(store, 409, 'managed-project', () => write('workspace-move', join));
  });
});
