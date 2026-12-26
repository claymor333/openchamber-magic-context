// The Projects view: one card per project identity, with the dashboard's counting rules.
import { createHash } from 'node:crypto';
import { existsSync, realpathSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { ProjectCard, Projects } from '../dashboard-shared.js';
import { hasColumns, readBoth } from './dashboard-db.js';
import { readSessions, type Harness } from './dashboard-sessions.js';
import { finiteNumber, stringValue, tableColumns, type DataPaths } from './diagnostics.js';
import { redactSecretText } from './redaction.js';

const MAX_CARDS = 200;

/** Older rows store a directory where newer ones store the identity (`git:` or `dir:`). */
const identityOfStored = (value: string): string => /^(git|dir):/.test(value)
  ? value
  : `dir:${createHash('md5').update(path.resolve(value)).digest('hex').slice(0, 12)}`;

const memoryCounts = (magicContext: DatabaseSync): Map<string, number> | null => {
  if (!hasColumns(tableColumns(magicContext, 'memories'), 'project_path', 'status')) return null;
  const counts = new Map<string, number>();
  const rows = magicContext.prepare("SELECT project_path, COUNT(*) AS count FROM memories WHERE status IN ('active', 'permanent') GROUP BY project_path").all();
  for (const row of rows) {
    const stored = stringValue(row.project_path);
    if (!stored) continue;
    const identity = identityOfStored(stored);
    counts.set(identity, (counts.get(identity) ?? 0) + (finiteNumber(row.count) ?? 0));
  }
  return counts;
};

const workspaceNames = (magicContext: DatabaseSync): Map<string, string> => {
  const names = new Map<string, string>();
  if (!hasColumns(tableColumns(magicContext, 'workspaces'), 'id', 'name')
    || !hasColumns(tableColumns(magicContext, 'workspace_members'), 'workspace_id', 'project_path')) return names;
  const rows = magicContext.prepare('SELECT m.project_path, w.name FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id').all();
  for (const row of rows) names.set(stringValue(row.project_path) ?? '', stringValue(row.name) ?? '');
  return names;
};

/** A main checkout has `.git` as a directory, a worktree has it as a file. */
const isMainCheckout = (directory: string): boolean => {
  try {
    return statSync(path.join(directory, '.git')).isDirectory();
  } catch {
    return false;
  }
};

/** The directory that names a project: a main checkout first, then the shortest path. */
export const representative = (directories: Set<string>): string => {
  let best = '';
  let bestIsMain = false;
  for (const directory of directories) {
    const main = isMainCheckout(directory);
    if (!best || (main && !bestIsMain) || (main === bestIsMain && directory.length < best.length)) {
      best = directory;
      bestIsMain = main;
    }
  }
  return best;
};

const baseName = (directory: string): string => path.basename(directory) || directory;

/** The directories of each project's sessions. An archived session gives none. */
const foldersOf = (sessions: NonNullable<ReturnType<typeof readSessions>>): Map<string, Set<string>> => {
  const folders = new Map<string, Set<string>>();
  for (const { identity, archived, directory } of [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)) {
    if (identity && !archived && directory) folders.set(identity, (folders.get(identity) ?? new Set()).add(directory));
  }
  return folders;
};

type Group = { sessions: number; lastActivity: number; label: string; harnesses: Set<Harness> };
type Sessions = NonNullable<ReturnType<typeof readSessions>>;

/** The sessions of each project that make its card. */
const groupsOf = (sessions: Sessions): Map<string, Group> => {
  const groups = new Map<string, Group>();
  for (const session of [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)) {
    if (!session.identity) continue;
    // An archived session makes no card and gives no name to one.
    if (session.archived) continue;
    let group = groups.get(session.identity);
    if (!group) groups.set(session.identity, group = { sessions: 0, lastActivity: 0, label: '', harnesses: new Set() });
    group.harnesses.add(session.harness);
    const label = session.projectName || baseName(session.directory || session.worktree);
    if (!group.label && label !== '/') group.label = label;
    if (!session.subagent) {
      group.sessions += 1;
      group.lastActivity = Math.max(group.lastActivity, session.updatedAt);
    } else if (group.lastActivity === 0) {
      group.lastActivity = session.updatedAt;
    }
  }
  return groups;
};

const cardName = (identity: string, group: Group, directory: string): string =>
  directory ? baseName(directory) : group.label || identity.replace(/^(git|dir):(.{10}).*/, '$1:$2…');

/** Each card's name and folder as they are on disk, for the writes. A page gets both hidden in part. */
export const cardProjects = (sessions: Sessions): Map<string, { name: string; folder: string }> => {
  const folders = foldersOf(sessions);
  return new Map([...groupsOf(sessions)].map(([identity, group]) => {
    const folder = representative(folders.get(identity) ?? new Set());
    return [identity, { name: cardName(identity, group, folder), folder }];
  }));
};

/** The home folder is kept out of workspaces, as in the dashboard: by its identity and by its path. */
export const homeProject = (): ((identity: string, directory: string) => boolean) => {
  const real = (directory: string): string | null => {
    try {
      return realpathSync(directory);
    } catch {
      return null;
    }
  };
  const home = real(os.homedir());
  if (!home) return () => false;
  const identity = identityOfStored(home);
  return (project, directory) => project === identity || (directory !== '' && real(directory) === home);
};

const cardsFrom = (magicContext: DatabaseSync, openCode: DatabaseSync): { cards: ProjectCard[]; truncated: boolean } | null => {
  const sessions = readSessions(magicContext, openCode);
  if (!sessions) return null;
  const memories = memoryCounts(magicContext);
  const workspaces = workspaceNames(magicContext);
  const groups = groupsOf(sessions);
  const directories = foldersOf(sessions);
  const isHome = homeProject();

  const cards: ProjectCard[] = [];
  for (const [identity, group] of [...groups].sort((a, b) => b[1].lastActivity - a[1].lastActivity)) {
    const directory = representative(directories.get(identity) ?? new Set());
    const memoryCount = memories ? memories.get(identity) ?? 0 : null;
    // Without memories, a project whose directory is gone was a temporary worktree.
    if (!memoryCount && (group.sessions === 0 || (directory && !existsSync(directory)))) continue;
    const name = cardName(identity, group, directory);
    const workspace = workspaces.get(identity);
    cards.push({
      identity,
      name: redactSecretText(name),
      path: redactSecretText(directory),
      harnesses: [...group.harnesses].sort(),
      sessions: group.sessions,
      memories: memoryCount,
      workspace: workspace ? redactSecretText(workspace) : null,
      // OpenCode stores milliseconds.
      lastActivity: group.lastActivity > 0 ? new Date(group.lastActivity).toISOString() : null,
      ...isHome(identity, directory) ? { home: true } : {},
    });
  }
  return { cards: cards.slice(0, MAX_CARDS), truncated: cards.length > MAX_CARDS };
};

/**
 * The folder of each project by its identity, as it is on disk. For the writes of the service, such
 * as the display path of a workspace member: a card has it hidden, so never take it from the page.
 * Null when it cannot be read.
 */
export const readProjectFolders = async (
  paths: Pick<DataPaths, 'magicContextDatabase' | 'openCodeDatabase'>,
): Promise<Map<string, string> | null> => (await readBoth(paths, (magicContext, openCode) => {
  const sessions = readSessions(magicContext, openCode);
  return sessions && new Map([...foldersOf(sessions)].map(([identity, folders]) => [identity, representative(folders)]));
})).value ?? null;

export const readProjects = async (
  paths: Pick<DataPaths, 'magicContextDatabase' | 'openCodeDatabase'>,
  now = () => new Date(),
): Promise<Projects> => {
  const { state, value } = await readBoth(paths, cardsFrom);
  return {
    schemaVersion: 1,
    observedAt: now().toISOString(),
    state: value?.cards.some((card) => card.memories === null) ? 'partial' : state,
    cards: value?.cards ?? [],
    truncated: value?.truncated ?? false,
  };
};
