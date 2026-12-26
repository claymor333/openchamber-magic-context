import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createStores, directoryIdentity, insert, removeRoots } from './dashboard-fixtures.js';
import { readProjectFolders, readProjects } from './dashboard-projects.js';
import { parseDto, projectsSchema } from '../dashboard-shared.js';

afterEach(async () => { await removeRoots(); });

/** One `git:` project in two directories, a legacy raw-path project, a subagent-only one, and two that must not show. */
const seed = async () => {
  const stores = await createStores();
  const main = path.join(stores.root, 'a-long-directory', 'main-checkout');
  const worktree = path.join(stores.root, 'wt');
  const legacy = path.join(stores.root, 'legacy');
  const memoryless = path.join(stores.root, 'no-memory');
  await fs.mkdir(path.join(main, '.git'), { recursive: true });
  await fs.mkdir(worktree, { recursive: true });
  await fs.writeFile(path.join(worktree, '.git'), 'gitdir: elsewhere');
  await fs.mkdir(legacy);
  await fs.mkdir(memoryless);
  const db = stores.open();
  insert(db.openCode, 'project', { id: 'p', name: null, worktree: main });
  const session = (id: string, identity: string | null, directory: string, updated: number, extra: { parent_id?: string; time_archived?: number; subagent?: boolean } = {}) => {
    insert(db.openCode, 'session_v2', { id, project_id: 'p', parent_id: extra.parent_id ?? null, title: id, directory, time_updated: updated, time_archived: extra.time_archived ?? null });
    if (identity) insert(db.context, 'session_projects', { session_id: id, harness: 'opencode2', project_path: identity });
    insert(db.context, 'session_meta', { session_id: id, harness: 'opencode2', is_subagent: extra.subagent ? 1 : 0, last_usage_context_limit: 0 });
  };
  session('s1', 'git:abc', worktree, 3_000);
  session('s2', 'git:abc', main, 2_000);
  session('s3', 'git:abc', main, 5_000, { subagent: true });
  session('s4', 'git:abc', main, 9_000, { time_archived: 1 });
  session('s5', directoryIdentity(legacy), legacy, 7_000);
  session('s6', 'git:gone', path.join(stores.root, 'deleted'), 8_000);
  session('s7', 'git:subagent-only', memoryless, 6_000, { subagent: true });
  session('s8', 'git:quiet', memoryless, 1_000);
  session('s9', null, memoryless, 9_500);
  let memory = 0;
  const remember = (project_path: string, status: string) => insert(db.context, 'memories', { id: ++memory, project_path, status });
  remember('git:abc', 'active');
  remember('git:abc', 'permanent');
  remember('git:abc', 'archived');
  remember(legacy, 'active'); // an older row that stores the path, not the identity
  remember(`${legacy}/`, 'active');
  insert(db.context, 'workspaces', { id: 1, name: 'My workspace' });
  insert(db.context, 'workspace_members', { workspace_id: 1, project_path: 'git:abc' });
  db.close();
  return { ...stores, main, legacy, memoryless };
};

