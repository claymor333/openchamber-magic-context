// The Workspaces view. Queries, order, and counts follow the Magic Context dashboard v0.21.7
// (src-tauri/src/workspaces.rs, list_workspaces).
import type { DatabaseSync } from 'node:sqlite';
import type { Workspaces } from '../dashboard-records-shared.js';
import type { ServiceConfig } from './config.js';
import { hasColumns, readFrom } from './dashboard-db.js';
import { answerBudget, identityOf, placeholders, safeText, storedPaths, workspacesReady } from './dashboard-memories.js';
import { finiteNumber, stringValue, tableColumns, timestamp } from './diagnostics.js';
import { redactSecretText } from './redaction.js';
import { entryVersion } from './write-version.js';

const MAX_WORKSPACES = 200;
export const MAX_MEMBERS = 200;
export const SHARE_CATEGORIES = ['PROJECT_RULES', 'ARCHITECTURE', 'CONSTRAINTS', 'CONFIG_VALUES', 'NAMING'] as const;

export const MEMBERS_SQL = `SELECT project_path, display_name, display_path, added_at FROM workspace_members
  WHERE workspace_id = ? ORDER BY display_name ASC, project_path LIMIT ${MAX_MEMBERS + 1}`;

/** The version of a workspace with its members, which a write of it must still find. */
export const workspaceVersion = entryVersion('workspace', ['id', 'name', 'share_categories', 'members']);
export const versionRow = (workspace: object, members: object[]) => ({
  ...workspace,
  members: members.map((row) => {
    const { project_path, display_name, display_path } = row as Record<string, unknown>;
    return [project_path, display_name, display_path];
  }),
});

/** A missing or damaged value shares every category, as Magic Context treats it. */
export const shareCategories = (stored: string | null): string[] => {
  const all = [...SHARE_CATEGORIES];
  if (stored === null) return all;
  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch {
    return all;
  }
  if (!Array.isArray(value) || !value.every((item) => all.includes(item))) return all;
  return all.filter((category) => value.includes(category));
};

/** Active and permanent memories of a member. Null without a memory table. */
const memberMemories = (database: DatabaseSync): ((identity: string) => number | null) => {
  if (!hasColumns(tableColumns(database, 'memories'), 'project_path', 'status')) return () => null;
  return (identity) => {
    const stored = storedPaths(database, 'memories', identity);
    if (!stored.length) return 0;
    return finiteNumber(database.prepare(`SELECT COUNT(*) AS count FROM memories
      WHERE status IN ('active', 'permanent') AND project_path IN (${placeholders(stored)})`).get(...stored)?.count);
  };
};

export const readWorkspaces = async (databasePath: string, now = () => new Date()): Promise<Workspaces> => {
  const { state, value } = await readFrom(databasePath, (database) => {
    if (!workspacesReady(database)) return null;
    const count = memberMemories(database);
    let complete = true;
    let truncated = false;
    const rows = database.prepare(`SELECT id, name, created_at, updated_at, share_categories FROM workspaces
      ORDER BY name ASC, id LIMIT ${MAX_WORKSPACES + 1}`).all();
    const members = database.prepare(MEMBERS_SQL);
    const workspaces = rows.slice(0, MAX_WORKSPACES).map((row): NonNullable<Workspaces['workspaces']>[number] => {
      const found = members.all(finiteNumber(row.id) ?? 0);
      truncated ||= found.length > MAX_MEMBERS;
      return {
        id: finiteNumber(row.id) ?? 0,
        name: safeText(row.name) ?? '',
        createdAt: timestamp(row.created_at),
        updatedAt: timestamp(row.updated_at),
        shareCategories: shareCategories(stringValue(row.share_categories)),
        // A workspace with more members than the page gets cannot be changed here.
        ...found.length > MAX_MEMBERS ? {} : { version: workspaceVersion.of(versionRow(row, found)) },
        members: found.slice(0, MAX_MEMBERS).map((member) => {
          const identity = stringValue(member.project_path) ?? '';
          const memories = count(identityOf(identity));
          complete &&= memories !== null;
          return {
            identity: redactSecretText(identityOf(identity)),
            name: safeText(member.display_name) ?? '',
            path: safeText(member.display_path) ?? '',
            memories,
            addedAt: timestamp(member.added_at),
          };
        }),
      };
    });
    const budget = answerBudget();
    const shown = workspaces.filter(budget.fits);
    return { workspaces: shown, truncated: budget.truncated || truncated || rows.length > MAX_WORKSPACES, complete };
  });
  return {
    schemaVersion: 1,
    observedAt: now().toISOString(),
    state: value && !value.complete ? 'partial' : state,
    workspaces: value?.workspaces ?? null,
    truncated: value?.truncated ?? false,
  };
};

/** Route entries in the shape of `dashboard-routes.ts`. */
export const workspaceRoutes = {
  '/dashboard/workspaces': {
    params: {},
    read: (config: ServiceConfig) => readWorkspaces(config.paths.magicContextDatabase),
  },
};
