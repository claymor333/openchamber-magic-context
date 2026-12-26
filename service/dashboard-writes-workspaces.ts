// The writes of the Workspaces page. The statements and checks follow create_workspace,
// delete_workspace, and apply_workspace_changes of dashboard v0.21.7 (src-tauri/src/workspaces.rs,
// MIT License, see THIRD_PARTY_NOTICES.md).
import * as z from 'zod/mini';
import { WriteRefused, type DataWrite, type Kept, type Write, type WriteDatabase } from './dashboard-write.js';
import { hasColumns, readBoth } from './dashboard-db.js';
import { identityOf, readProjectIndex, shortIdentity, workspacesReady } from './dashboard-memories.js';
import { cardProjects, homeProject } from './dashboard-projects.js';
import { readSessions } from './dashboard-sessions.js';
import {
  MAX_MEMBERS, MEMBERS_SQL, SHARE_CATEGORIES, shareCategories, versionRow, workspaceVersion,
} from './dashboard-workspaces.js';
import { stringValue, tableColumns, type DataPaths } from './diagnostics.js';

const notAllowed = () => new WriteRefused('not-allowed');

const TABLES = {
  workspaces: ['id', 'name', 'created_at', 'updated_at', 'share_categories'],
  workspace_members: ['workspace_id', 'project_path', 'display_name', 'display_path', 'added_at'],
  project_state: ['project_path', 'project_memory_epoch', 'project_user_profile_version', 'updated_at'],
};

// ── The service's own project list ──────────────────────────

type Known = {
  /** The name and folder of the project's card. Null without a session. */
  card: { name: string; folder: string } | null;
  /** The name and folder in the dashboard's project picker. */
  name: string;
  path: string;
};

/**
 * Every project that the page can name, with its names and folders as they are on disk. A page gets
 * them hidden in part, so a write never takes them from the page.
 */
const readProjectList = async (paths: DataPaths): Promise<Map<string, Known & { home: boolean }>> => {
  const { value } = await readBoth(paths, (magicContext, openCode) => {
    const sessions = readSessions(magicContext, openCode);
    const index = sessions && readProjectIndex(magicContext, openCode, sessions);
    if (!sessions || !index || !workspacesReady(magicContext)) return null;
    const known = new Map<string, Known>();
    const cards = cardProjects(sessions);
    const memories = hasColumns(tableColumns(magicContext, 'memories'), 'project_path', 'status')
      ? magicContext.prepare("SELECT DISTINCT project_path FROM memories WHERE status = 'active'").all() : [];
    const members = magicContext.prepare('SELECT project_path, display_name, display_path FROM workspace_members').all();
    const picker = new Map(members.map((row) => [stringValue(row.project_path) ?? '', row]));
    const identities = new Set([...cards.keys(), ...picker.keys(), ...memories.map((row) => identityOf(stringValue(row.project_path) ?? ''))]);
    for (const identity of identities) {
      if (!identity) continue;
      const project = index.projects.get(identity);
      const member = picker.get(identity);
      const path = project?.path ?? stringValue(member?.display_path) ?? '';
      known.set(identity, {
        card: cards.get(identity) ?? null,
        name: project?.name || stringValue(member?.display_name) || shortIdentity(identity),
        path,
      });
    }
    return known;
  });
  if (!value) throw new WriteRefused('unavailable');
  const isHome = homeProject();
  return new Map([...value].map(([identity, project]) =>
    [identity, { ...project, home: isHome(identity, project.path) || isHome(identity, project.card?.folder ?? '') }]));
};

type Projects = Awaited<ReturnType<typeof readProjectList>>;

// ── Rows ────────────────────────────────────────────────────

type Member = { project_path: string; display_name: string; display_path: string };

const members = (database: WriteDatabase, id: number) => database.all(MEMBERS_SQL, id) as unknown as Member[];
const workspace = (database: WriteDatabase, id: number) =>
  database.get('SELECT id, name, share_categories FROM workspaces WHERE id = ?', id) as { id: number; name: string; share_categories: string | null } | undefined;