describe('dashboard projects', () => {
  test('names the folder of each project for the writes, as it is on disk', async () => {
    const { context, openCode, root, main, legacy, memoryless } = await seed();
    const db = new DatabaseSync(context);
    const secret = path.join(root, `ghp_${'a1B2'.repeat(9)}`);
    insert(db, 'session_projects', { session_id: 's10', harness: 'opencode2', project_path: 'git:secret' });
    db.close();
    const other = new DatabaseSync(openCode);
    insert(other, 'session_v2', { id: 's10', project_id: 'p', title: 's10', directory: secret, time_updated: 1, time_archived: null });
    other.close();
    const folders = await readProjectFolders({ magicContextDatabase: context, openCodeDatabase: openCode });
    assert.deepEqual(Object.fromEntries(folders ?? []), {
      'git:abc': main,
      [directoryIdentity(legacy)]: legacy,
      'git:gone': path.join(root, 'deleted'),
      'git:subagent-only': memoryless,
      'git:quiet': memoryless,
      'git:secret': secret,
    });
    assert.equal(await readProjectFolders({ magicContextDatabase: path.join(root, 'none.db'), openCodeDatabase: openCode }), null);
  });

  test('counts live primary sessions and active memories for each project', async () => {
    const { context, openCode, main, legacy, memoryless } = await seed();
    const result = await readProjects({ magicContextDatabase: context, openCodeDatabase: openCode });
    assert.equal(result.state, 'ready');
    assert.deepEqual(result.cards, [
      { identity: directoryIdentity(legacy), name: 'legacy', path: legacy, harnesses: ['opencode2'], sessions: 1, memories: 2, workspace: null, lastActivity: new Date(7_000).toISOString() },
      { identity: 'git:quiet', name: 'no-memory', path: memoryless, harnesses: ['opencode2'], sessions: 1, memories: 0, workspace: null, lastActivity: new Date(1_000).toISOString() },
      // A newer subagent session sets the activity time, and the main checkout names the project.
      { identity: 'git:abc', name: 'main-checkout', path: main, harnesses: ['opencode2'], sessions: 2, memories: 2, workspace: 'My workspace', lastActivity: new Date(5_000).toISOString() },
    ].sort((a, b) => Date.parse(b.lastActivity) - Date.parse(a.lastActivity)));
    assert.equal(result.truncated, false);
    assert.ok(parseDto(projectsSchema, JSON.stringify(result)));
  });

  test('takes no card name and no card from an archived session', async () => {
    const stores = await createStores();
    const main = path.join(stores.root, 'main-checkout');
    const worktree = path.join(stores.root, 'wt');
    await fs.mkdir(path.join(main, '.git'), { recursive: true });
    await fs.mkdir(worktree);
    const db = stores.open();
    const session = (id: string, identity: string, directory: string, archived: number | null) => {
      insert(db.openCode, 'session_v2', { id, project_id: 'p', parent_id: null, title: id, directory, time_updated: 1_000, time_archived: archived });
      insert(db.context, 'session_projects', { session_id: id, harness: 'opencode2', project_path: identity });
    };
    session('live', 'git:abc', worktree, null);
    session('old', 'git:abc', main, 1);
    session('only-old', 'git:archived', main, 1);
    insert(db.context, 'memories', { id: 1, project_path: 'git:archived', status: 'active' });
    db.close();
    const { cards } = await readProjects({ magicContextDatabase: stores.context, openCodeDatabase: stores.openCode });
    assert.deepEqual(cards.map((card) => [card.identity, card.name, card.path]), [['git:abc', 'wt', worktree]]);
  });

  test('reads an OpenCode 1 session table and lets the newer table own a migrated session', async () => {
    const stores = await createStores();
    const db = stores.open();
    db.openCode.exec('CREATE TABLE session (id TEXT, project_id TEXT, parent_id TEXT, title TEXT, directory TEXT, time_updated INTEGER, time_archived INTEGER)');
    insert(db.openCode, 'session', { id: 'old', project_id: 'p', parent_id: null, title: '', directory: stores.root, time_updated: 1_000, time_archived: null });
    insert(db.openCode, 'session', { id: 'moved', project_id: 'p', parent_id: null, title: '', directory: stores.root, time_updated: 1_000, time_archived: null });
    insert(db.openCode, 'session_v2', { id: 'moved', project_id: 'p', parent_id: null, title: '', directory: stores.root, time_updated: 2_000, time_archived: null });
    for (const [id, harness] of [['old', 'opencode'], ['moved', 'opencode2']] as const) {
      insert(db.context, 'session_projects', { session_id: id, harness, project_path: 'git:x' });
    }
    db.close();
    const result = await readProjects({ magicContextDatabase: stores.context, openCodeDatabase: stores.openCode });
    assert.deepEqual([result.cards.length, result.cards[0]?.sessions, result.cards[0]?.harnesses], [1, 2, ['opencode', 'opencode2']]);
  });

  test('caps the cards at 200 and says so', async () => {
    const stores = await createStores();
    const db = stores.open();
    for (let index = 0; index < 205; index += 1) {
      insert(db.openCode, 'session_v2', { id: `s${index}`, project_id: 'p', parent_id: null, title: '', directory: '', time_updated: index + 1, time_archived: null });
      insert(db.context, 'session_projects', { session_id: `s${index}`, harness: 'opencode2', project_path: `git:${index}` });
    }
    db.close();
    const result = await readProjects({ magicContextDatabase: stores.context, openCodeDatabase: stores.openCode });
    assert.deepEqual([result.cards.length, result.truncated, result.cards[0]?.identity], [200, true, 'git:204']);
  });

  test('reports a missing store or table as unavailable, not as no projects', async () => {
    const stores = await createStores();
    const missing = await readProjects({ magicContextDatabase: stores.context, openCodeDatabase: path.join(stores.root, 'none.db') });
    assert.deepEqual([missing.state, missing.cards], ['missing', []]);
    const empty = path.join(stores.root, 'empty.db');
    new DatabaseSync(empty).close();
    assert.equal((await readProjects({ magicContextDatabase: empty, openCodeDatabase: stores.openCode })).state, 'unsupported');
    assert.equal((await readProjects({ magicContextDatabase: stores.context, openCodeDatabase: empty })).state, 'unsupported');
  });
});
