// OpenCode sessions with what Magic Context records about them. The rules follow the Magic Context
// dashboard v0.20.0 (src-tauri/src/db.rs). From message rows only IDs, times, and token, model,
// agent and finish fields are ever read.
import type { DatabaseSync } from 'node:sqlite';
import { hasColumns } from './dashboard-db.js';
import { finiteNumber, stringValue, tableColumns } from './diagnostics.js';

export type Harness = 'opencode' | 'opencode2';

export type SessionRow = {
  id: string;
  harness: Harness;
  title: string;
  projectName: string;
  worktree: string;
  directory: string;
  updatedAt: number;
  archived: boolean;
  parentId: string;
  identity: string;
  subagent: boolean;
};

// Newest store first: OpenCode 2 owns every session that it migrated from OpenCode 1.
export const STORES = [
  { harness: 'opencode2', sessions: 'session_v2', messages: 'session_message' },
  { harness: 'opencode', sessions: 'session', messages: 'message' },
] as const;

/** The project identity of a session: recorded for this harness, otherwise for any harness. */
const identityLookup = (magicContext: DatabaseSync): ((harness: Harness, id: string) => string) | null => {
  if (!hasColumns(tableColumns(magicContext, 'session_projects'), 'session_id', 'harness', 'project_path')) return null;
  const exact = new Map<string, string>();
  const any = new Map<string, string>();
  for (const row of magicContext.prepare('SELECT session_id, harness, project_path FROM session_projects').all()) {
    const id = stringValue(row.session_id);
    const identity = stringValue(row.project_path);
    if (!id || !identity) continue;
    exact.set(`${stringValue(row.harness)}\n${id}`, identity);
    if (!any.has(id)) any.set(id, identity);
  }
  return (harness, id) => exact.get(`${harness}\n${id}`) ?? any.get(id) ?? '';
};

const subagents = (magicContext: DatabaseSync): Set<string> => {
  if (!hasColumns(tableColumns(magicContext, 'session_meta'), 'session_id', 'harness', 'is_subagent')) return new Set();
  return new Set(magicContext.prepare("SELECT session_id FROM session_meta WHERE harness IN ('opencode', 'opencode2') AND is_subagent != 0")
    .all().map((row) => stringValue(row.session_id) ?? ''));
};

/** Every session of both stores, archived ones included. Null when a needed table is missing. */
export const readSessions = (magicContext: DatabaseSync, openCode: DatabaseSync): SessionRow[] | null => {
  const identityOf = identityLookup(magicContext);
  if (!identityOf) return null;
  const subagentIds = subagents(magicContext);
  const projects = hasColumns(tableColumns(openCode, 'project'), 'id', 'name', 'worktree');
  const owned = new Set<string>();
  const sessions: SessionRow[] = [];
  let readable = false;
  for (const store of STORES) {
    const columns = tableColumns(openCode, store.sessions);
    if (!hasColumns(columns, 'id', 'directory', 'time_updated')) continue;
    readable = true;
    const field = (name: string) => columns.has(name) ? `s.${name}` : 'NULL';
    const rows = openCode.prepare(`
      SELECT s.id AS id, ${field('title')} AS title, s.directory AS directory, s.time_updated AS updated,
        ${field('time_archived')} AS archived, ${field('parent_id')} AS parent_id,
        ${projects && columns.has('project_id') ? 'p.name' : 'NULL'} AS name,
        ${projects && columns.has('project_id') ? 'p.worktree' : 'NULL'} AS worktree
      FROM ${store.sessions} s ${projects && columns.has('project_id') ? 'LEFT JOIN project p ON p.id = s.project_id' : ''}
    `).all();
    for (const row of rows) {
      const id = stringValue(row.id);
      if (!id || owned.has(id)) continue;
      owned.add(id);
      sessions.push({
        id,
        harness: store.harness,
        title: stringValue(row.title) ?? '',
        projectName: stringValue(row.name) ?? '',
        worktree: stringValue(row.worktree) ?? '',
        directory: stringValue(row.directory) ?? '',
        updatedAt: finiteNumber(row.updated) ?? 0,
        archived: row.archived !== null,
        parentId: stringValue(row.parent_id) ?? '',
        identity: identityOf(store.harness, id),
        subagent: subagentIds.has(id),
      });
    }
  }
  return readable ? sessions : null;
};
