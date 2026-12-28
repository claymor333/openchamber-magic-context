// The cost of a session and its subagents, from the session rows of the OpenCode database. No message is read.
import { STORES } from './dashboard-sessions.js';
import { openDatabase } from './database-wait.js';
import { loadSqlite, tableColumns } from './diagnostics.js';
import type { SessionCost } from '../shared.js';

/** A larger tree has no total: a part of it would be a wrong one. */
export const SESSION_TREE_LIMIT = 1_000;

/**
 * The rules of the built-in card: the total is the session and every session under it by the parent ID, and it
 * is unknown, not smaller, when one of those costs is unknown. `UNION` ends a circle of parent IDs.
 */
export const readSessionCost = async (databasePath: string, sessionId: string): Promise<SessionCost> => {
  const result: SessionCost = { schemaVersion: 1, sessionId, state: 'unavailable', total: null, own: null, subagents: null, subagentCount: 0 };
  const sqlite = await loadSqlite();
  if (!sqlite) return result;
  let database: ReturnType<typeof openDatabase> | null = null;
  try {
    database = openDatabase(sqlite, databasePath);
    let readable = false;
    for (const { sessions } of STORES) {
      const columns = tableColumns(database, sessions);
      if (!columns.has('id') || !columns.has('parent_id')) continue;
      readable = true;
      const cost = columns.has('cost') ? 's.cost' : 'NULL';
      const rows = database.prepare(`
        WITH RECURSIVE tree(id) AS (
          SELECT id FROM ${sessions} WHERE id = ?
          UNION SELECT s.id FROM ${sessions} s JOIN tree ON s.parent_id = tree.id
          LIMIT ${SESSION_TREE_LIMIT + 1}
        )
        SELECT s.id AS id, ${cost} AS cost FROM tree JOIN ${sessions} s ON s.id = tree.id
      `).all(sessionId);
      const root = rows.find((row) => row.id === sessionId);
      if (!root) continue;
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
