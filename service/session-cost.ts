// The cost of a session and the sessions under it, from the session rows of the OpenCode database. No message is read.
import { STORES } from './dashboard-sessions.js';
import { openDatabase } from './database-wait.js';
import { loadSqlite, tableColumns } from './diagnostics.js';
import type { SessionCost } from '../shared.js';

/** A larger tree has no total: a part of it would be a wrong one. */
export const SESSION_TREE_LIMIT = 1_000;

/** A field of the metadata of a row. Metadata that is not JSON reads as none: it would end the whole read. */
const data = (column: string): string => `CASE WHEN json_valid(${column}) THEN ${column} END`;
const field = (path: string): string => `json_extract(data, '$.openchamber.${path}')`;
const text = (path: string): string => `json_type(data, '$.openchamber.${path}') = 'text'`;

/**
 * The sessions that OpenChamber links to another one by metadata, as its `sessionParentID` reads the link: a
 * workflow agent, or a session that it started for another one (`operator-child`), unless another machine owns
 * that one. A parent ID of the row comes first. No index serves this, so each read looks at every row once.
 */
const linkedSessions = (database: ReturnType<typeof openDatabase>, sessions: string): Map<string, string[]> => {
  const rows = database.prepare(`
    SELECT id, ${field('parentID')} AS parent FROM (
      SELECT id, ${data('metadata')} AS data FROM ${sessions}
      WHERE (parent_id IS NULL OR parent_id = '') AND instr(metadata, '"parentID"') > 0
    )
    WHERE ${field('kind')} IN ('workflow-agent', 'operator-child') AND ${text('parentID')}
      AND NOT COALESCE(${field('kind')} = 'operator-child'
        AND ${text('remoteOwner.hub')} AND ${field('remoteOwner.hub')} != ''
        AND ${text('remoteOwner.hubLabel')}
        AND ${text('remoteOwner.sessionId')} AND ${field('remoteOwner.sessionId')} != '', 0)
  `).all();
  const children = new Map<string, string[]>();
  for (const { id, parent } of rows) {
    const siblings = children.get(parent as string);
    if (siblings) siblings.push(id as string);
    else children.set(parent as string, [id as string]);
  }
  return children;
};

type CostRow = { id: string; cost: unknown; archived: number; hidden: number };

/**
 * The session and the sessions under it that the built-in card counts, or `undefined` without the session. A
 * session that OpenChamber hides is not one of them. An archived session is one only under an archived session.
 * A circle of links ends at a session that is counted already. More than the limit of sessions are not read.
 */
const sessionTree = (database: ReturnType<typeof openDatabase>, sessions: string, columns: Set<string>, sessionId: string): CostRow[] | undefined => {
  const metadata = columns.has('metadata');
  const select = `SELECT id, ${columns.has('cost') ? 'cost' : 'NULL'} AS cost,
    ${columns.has('time_archived') ? 'COALESCE(time_archived, 0) != 0' : '0'} AS archived,
    ${metadata ? `COALESCE(json_type(${data('metadata')}, '$.hidden') = 'true', 0)` : '0'} AS hidden
    FROM ${sessions}`;
  const one = database.prepare(`${select} WHERE id = ?`);
  const root = one.get(sessionId) as CostRow | undefined;
  if (!root) return undefined;
  const subagents = database.prepare(`${select} WHERE parent_id = ?`);
  const linked = metadata ? linkedSessions(database, sessions) : new Map<string, string[]>();
  const tree = [root];
  const counted = new Set([sessionId]);
  for (let index = 0; index < tree.length && tree.length <= SESSION_TREE_LIMIT; index += 1) {
    const parent = tree[index]!;
    const children = [
      ...subagents.all(parent.id) as CostRow[],
      ...(linked.get(parent.id) ?? []).map((id) => one.get(id) as CostRow),
    ];
    for (const child of children) {
      if (child.hidden || (child.archived && !parent.archived) || counted.has(child.id)) continue;
      counted.add(child.id);
      tree.push(child);
    }
  }
  return tree;
};

/**
 * The rules of the built-in card: the total is the session and every session under it, by the parent ID of the
 * row or by the link in its metadata. It is unknown, not smaller, when one of those costs is unknown.
 */
export const readSessionCost = async (databasePath: string, sessionId: string): Promise<SessionCost> => {
  const result: SessionCost = { schemaVersion: 1, sessionId, state: 'unavailable', total: null, own: null, subagents: null, subagentCount: 0 };
  const sqlite = await loadSqlite();
  if (!sqlite) return result;
  let database: ReturnType<typeof openDatabase> | null = null;
  try {
    database = openDatabase(sqlite, databasePath);
    // One state of the database for all the statements of the walk; closing ends it.
    database.exec('BEGIN');
    let readable = false;
    for (const { sessions } of STORES) {
      const columns = tableColumns(database, sessions);
      if (!columns.has('id') || !columns.has('parent_id')) continue;
      readable = true;
      const rows = sessionTree(database, sessions, columns, sessionId);
      if (!rows) continue;
      const root = rows[0]!;
      result.state = 'ready';
      if (rows.length > SESSION_TREE_LIMIT) return result;
      result.subagentCount = rows.length - 1;
      let total = 0;
      for (const row of rows) {
        if (typeof row.cost !== 'number' || !Number.isFinite(row.cost) || row.cost < 0) return result;
        total += row.cost;
      }
      const own = root.cost as number;
      return { ...result, total, own, subagents: total - own };
    }
    if (readable) result.state = 'ready';
    return result;
  } catch {
    return result;
  } finally {
    database?.close();
  }
};
