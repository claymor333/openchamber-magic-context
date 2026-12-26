// A synthetic Magic Context store with the workspace tables as Magic Context makes them, and an
// OpenCode store with a session in each project, for the tests of the workspace writes.
import fs from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { directoryIdentity, insert, temporaryRoot } from './dashboard-fixtures.js';
import { snapshot, startService, type Editing } from './dashboard-write-fixtures.js';
import { readWorkspaces } from './dashboard-workspaces.js';
import { workspaceWrites } from './dashboard-writes-workspaces.js';

export const SECRET = 'Zq9fK2mXv7';
export const ALPHA = `git:${'a'.repeat(40)}`;
export const BETA = `git:${'b'.repeat(40)}`;
export const GAMMA = `git:${'c'.repeat(40)}`;
/** Has a memory and no session. */
export const DELTA = `git:${'d'.repeat(40)}`;
/** A session in a folder that is a link to the home folder. */
export const LINKED = `git:${'e'.repeat(40)}`;
export const LOOSE = `git:${'f'.repeat(40)}`;

const CONTEXT_SCHEMA = `
  PRAGMA journal_mode = WAL;
  CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, description TEXT, applied_at INTEGER);
  CREATE TABLE authority_managed (project_path TEXT PRIMARY KEY, context_store_uuid TEXT NOT NULL, marked_at INTEGER NOT NULL);
  CREATE TABLE authority_repair_pending (project_path TEXT PRIMARY KEY, started_at INTEGER NOT NULL);
  CREATE TABLE session_projects (session_id TEXT, harness TEXT, project_path TEXT);
  CREATE TABLE memories (id INTEGER PRIMARY KEY, project_path TEXT, status TEXT);
  CREATE TABLE project_state (project_path TEXT PRIMARY KEY, project_memory_epoch INTEGER NOT NULL DEFAULT 0,
    project_user_profile_version INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE workspaces (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL, share_categories TEXT NOT NULL DEFAULT '["CONSTRAINTS"]');
  CREATE TABLE workspace_members (workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    project_path TEXT NOT NULL, display_name TEXT NOT NULL, display_path TEXT NOT NULL, added_at INTEGER NOT NULL,
    PRIMARY KEY (workspace_id, project_path));
  CREATE UNIQUE INDEX idx_workspace_member_unique ON workspace_members(project_path);
  CREATE UNIQUE INDEX idx_workspace_member_name ON workspace_members(workspace_id, display_name);
`;

export type Member = { workspace_id: number; project_path: string; display_name: string; display_path: string; added_at: number };