/** The workspace as the page read it, for the version check. */
const entry = (database: WriteDatabase, id: number, sent: string) => {
  const row = workspace(database, id);
  return { row: row && versionRow(row, members(database, id)), version: workspaceVersion, sent };
};

/** The whole rows of a workspace and its members, for the recovery copy. */
const stored = (database: WriteDatabase, id: number): Kept[] => [
  { table: 'workspaces', rows: database.all('SELECT * FROM workspaces WHERE id = ?', id) },
  { table: 'workspace_members', rows: database.all('SELECT * FROM workspace_members WHERE workspace_id = ? ORDER BY project_path', id) },
];

/** Magic Context rebuilds the memory block of a session when its project's epoch moves. */
const bumpEpochs = (database: WriteDatabase, projects: Iterable<string>, now: number): void => {
  for (const project of new Set(projects)) {
    if (!project) continue;
    database.run(`INSERT INTO project_state (project_path, project_memory_epoch, project_user_profile_version, updated_at)
      VALUES (?, 1, 0, ?)
      ON CONFLICT(project_path) DO UPDATE SET
        project_memory_epoch = project_memory_epoch + 1,
        updated_at = excluded.updated_at`, project, now);
  }
};

const paths = (rows: Member[]): string[] => rows.map((row) => row.project_path);
const touch = (database: WriteDatabase, id: number, now: number) => database.run('UPDATE workspaces SET updated_at = ? WHERE id = ?', now, id);
const insertMember = (database: WriteDatabase, id: number, member: Member, now: number) => database.run(
  `INSERT INTO workspace_members (workspace_id, project_path, display_name, display_path, added_at) VALUES (?, ?, ?, ?, ?)`,
  id, member.project_path, member.display_name, member.display_path, now);
const removeMember = (database: WriteDatabase, id: number, project: string) =>
  database.run('DELETE FROM workspace_members WHERE workspace_id = ? AND project_path = ?', id, project);
const rename = (database: WriteDatabase, id: number, project: string, name: string) =>
  database.run('UPDATE workspace_members SET display_name = ? WHERE workspace_id = ? AND project_path = ?', name, id, project);
const nameTaken = (database: WriteDatabase, name: string) => database.get('SELECT 1 FROM workspaces WHERE name = ?', name) !== undefined;

const trimmed = (name: string): string => {
  const text = name.trim();
  if (!text) throw notAllowed();
  return text;
};

// ── W1 and W2 ───────────────────────────────────────────────

const create: DataWrite<{ name: string }> = {
  body: z.strictObject({ name: z.string() }),
  tables: TABLES,
  entries: () => [],
  touches: () => ({ projects: [] }),
  text: (_database, { name }) => [{ stored: null, next: name, limit: Infinity }],
  recovery: () => [],
  apply: (database, input, { now }) => {
    const name = trimmed(input.name);
    if (nameTaken(database, name)) throw new WriteRefused('name-taken');
    database.run('INSERT INTO workspaces (name, created_at, updated_at) VALUES (?, ?, ?)', name, now, now);
  },
};

const chosen = { id: z.int(), version: z.string() };

const remove: DataWrite<{ id: number; version: string }> = {
  body: z.strictObject(chosen),
  tables: TABLES,
  entries: (database, { id, version }) => [entry(database, id, version)],
  touches: (database, { id }) => ({ projects: paths(members(database, id)) }),
  text: () => [],
  recovery: (database, { id }) => stored(database, id),
  apply: (database, { id }, { now }) => {
    const old = paths(members(database, id));
    // The members go with it: their rows name it with ON DELETE CASCADE.
    database.run('DELETE FROM workspaces WHERE id = ?', id);
    bumpEpochs(database, old, now);
  },
};

// ── W3 ──────────────────────────────────────────────────────

const category = z.enum(SHARE_CATEGORIES);
const saveBody = z.strictObject({
  ...chosen,
  name: z.optional(z.string()),
  add: z.optional(z.array(z.strictObject({ identity: z.string(), name: z.optional(z.string()) }))),
  remove: z.optional(z.array(z.string())),
  displayNames: z.optional(z.array(z.strictObject({ identity: z.string(), name: z.string() }))),
  shareCategories: z.optional(z.array(category)),
});
type Save = z.infer<typeof saveBody>;

