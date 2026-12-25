// Items with equal times stand in the order of dashboard v0.21.7. Its queries sort by the time only,
// so SQLite leaves equal times in the order of the index that it walks, and that order differs with
// the filters. The tables below have the indexes of Magic Context 0.49, and the hashes run against
// the IDs.
import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { readDirectives } from './dashboard-directives.js';
import { insert, removeRoots, temporaryRoot } from './dashboard-fixtures.js';
import { readMemories } from './dashboard-memories.js';

afterEach(removeRoots);

const GIT = `git:${'a'.repeat(40)}`;
const TIME = 1_790_000_000_000;

const store = async (fill: (db: DatabaseSync) => void) => {
  const file = path.join(await temporaryRoot(), 'context.db');
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE memories (id INTEGER PRIMARY KEY, project_path TEXT, category TEXT, content TEXT, status TEXT,
      normalized_hash TEXT, updated_at INTEGER);
    CREATE INDEX idx_memories_project_status_category ON memories(project_path, status, category);
    CREATE INDEX idx_memories_project_category_hash ON memories(project_path, category, normalized_hash);
    CREATE TABLE user_memories (id INTEGER PRIMARY KEY, content TEXT, status TEXT, promoted_at INTEGER,
      source_candidate_ids TEXT, created_at INTEGER, updated_at INTEGER);
    CREATE TABLE user_memory_candidates (id INTEGER PRIMARY KEY, content TEXT, session_id TEXT,
      source_compartment_start INTEGER, source_compartment_end INTEGER, created_at INTEGER);
    CREATE INDEX idx_umc_created ON user_memory_candidates(created_at);
  `);
  fill(db);
  db.close();
  return file;
};

/** 450 memories of one time: every seventh is permanent. */
const equalMemories = () => store((db) => {
  for (let id = 1; id <= 450; id += 1) {
    insert(db, 'memories', { id, project_path: GIT, category: 'NAMING', content: `odd note ${id}`,
      status: id % 7 ? 'active' : 'permanent', normalized_hash: String(1000 - id), updated_at: TIME });
  }
});

/** The list query of v0.21.7 with these conditions, which the page of the extension must follow. */
const dashboard = (file: string, conditions: string, values: string[]): number[] => {
  const db = new DatabaseSync(file, { readOnly: true });
  const rows = db.prepare(`SELECT m.id, m.project_path, m.category, m.content, m.status, m.updated_at FROM memories m
    WHERE 1=1 ${conditions} ORDER BY m.updated_at DESC LIMIT 1000 OFFSET 0`).all(...values);
  db.close();
  return rows.map((row) => Number(row.id));
};

const pages = async (file: string, query: Parameters<typeof readMemories>[1]): Promise<number[]> => {
  const ids: number[] = [];
  for (const offset of [0, 200, 400]) ids.push(...(await readMemories(file, { ...query, offset })).memories!.map((memory) => memory.id));
  return ids;
};

const falling = Array.from({ length: 450 }, (_, index) => 450 - index);
const rising = [...falling].reverse();

describe('equal times', () => {
  // [name, the query of the page, the conditions of the dashboard, their values, the expected order]
  const lists: [string, Parameters<typeof readMemories>[1], string, string[], number[]][] = [
    ['one project', { project: GIT, category: 'NAMING' },
      "AND m.project_path IN (?) AND m.status != 'archived' AND m.category = ?", [GIT, 'NAMING'], falling],
    ['one project, short search', { project: GIT, category: 'NAMING', search: 'od' },
      "AND m.project_path IN (?) AND m.status != 'archived' AND m.category = ?", [GIT, 'NAMING'], falling],
    ['one project, every status', { project: GIT, category: 'NAMING', status: 'any' },
      'AND m.project_path IN (?) AND m.category = ?', [GIT, 'NAMING'], falling],
    ['one project, one status', { project: GIT, category: 'NAMING', status: 'active' },
      'AND m.project_path IN (?) AND m.status = ? AND m.category = ?', [GIT, 'active', 'NAMING'], rising.filter((id) => id % 7)],
    ['every project', { category: 'NAMING' }, "AND m.status != 'archived' AND m.category = ?", ['NAMING'], rising],
  ];
  for (const [name, query, conditions, values, expected] of lists) {
    test(`memories of ${name} keep the order of the dashboard, across pages`, async () => {
      const file = await equalMemories();
      assert.deepEqual(dashboard(file, conditions, values), expected, 'the order of the dashboard');
      assert.deepEqual(await pages(file, query), expected);
    });
  }

  test('user directives and their candidates keep the order of the dashboard', async () => {
    const file = await store((db) => {
      for (let id = 1; id <= 6; id += 1) {
        const time = id > 3 ? TIME + 1 : TIME;
        insert(db, 'user_memories', { id, content: `directive ${id}`, status: 'active', created_at: time, updated_at: time });
        insert(db, 'user_memory_candidates', { id, content: `candidate ${id}`, session_id: 'ses_a', created_at: time });
      }
    });
    const result = await readDirectives(file);
    assert.deepEqual(result.memories!.map((item) => item.id), [4, 5, 6, 1, 2, 3], 'directives');
    assert.deepEqual(result.candidates!.map((item) => item.id), [6, 5, 4, 3, 2, 1], 'candidates');
  });
});