export const createWorkspaceStore = async () => {
  const root = await temporaryRoot();
  const home = path.join(root, 'home');
  // The folder of alpha has a part that every page hides.
  const folders = {
    alpha: path.join(root, 'work', `password=${SECRET}`, 'alpha'),
    beta: path.join(root, 'work', 'beta'),
    gamma: path.join(root, 'work', 'gamma'),
    linked: path.join(root, 'work', 'linked-home'),
    home,
  };
  for (const folder of [folders.alpha, folders.beta, folders.gamma, home]) await fs.mkdir(folder, { recursive: true });
  await fs.symlink(home, folders.linked);
  const HOME_PROJECT = directoryIdentity(await fs.realpath(home));

  const store = path.join(root, 'store');
  const data = path.join(root, 'data');
  await fs.mkdir(store);
  await fs.mkdir(data, { mode: 0o700 });
  const file = path.join(store, 'context.db');
  const openCodeFile = path.join(root, '.local', 'share', 'opencode', 'opencode.db');
  await fs.mkdir(path.dirname(openCodeFile), { recursive: true });

  const change = <T>(run: (database: DatabaseSync) => T, target = file): T => {
    const database = new DatabaseSync(target);
    try {
      return run(database);
    } finally {
      database.close();
    }
  };
  const sessions: Array<[string, string, string]> = [
    ['ses_alpha', ALPHA, folders.alpha], ['ses_beta', BETA, folders.beta], ['ses_gamma', GAMMA, folders.gamma],
    ['ses_linked', LINKED, folders.linked], ['ses_home', HOME_PROJECT, home], ['ses_loose', LOOSE, ''],
  ];
  change((database) => {
    database.exec(`CREATE TABLE project (id TEXT PRIMARY KEY, name TEXT, worktree TEXT);
      CREATE TABLE session_v2 (id TEXT PRIMARY KEY, project_id TEXT, parent_id TEXT, title TEXT, directory TEXT, time_updated INTEGER, time_archived INTEGER)`);
    insert(database, 'project', { id: 'p_alpha', name: 'Alpha App', worktree: folders.alpha });
    for (const [id, , directory] of sessions) {
      insert(database, 'session_v2', { id, project_id: id === 'ses_alpha' ? 'p_alpha' : null, parent_id: null, title: '', directory, time_updated: 1, time_archived: null });
    }
  }, openCodeFile);
  change((database) => {
    database.exec(CONTEXT_SCHEMA);
    insert(database, 'schema_migrations', { version: 95, description: 'synthetic', applied_at: 1 });
    for (const [id, identity] of sessions) insert(database, 'session_projects', { session_id: id, harness: 'opencode2', project_path: identity });
    insert(database, 'memories', { id: 1, project_path: DELTA, status: 'active' });
    insert(database, 'workspaces', { id: 1, name: 'team', created_at: 100, updated_at: 100, share_categories: '["ARCHITECTURE","NAMING"]' });
    insert(database, 'workspaces', { id: 2, name: 'other', created_at: 100, updated_at: 100, share_categories: '["CONSTRAINTS"]' });
    insert(database, 'workspace_members', { workspace_id: 1, project_path: ALPHA, display_name: 'first', display_path: '/old/alpha', added_at: 5 });
    insert(database, 'workspace_members', { workspace_id: 1, project_path: BETA, display_name: 'second', display_path: '/old/beta', added_at: 6 });
    insert(database, 'workspace_members', { workspace_id: 2, project_path: GAMMA, display_name: 'gamma', display_path: '/old/gamma', added_at: 7 });
  });

  const all = <T>(sql: string): T[] => change((database) => database.prepare(sql).all().map((row) => ({ ...row })) as T[]);
  /** What the writes change: the workspaces, their members, and the epochs of the projects. */
  const rows = () => ({
    workspaces: all<{ id: number; name: string; created_at: number; updated_at: number; share_categories: string }>('SELECT * FROM workspaces ORDER BY id'),
    members: all<Member>('SELECT * FROM workspace_members ORDER BY workspace_id, project_path'),
    epochs: Object.fromEntries(all<{ project_path: string; project_memory_epoch: number }>('SELECT * FROM project_state')
      .map((row) => [row.project_path, row.project_memory_epoch])),
  });
  /** The token that a read gives for a workspace. */
  const version = async (id: number): Promise<string> => (await readWorkspaces(file)).workspaces!.find((workspace) => workspace.id === id)!.version!;
  const unchanged = async () => ({ store: await snapshot(store), data: await snapshot(data) });
  const copies = async (): Promise<Array<{ action: string; kept: Array<{ table: string; rows: Record<string, unknown>[] }> }>> => {
    const folder = path.join(data, 'recovery');
    const names = await fs.readdir(folder).catch(() => [] as string[]);
    return Promise.all(names.sort().map(async (name) => JSON.parse(await fs.readFile(path.join(folder, name), 'utf8'))));
  };

  const start = async (editing: Editing = {}) => {
    const service = await startService({ file, data, root }, { writes: workspaceWrites, ...editing });
    return service.write;
  };

  return { root, store, file, data, folders, home, HOME_PROJECT, change, rows, version, unchanged, copies, start };
};

export type WorkspaceStore = Awaited<ReturnType<typeof createWorkspaceStore>>;