/** The staged save against the stored rows. It throws WriteRefused for what workspaces.rs refuses. */
const plan = (database: WriteDatabase, input: Save, projects: Projects | null) => {
  const current = workspace(database, input.id)!;
  const old = members(database, input.id);
  const byIdentity = new Map(old.map((member) => [identityOf(member.project_path), member]));

  const removed = new Map((input.remove ?? []).map((given) => {
    const identity = identityOf(given);
    const member = byIdentity.get(identity);
    if (!member) throw notAllowed();
    return [identity, member];
  }));

  const elsewhere = new Set(database.all('SELECT project_path FROM workspace_members').map((row) => identityOf(String(row.project_path))));
  const added = new Map<string, Member>();
  for (const given of input.add ?? []) {
    const identity = identityOf(given.identity);
    const project = projects?.get(identity);
    // The home folder stays out, so that its sessions share no memories.
    if (!project || project.home || added.has(identity) || removed.has(identity) || elsewhere.has(identity)) throw notAllowed();
    added.set(identity, {
      project_path: identity,
      display_name: given.name === undefined ? project.name : trimmed(given.name),
      display_path: project.path,
    });
  }

  const final = new Map([...byIdentity].filter(([identity]) => !removed.has(identity)));
  for (const [identity, member] of added) final.set(identity, member);
  const names = new Map([...final].map(([identity, member]) => [identity, member.display_name]));
  const renamed: Array<{ member: Member; name: string }> = [];
  for (const change of input.displayNames ?? []) {
    const identity = identityOf(change.identity);
    const member = final.get(identity);
    if (!member) throw notAllowed();
    const name = trimmed(change.name);
    names.set(identity, name);
    if (added.has(identity)) member.display_name = name;
    else if (member.display_name !== name) renamed.push({ member, name });
  }
  if (new Set(names.values()).size !== names.size) throw new WriteRefused('name-taken');
  if (final.size > MAX_MEMBERS) throw notAllowed();

  const given = input.name === undefined ? current.name : trimmed(input.name);
  const name = given === current.name ? null : given;
  if (name !== null && nameTaken(database, name)) throw new WriteRefused('name-taken');

  const categories = input.shareCategories && SHARE_CATEGORIES.filter((item) => input.shareCategories!.includes(item));
  const shared = categories !== undefined && JSON.stringify(categories) !== JSON.stringify(shareCategories(current.share_categories));
  return { current, old, removed, added, renamed, names, name, categories, shared };
};

const save: DataWrite<Save, Projects | null> = {
  body: saveBody,
  tables: TABLES,
  prepare: async (input, context) => input.add?.length ? readProjectList(context.paths) : null,
  entries: (database, { id, version }) => [entry(database, id, version)],
  touches: (database, { id, add = [] }) => ({ projects: [...paths(members(database, id)), ...add.map(({ identity }) => identity)] }),
  text: (database, input, { prepared }) => {
    const { current, added, renamed, name } = plan(database, input, prepared);
    return [
      ...name === null ? [] : [{ stored: current.name, next: name }],
      ...renamed.map(({ member, name: next }) => ({ stored: member.display_name, next })),
      // The names that the user typed for new members, sent with the add or as a display name.
      // A missing one is the service's own.
      ...(input.add ?? []).flatMap(({ name: next }) => next === undefined ? [] : [{ stored: null, next }]),
      ...(input.displayNames ?? []).flatMap(({ identity, name: next }) => added.has(identityOf(identity)) ? [{ stored: null, next }] : []),
    ].map((change) => ({ ...change, limit: Infinity }));
  },
  recovery: (database, input, { prepared }) => {
    const { removed, renamed, name, shared } = plan(database, input, prepared);
    // A save that only adds members loses nothing.
    return removed.size || renamed.length || name !== null || shared ? stored(database, input.id) : [];
  },
  apply: (database, input, { now, prepared }) => {
    const { old, removed, added, renamed, names, name, categories, shared } = plan(database, input, prepared);
    const { id } = input;
    if (name !== null) database.run('UPDATE workspaces SET name = ? WHERE id = ?', name, id);
    for (const member of removed.values()) removeMember(database, id, member.project_path);
    // Two members can swap their names, so each changed one gets a name of its own first.
    const taken = new Set(names.values());
    renamed.forEach(({ member }, index) => {
      let temporary = `__magic_context_tmp_${id}_${now}_${index}`;
      while (taken.has(temporary)) temporary += '_';
      taken.add(temporary);
      rename(database, id, member.project_path, temporary);
    });
    for (const member of added.values()) insertMember(database, id, member, now);
    for (const { member, name: next } of renamed) rename(database, id, member.project_path, next);
    if (categories) database.run('UPDATE workspaces SET share_categories = ? WHERE id = ?', JSON.stringify(categories), id);
    touch(database, id, now);
    // A new name of the workspace is not part of a session's memory block, so it moves no epoch.
    if (removed.size || added.size || renamed.length || shared) bumpEpochs(database, [...paths(old), ...added.keys()], now);
  },
};

