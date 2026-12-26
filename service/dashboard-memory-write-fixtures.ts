// A synthetic Magic Context database for the writes of memories. The tables, indexes, and triggers are
// those of schema 95 that these writes and their checks touch. It holds no real data.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { insert, temporaryRoot } from './dashboard-fixtures.js';
import { snapshot, startService } from './dashboard-write-fixtures.js';

const GUARD = (name: string, event: string, row: string) => `
  CREATE TRIGGER memories_authority_guard_${name} BEFORE ${event} ON memories
    WHEN EXISTS (SELECT 1 FROM authority_managed WHERE project_path = ${row}.project_path)
      AND COALESCE((SELECT enabled FROM context_privilege_state WHERE id = 1), 0) = 0
    BEGIN SELECT RAISE(ABORT, 'context.db memory writes are managed by the Rust module'); END;`;

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, description TEXT NOT NULL, applied_at INTEGER NOT NULL);
  CREATE TABLE memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT, project_path TEXT NOT NULL, category TEXT NOT NULL, content TEXT NOT NULL,
    normalized_hash TEXT NOT NULL, importance INTEGER, scope TEXT NOT NULL DEFAULT 'project',
    shareable INTEGER NOT NULL DEFAULT 0, source_session_id TEXT, source_type TEXT DEFAULT 'historian',
    seen_count INTEGER DEFAULT 1, retrieval_count INTEGER DEFAULT 0, first_seen_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL, last_retrieved_at INTEGER,
    status TEXT DEFAULT 'active', expires_at INTEGER, verification_status TEXT DEFAULT 'unverified',
    verified_at INTEGER, classified_at INTEGER, superseded_by_memory_id INTEGER, merged_from TEXT, metadata_json TEXT,
    mural_cue TEXT, mural_cue_hash TEXT, mural_cue_at INTEGER, mural_cue_rejection_count INTEGER NOT NULL DEFAULT 0,
    UNIQUE(project_path, category, normalized_hash)
  );
  CREATE INDEX idx_memories_project_status_category ON memories(project_path, status, category);
  CREATE VIRTUAL TABLE memories_fts USING fts5(content, category, content='memories', content_rowid='id', tokenize='porter unicode61');
  CREATE TRIGGER memories_ai AFTER INSERT ON memories BEGIN
    INSERT INTO memories_fts(rowid, content, category) VALUES (new.id, new.content, new.category);
  END;
  CREATE TRIGGER memories_ad AFTER DELETE ON memories BEGIN
    INSERT INTO memories_fts(memories_fts, rowid, content, category) VALUES ('delete', old.id, old.content, old.category);
  END;
  CREATE TRIGGER memories_au AFTER UPDATE ON memories BEGIN
    INSERT INTO memories_fts(memories_fts, rowid, content, category) VALUES ('delete', old.id, old.content, old.category);
    INSERT INTO memories_fts(rowid, content, category) VALUES (new.id, new.content, new.category);
  END;
  CREATE TABLE context_privilege_state (id INTEGER PRIMARY KEY CHECK(id = 1), enabled INTEGER NOT NULL DEFAULT 0);
  ${GUARD('insert', 'INSERT', 'NEW')}
  ${GUARD('update', 'UPDATE', 'OLD')}
  ${GUARD('delete', 'DELETE', 'OLD')}
  CREATE TABLE memory_embeddings (memory_id INTEGER NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
    embedding BLOB NOT NULL, model_id TEXT NOT NULL, PRIMARY KEY(memory_id, model_id));
  CREATE TABLE memory_verifications (memory_id INTEGER NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
    file_path TEXT NOT NULL, verified_at INTEGER NOT NULL, mapped_at INTEGER NOT NULL DEFAULT 0,
    mapping_origin TEXT NOT NULL DEFAULT 'mapper', PRIMARY KEY (memory_id, file_path));
  CREATE TABLE memory_mutation_log (id INTEGER PRIMARY KEY AUTOINCREMENT, project_path TEXT NOT NULL,
    mutation_type TEXT NOT NULL CHECK (mutation_type IN ('archive', 'delete', 'update', 'superseded')),
    target_memory_id INTEGER NOT NULL, superseded_by_id INTEGER, category TEXT, new_content TEXT, queued_at INTEGER NOT NULL);
  CREATE TABLE project_state (project_path TEXT PRIMARY KEY, project_memory_epoch INTEGER NOT NULL DEFAULT 0,
    project_user_profile_version INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE workspaces (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL, share_categories TEXT NOT NULL DEFAULT '["CONSTRAINTS"]');
  CREATE TABLE workspace_members (workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    project_path TEXT NOT NULL, display_name TEXT NOT NULL, display_path TEXT NOT NULL, added_at INTEGER NOT NULL,
    PRIMARY KEY (workspace_id, project_path));
  CREATE TABLE authority_managed (project_path TEXT PRIMARY KEY, context_store_uuid TEXT NOT NULL, marked_at INTEGER NOT NULL);
  CREATE TABLE authority_repair_pending (project_path TEXT PRIMARY KEY, started_at INTEGER NOT NULL);
  CREATE TABLE session_projects (session_id TEXT NOT NULL, harness TEXT NOT NULL DEFAULT 'opencode',
    project_path TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY(session_id, harness));
`;

export const PROJECT = 'git:abc1234';
/** A directory that an old row stores instead of the identity, and that identity. */
export const RAW_PATH = '/synthetic/old-project';
export const RAW_IDENTITY = `dir:${createHash('md5').update(RAW_PATH).digest('hex').slice(0, 12)}`;
export const DAY = 86_400_000;

/** As Magic Context and the dashboard make it: lower case, one space, MD5. */
export const hashOf = (content: string): string =>
  createHash('md5').update(content.toLowerCase().replace(/\s+/g, ' ').trim()).digest('hex');

export type Row = Record<string, unknown>;
export type Listed = { id: number; version: string; textVersion?: string; content: string; textHidden?: boolean; supersededBy?: number | null };

export const createMemoryStore = async () => {
  const root = await temporaryRoot();
  const store = path.join(root, 'store');
  await fs.mkdir(store);
  const file = path.join(store, 'context.db');
  const data = path.join(root, 'data');
  await fs.mkdir(data, { mode: 0o700 });
  const change = <T>(run: (database: DatabaseSync) => T): T => {
    const database = new DatabaseSync(file);
    try {
      return run(database);
    } finally {
      database.close();
    }
  };
  change((database) => {
    database.exec(SCHEMA);
    insert(database, 'schema_migrations', { version: 95, description: 'synthetic', applied_at: 1 });
  });

  let next = 1;
  /** One memory with its vector and its file mapping, as a memory that the Dreamer worked on has them. */
  const memory = (over: Record<string, SQLInputValue> = {}): number => {
    const id = next++;
    const content = String(over.content ?? `Fact ${id}`);
    change((database) => {
      insert(database, 'memories', {
        id, project_path: PROJECT, category: 'CONSTRAINTS', content, normalized_hash: hashOf(content), importance: 60,
        shareable: 1, first_seen_at: 1, created_at: 1, updated_at: 1_000 + id, last_seen_at: 1, status: 'active',
        classified_at: 5, mural_cue: 'cue', mural_cue_hash: 'h', mural_cue_at: 6, mural_cue_rejection_count: 2, ...over,
      });
      insert(database, 'memory_embeddings', { memory_id: id, embedding: new Uint8Array([1, 2]), model_id: 'synthetic' });
      insert(database, 'memory_verifications', { memory_id: id, file_path: `src/${id}.ts`, verified_at: 7 });
    });
    return id;
  };
  const rows = (table: string, order = 'rowid'): Row[] => change((database) =>
    database.prepare(`SELECT * FROM ${table} ORDER BY ${order}`).all().map((row) => ({ ...row })));
  const row = (id: number): Row | undefined => rows('memories').find((found) => found.id === id);
  const epochs = (): Record<string, number> => Object.fromEntries(rows('project_state')
    .map((found) => [String(found.project_path), Number(found.project_memory_epoch)]));
  /** The log without its IDs and times. */
  const log = () => rows('memory_mutation_log').map((entry) => [entry.project_path, entry.mutation_type,
    entry.target_memory_id, entry.superseded_by_id, entry.category, entry.new_content]);
  const workspace = (members: string[]): void => change((database) => {
    insert(database, 'workspaces', { id: 1, name: 'ws', created_at: 1, updated_at: 1 });
    for (const [at, member] of members.entries()) {
      insert(database, 'workspace_members', { workspace_id: 1, project_path: member, display_name: `m${at}`, display_path: `/m${at}`, added_at: 1 });
    }
  });
  const manage = (project: string): void => change((database) => {
    insert(database, 'authority_managed', { project_path: project, context_store_uuid: 'synthetic', marked_at: 1 });
  });
  /** The recovery copies, oldest first. */
  const copies = async (): Promise<Array<{ action: string; kept: Array<{ table: string; rows: Row[] }> }>> => {
    const folder = path.join(data, 'recovery');
    const names = (await fs.readdir(folder).catch(() => [])).sort();
    return Promise.all(names.map(async (name) => JSON.parse(await fs.readFile(path.join(folder, name), 'utf8'))));
  };
  // An empty write-ahead log holds nothing, and the last connection to close removes it.
  const empty = createHash('sha256').digest('hex');
  const bytes = async () => Object.fromEntries(Object.entries(await snapshot(store)).filter(([, hash]) => hash !== empty));
  return { root, store, file, data, change, memory, rows, row, epochs, log, workspace, manage, copies, bytes };
};
export type MemoryStore = Awaited<ReturnType<typeof createMemoryStore>>;

/** The service of a store, and what the page reads of it. */
export const startMemoryService = async (store: MemoryStore, editing: Parameters<typeof startService>[1] = {}) => {
  const service = await startService(store, editing);
  /** Each memory as the page gets it, by ID. */
  const listed = async (): Promise<Map<number, Listed>> => {
    const answer = await service.send('GET', '/dashboard/memories?status=any');
    return new Map((answer.body.memories as Listed[]).map((memory) => [memory.id, memory]));
  };
  /** What a write sends to name a memory as the page read it. */
  const seen = async (...ids: number[]) => {
    const found = await listed();
    return ids.map((id) => ({ id, version: found.get(id)!.version ?? 'none' }));
  };
  /** What a save of a new text sends: the version of the text alone. */
  const seenText = async (id: number) => ({ id, version: (await listed()).get(id)!.textVersion ?? 'none' });
  return { ...service, listed, seen, seenText };
};