// ── P1 ──────────────────────────────────────────────────────

const side = z.strictObject(chosen);
const moveBody = z.strictObject({ identity: z.string(), to: side, from: z.optional(side) });
type Move = z.infer<typeof moveBody>;

/** Every row of one project: the one that the page saw decides which workspace it leaves. */
const memberOf = (database: WriteDatabase, identity: string) =>
  (database.all('SELECT workspace_id, project_path, display_name, display_path FROM workspace_members') as unknown as
    Array<Member & { workspace_id: number }>).find((row) => identityOf(row.project_path) === identity);

/**
 * The move of a project card, as the dashboard's two writes make it, in one transaction: it leaves
 * its workspace and joins the other with the same display name, or neither.
 */
const movePlan = (database: WriteDatabase, input: Move, projects: Projects) => {
  const identity = identityOf(input.identity);
  const project = projects.get(identity);
  if (!project?.card || project.home) throw notAllowed();
  const current = memberOf(database, identity);
  if (current?.workspace_id !== input.from?.id) throw new WriteRefused('changed');
  if (current?.workspace_id === input.to.id) throw notAllowed();
  const joined = members(database, input.to.id);
  const added: Member = {
    project_path: identity,
    display_name: current?.display_name ?? project.card.name,
    display_path: project.card.folder || current?.display_path || project.path,
  };
  if (joined.some((member) => member.display_name === added.display_name)) throw new WriteRefused('name-taken');
  if (joined.length >= MAX_MEMBERS) throw notAllowed();
  const left = current ? members(database, current.workspace_id) : [];
  return { current, added, epochs: [...paths(left), ...paths(joined), identity] };
};

const move: DataWrite<Move, Projects> = {
  body: moveBody,
  tables: TABLES,
  prepare: async (_input, context) => readProjectList(context.paths),
  entries: (database, { to, from }) => [to, ...from ? [from] : []].map(({ id, version }) => entry(database, id, version)),
  touches: (database, { identity, to, from }) => ({
    projects: [...[to, ...from ? [from] : []].flatMap(({ id }) => paths(members(database, id))), identity],
  }),
  text: () => [],
  // Only a move takes rows away.
  recovery: (database, input, { prepared }) => {
    const { current } = movePlan(database, input, prepared);
    return current ? stored(database, current.workspace_id) : [];
  },
  apply: (database, input, { now, prepared }) => {
    const { current, added, epochs } = movePlan(database, input, prepared);
    if (current) {
      removeMember(database, current.workspace_id, current.project_path);
      touch(database, current.workspace_id, now);
    }
    insertMember(database, input.to.id, added, now);
    touch(database, input.to.id, now);
    bumpEpochs(database, epochs, now);
  },
};

export const workspaceWrites: Record<string, Write> = {
  'workspace-move': move,
  'workspace-create': create,
  'workspace-delete': remove,
  'workspace-save': save,
};
