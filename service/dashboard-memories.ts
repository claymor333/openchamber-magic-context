// The Memories view: list, counts, project picker, and mural. Queries, order, limits, and names follow
// the Magic Context dashboard v0.21.7 (src-tauri/src/db.rs). The other new readers share the helpers here.
import { createHash } from 'node:crypto';
import path from 'node:path';
import type { DatabaseSync, SQLInputValue, SQLOutputValue } from 'node:sqlite';
import type { MemoryProjects, MemoryRecord, Memories, MemoryStats, Mural } from '../dashboard-records-shared.js';
import type { ReadState } from '../dashboard-shared.js';
import type { ServiceConfig } from './config.js';
import { eventLoopTurn, hasColumns, openReadOnly, readBoth, readFrom } from './dashboard-db.js';
import { representative } from './dashboard-projects.js';
import { readSessions, type SessionRow } from './dashboard-sessions.js';
import { finiteNumber, loadSqlite, stringValue, tableColumns, timestamp } from './diagnostics.js';
import { redactSecretText } from './redaction.js';
import { entryVersion } from './write-version.js';

/** The stored fields that the page shows and that a write of a memory changes. */
export const memoryVersion = entryVersion('memory', ['id', 'project_path', 'category', 'content', 'status', 'expires_at']);
/** What a new text replaces. A change of the other fields leaves it, so it does not end an edit. */
export const memoryTextVersion = entryVersion('memory-text', ['id', 'project_path', 'content']);

const PAGE_SIZE = 200;
const MAX_PROJECTS = 500;
// The host drops an answer over 8,000,000 bytes. Whole entries are left out before that.
const MAX_ENTRY_BYTES = 7_500_000;
const MAX_MURAL_BYTES = 4 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// ── Helpers ─────────────────────────────────────────────────

export const safeText = (value: SQLOutputValue | undefined): string | null => {
  const text = stringValue(value);
  return text === null ? null : redactSecretText(text);
};

/** Older rows store a directory where newer ones store the identity (`git:` or `dir:`). */
export const identityOf = (stored: string): string => /^(git|dir):/.test(stored)
  ? stored
  : `dir:${createHash('md5').update(path.resolve(stored)).digest('hex').slice(0, 12)}`;

/** Ordinal, like the Rust sort of the dashboard. */
export const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export const placeholders = (values: readonly unknown[]): string => values.map(() => '?').join(', ');

/** Counts the entries of one answer. Tells whether the next one still fits. */
export const answerBudget = () => {
  let bytes = 0;
  const budget = {
    truncated: false,
    fits: (entry: unknown): boolean => {
      // As sent: JSON in UTF-8, where one character takes up to six bytes.
      bytes += Buffer.byteLength(JSON.stringify(entry)) + 1;
      if (bytes <= MAX_ENTRY_BYTES) return true;
      budget.truncated = true;
      return false;
    },
  };
  return budget;
};

export const isProjectId = (value: string): boolean => /^(?:git:[0-9a-f]{7,64}|dir:[0-9a-f]{12})$/.test(value);
export const isRowId = (value: string): boolean => /^[1-9]\d{0,14}$/.test(value);

/** The stored `project_path` values of a table that name this project. `table` is never input. */
export const storedPaths = (database: DatabaseSync, table: string, identity: string): string[] =>
  database.prepare(`SELECT DISTINCT project_path FROM ${table}`).all()
    .map((row) => stringValue(row.project_path))
    .filter((stored): stored is string => stored !== null && identityOf(stored) === identity);

/** Workspaces exist from schema version 35. Versions from 10,000 on belong to a fork. */
export const workspacesReady = (database: DatabaseSync): boolean => {
  if (!hasColumns(tableColumns(database, 'schema_migrations'), 'version')
    || !hasColumns(tableColumns(database, 'workspaces'), 'id', 'name', 'created_at', 'updated_at', 'share_categories')
    || !hasColumns(tableColumns(database, 'workspace_members'), 'workspace_id', 'project_path', 'display_name', 'display_path', 'added_at')) return false;
  const row = database.prepare('SELECT MAX(version) AS version FROM schema_migrations WHERE version < 10000').get();
  return (finiteNumber(row?.version) ?? 0) >= 35;
};

export type ProjectIndex = {
  /** Projects that OpenCode knows, as the dashboard's project list names them. */
  projects: Map<string, { name: string; path: string }>;
  /** A directory for every identity that a session recorded. */
  directories: Map<string, string>;
};

export const readProjectIndex = (magicContext: DatabaseSync, openCode: DatabaseSync,
  sessions: SessionRow[] | null = readSessions(magicContext, openCode)): ProjectIndex | null => {
  if (!sessions) return null;
  const identityByDirectory = new Map<string, string>();
  const found = new Map<string, Set<string>>();
  for (const session of [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)) {
    if (!session.identity || !session.directory) continue;
    if (!identityByDirectory.has(session.directory)) identityByDirectory.set(session.directory, session.identity);
    found.set(session.identity, (found.get(session.identity) ?? new Set()).add(session.directory));
  }
  const named = new Map<string, { name: string; path: string }>();
  if (hasColumns(tableColumns(openCode, 'project'), 'id', 'name', 'worktree')) {
    for (const row of openCode.prepare('SELECT name, worktree FROM project ORDER BY id').all()) {
      const worktree = stringValue(row.worktree) ?? '';
      const identity = identityByDirectory.get(worktree);
      if (identity) named.set(identity, { name: stringValue(row.name) || named.get(identity)?.name || '', path: worktree });
    }
  }
  for (const project of named.values()) project.name ||= path.basename(project.path) || project.path;
  return { projects: named, directories: new Map([...found].map(([identity, directories]) => [identity, representative(directories)])) };
};

export const shortIdentity = (identity: string): string => identity.replace(/^(git|dir):(.{0,10}).*/, '$1:$2…');

// ── List and counts ─────────────────────────────────────────

export type MemoryScope = { project?: string; workspace?: number };
export type MemoryQuery = MemoryScope & { status?: string; category?: string; search?: string; offset?: number };

/** `live` is the dashboard's default, "Not archived". `any` is "All status". */
const statusCondition = (status = 'live'): { sql: string; values: string[] } | null => {
  if (status === 'any') return null;
  return status === 'live' ? { sql: "status != 'archived'", values: [] } : { sql: 'status = ?', values: [status] };
};

/** `12` or `#12` is a memory ID: the dashboard puts that memory first. */
const exactSearchId = (search: string): number | null => {
  const digits = /^#?(\d{1,15})$/.exec(search)?.[1];
  return digits === undefined ? null : Number(digits);
};

/** A page of 200. The dashboard asks for each category on its own and pages it. */
const pageOf = <T>(rows: T[], offset: number): { rows: T[]; hasMore: boolean } =>
  ({ rows: rows.slice(offset, offset + PAGE_SIZE), hasMore: rows.length > offset + PAGE_SIZE });

type Condition = { clauses: string[]; values: SQLInputValue[] };

const where = ({ clauses }: Condition): string => clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

/** Null: a workspace was asked for and this database has none. A filter without rows matches nothing. */
const scopeCondition = (database: DatabaseSync, { project, workspace }: MemoryScope): Condition | null => {
  let paths: string[] | null = null;
  if (workspace !== undefined) {
    if (!workspacesReady(database)) return null;
    paths = database.prepare('SELECT project_path FROM workspace_members WHERE workspace_id = ?').all(workspace)
      .flatMap((row) => storedPaths(database, 'memories', identityOf(stringValue(row.project_path) ?? '')));
  } else if (project !== undefined) {
    paths = storedPaths(database, 'memories', project);
  }
  if (paths === null) return { clauses: [], values: [] };
  return paths.length ? { clauses: [`project_path IN (${placeholders(paths)})`], values: paths } : { clauses: ['0 = 1'], values: [] };
};

/** The scope with the status filter. */
const filtered = (database: DatabaseSync, scope: MemoryScope, status: string | undefined): Condition | null => {
  const condition = scopeCondition(database, scope);
  const wanted = statusCondition(status);
  if (condition && wanted) {
    condition.clauses.push(wanted.sql);
    condition.values.push(...wanted.values);
  }
  return condition;
};

const REQUIRED = ['id', 'project_path', 'category', 'content', 'status', 'updated_at'];
const OPTIONAL = ['source_type', 'seen_count', 'retrieval_count', 'first_seen_at', 'created_at', 'last_seen_at',
  'merged_from', 'importance', 'scope', 'shareable'];

const asciiLower = (text: string): string => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

type SearchText = { id: number; content: string; category: string };

/** Memories that a search handles between two turns of the event loop. */
const SEARCH_BATCH = 50;

/** Every memory with its credentials hidden. A search sees only this, so it cannot be used to find one. */
const searchTexts = async (database: DatabaseSync): Promise<SearchText[]> => {
  const rows = database.prepare('SELECT id, content, category FROM memories').all();
  const texts: SearchText[] = [];
  for (const [index, row] of rows.entries()) {
    if (index % SEARCH_BATCH === 0) await eventLoopTurn();
    texts.push({ id: finiteNumber(row.id) ?? 0, content: safeText(row.content) ?? '', category: safeText(row.category) ?? '' });
  }
  return texts;
};

/**
 * IDs of all memories that match the words, best first, from a temporary index over the redacted text.
 * The stored index covers hidden credentials, so a search on it would tell whether a guess is right.
 * Empty when the index cannot be used.
 */
const rankedIds = async (database: DatabaseSync, texts: SearchText[], search: string): Promise<number[]> => {
  const sqlite = await loadSqlite();
  if (!sqlite) return [];
  const sql = stringValue(database.prepare("SELECT sql FROM sqlite_master WHERE name = 'memories_fts'").get()?.sql);
  if (!sql) return [];
  const tokenizer = /tokenize\s*=\s*'([A-Za-z0-9_ ]+)'/.exec(sql)?.[1] ?? 'unicode61';
  const index = new sqlite.DatabaseSync(':memory:');
  try {
    index.exec(`CREATE VIRTUAL TABLE search USING fts5(content, category, tokenize='${tokenizer}')`);
    const insert = index.prepare('INSERT INTO search (rowid, content, category) VALUES (?, ?, ?)');
    index.exec('BEGIN');
    for (const [position, text] of texts.entries()) {
      if (position % SEARCH_BATCH === 0) await eventLoopTurn();
      insert.run(text.id, text.content, text.category);
    }
    index.exec('COMMIT');
    await eventLoopTurn();
    const words = search.split(/\s+/).filter(Boolean).map((word) => `"${word.replaceAll('"', '""')}"`).join(' ');
    return index.prepare('SELECT rowid AS id FROM search WHERE search MATCH ? ORDER BY rank').all(words).map((row) => finiteNumber(row.id) ?? 0);
  } catch {
    return [];
  } finally {
    index.close();
  }
};

/** The order of v0.21.7. It names no second column, so that SQLite keeps equal times in the order of
    the index that it walks, as it does for the dashboard. Do not add one. */
const LIST_ORDER = 'ORDER BY updated_at DESC';

/** The IDs that match the text, in the order of the list. */
const textIds = async (database: DatabaseSync, condition: Condition, search: string): Promise<number[]> => {
  const ordered = database.prepare(`SELECT id FROM memories ${where(condition)} ${LIST_ORDER}`)
    .all(...condition.values).map((row) => finiteNumber(row.id) ?? 0);
  const texts = await searchTexts(database);
  // As in the dashboard, very short searches and searches without a word match look for a substring.
  if (Buffer.byteLength(search) >= 3) {
    const allowed = new Set(ordered);
    const ranked = (await rankedIds(database, texts, search)).filter((id) => allowed.has(id));
    if (ranked.length) return ranked;
  }
  const needle = asciiLower(search);
  const matching = new Set(texts.filter((text) => [text.content, text.category].some((field) => asciiLower(field).includes(needle)))
    .map((text) => text.id));
  return ordered.filter((id) => matching.has(id));
};

/** The matching IDs of a search. A memory named by its ID comes first, if the filters allow it. */
const searchIds = async (database: DatabaseSync, condition: Condition, search: string): Promise<number[]> => {
  const matched = await textIds(database, condition, search);
  const exact = exactSearchId(search);
  if (exact === null) return matched;
  const allowed = database.prepare(`SELECT 1 FROM memories ${where({ ...condition, clauses: [...condition.clauses, 'id = ?'] })}`)
    .get(...condition.values, exact);
  return allowed ? [exact, ...matched.filter((id) => id !== exact)] : matched;
};

const idList = (value: unknown): number[] => {
  if (typeof value !== 'string') return [];
  try {
    const decoded: unknown = JSON.parse(value);
    return Array.isArray(decoded) ? decoded.filter((id): id is number => Number.isSafeInteger(id)).slice(0, 100) : [];
  } catch {
    return [];
  }
};

type MemoryPage = { memories: MemoryRecord[]; hasMore: boolean; truncated: boolean; complete: boolean };

const memoryPage = async (database: DatabaseSync, query: MemoryQuery): Promise<MemoryPage | null> => {
  const columns = tableColumns(database, 'memories');
  if (!hasColumns(columns, ...REQUIRED)) return null;
  const condition = filtered(database, query, query.status);
  if (!condition) return null;
  if (query.category) {
    condition.clauses.push('category = ?');
    condition.values.push(query.category);
  }
  const embeddings = hasColumns(tableColumns(database, 'memory_embeddings'), 'memory_id');
  // `expires_at` is not shown, but a write changes it, so the version covers it.
  const fields = [...REQUIRED, ...[...OPTIONAL, 'expires_at', 'superseded_by_memory_id'].map((column) => columns.has(column) ? column : `NULL AS ${column}`),
    `${embeddings ? 'EXISTS (SELECT 1 FROM memory_embeddings e WHERE e.memory_id = memories.id)' : 'NULL'} AS has_embedding`].join(', ');
  const offset = query.offset ?? 0;
  const search = query.search?.trim() ?? '';

  let rows: Record<string, SQLOutputValue>[];
  let hasMore: boolean;
  if (search) {
    const page = pageOf(await searchIds(database, condition, search), offset);
    hasMore = page.hasMore;
    const byId = new Map(page.rows.length
      ? database.prepare(`SELECT ${fields} FROM memories WHERE id IN (${placeholders(page.rows)})`).all(...page.rows)
        .map((row) => [finiteNumber(row.id) ?? 0, row])
      : []);
    rows = page.rows.map((id) => byId.get(id)).filter((row) => row !== undefined);
  } else {
    const found = database.prepare(`SELECT ${fields} FROM memories ${where(condition)} ${LIST_ORDER} LIMIT ? OFFSET ?`)
      .all(...condition.values, PAGE_SIZE + 1, offset);
    hasMore = found.length > PAGE_SIZE;
    rows = found.slice(0, PAGE_SIZE);
  }

  const members = query.workspace === undefined ? new Map<string, string>() : new Map(database
    .prepare('SELECT project_path, display_name FROM workspace_members WHERE workspace_id = ?').all(query.workspace)
    .map((row) => [identityOf(stringValue(row.project_path) ?? ''), safeText(row.display_name) ?? '']));
  const budget = answerBudget();
  const memories = rows.map((row): MemoryRecord => {
    const project = identityOf(stringValue(row.project_path) ?? '');
    const shareable = finiteNumber(row.shareable);
    const embedded = finiteNumber(row.has_embedding);
    return {
      id: finiteNumber(row.id) ?? 0,
      project: redactSecretText(project),
      category: safeText(row.category) ?? '',
      content: safeText(row.content) ?? '',
      status: safeText(row.status) ?? '',
      sourceType: safeText(row.source_type),
      seenCount: finiteNumber(row.seen_count),
      retrievalCount: finiteNumber(row.retrieval_count),
      firstSeenAt: timestamp(row.first_seen_at),
      createdAt: timestamp(row.created_at),
      updatedAt: timestamp(row.updated_at),
      lastSeenAt: timestamp(row.last_seen_at),
      mergedFrom: idList(row.merged_from),
      importance: finiteNumber(row.importance),
      scope: safeText(row.scope),
      shareable: shareable === null ? null : shareable !== 0,
      hasEmbedding: embedded === null ? null : embedded !== 0,
      sourceName: members.get(project) ?? null,
      version: memoryVersion.of(row),
      textVersion: memoryTextVersion.of(row),
      supersededBy: finiteNumber(row.superseded_by_memory_id),
      textHidden: redactSecretText(stringValue(row.content) ?? '') !== (stringValue(row.content) ?? ''),
    };
  }).filter(budget.fits);
  return { memories, hasMore, truncated: budget.truncated, complete: embeddings && OPTIONAL.every((column) => columns.has(column)) };
};

/** `readFrom` takes a plain function. A search loads SQLite first, so this opens the file itself. */
const readAsync = async <T>(databasePath: string, read: (database: DatabaseSync) => Promise<T | null>): Promise<{ state: ReadState; value: T | null }> => {
  const opened = await openReadOnly(databasePath);
  if (opened.state !== 'ready') return { state: opened.state, value: null };
  try {
    const value = await read(opened.database);
    return { state: value === null ? 'unsupported' : 'ready', value };
  } catch {
    return { state: 'error', value: null };
  } finally {
    opened.database.close();
  }
};

const envelope = (state: ReadState, now: () => Date) => ({ schemaVersion: 1 as const, observedAt: now().toISOString(), state });

export const readMemories = async (databasePath: string, query: MemoryQuery = {}, now = () => new Date()): Promise<Memories> => {
  const { state, value } = await readAsync(databasePath, (database) => memoryPage(database, query));
  return {
    ...envelope(value && !value.complete ? 'partial' : state, now),
    memories: value?.memories ?? null,
    offset: query.offset ?? 0,
    hasMore: value?.hasMore ?? false,
    truncated: value?.truncated ?? false,
  };
};

export type MemoryStatsScope = MemoryScope & { status?: string; search?: string };

/** Categories of the memories that the list can show, so that its headers count what it holds. */
const categoryCounts = async (database: DatabaseSync, scope: MemoryStatsScope): Promise<{ category: string; count: number }[]> => {
  const condition = filtered(database, scope, scope.status)!;
  const search = scope.search?.trim() ?? '';
  const matched = search ? await searchIds(database, condition, search) : null;
  const rows = matched === null
    ? database.prepare(`SELECT category, COUNT(*) AS count FROM memories ${where(condition)} GROUP BY category`).all(...condition.values)
    : matched.length
      ? database.prepare(`SELECT category, COUNT(*) AS count FROM memories WHERE id IN (${placeholders(matched)}) GROUP BY category`).all(...matched)
      : [];
  return rows.map((row) => ({ category: safeText(row.category) ?? '', count: finiteNumber(row.count) ?? 0 }))
    .sort((a, b) => b.count - a.count || compareText(a.category, b.category));
};

export const readMemoryStats = async (databasePath: string, scope: MemoryStatsScope = {}, now = () => new Date()): Promise<MemoryStats> => {
  const { state, value } = await readAsync(databasePath, async (database) => {
    if (!hasColumns(tableColumns(database, 'memories'), 'id', 'project_path', 'category', 'content', 'status', 'updated_at')) return null;
    // The four status counts follow the project or workspace alone.
    const condition = scopeCondition(database, scope);
    if (!condition) return null;
    const statuses = new Map(database.prepare(`SELECT status, COUNT(*) AS count FROM memories ${where(condition)} GROUP BY status`)
      .all(...condition.values).map((row) => [stringValue(row.status), finiteNumber(row.count) ?? 0]));
    const withEmbeddings = hasColumns(tableColumns(database, 'memory_embeddings'), 'memory_id')
      ? finiteNumber(database.prepare(`SELECT COUNT(DISTINCT memory_id) AS count FROM memory_embeddings
          ${condition.clauses.length ? `WHERE memory_id IN (SELECT id FROM memories ${where(condition)})` : ''}`).get(...condition.values)?.count)
      : null;
    return {
      total: [...statuses.values()].reduce((sum, count) => sum + count, 0),
      active: statuses.get('active') ?? 0,
      permanent: statuses.get('permanent') ?? 0,
      archived: statuses.get('archived') ?? 0,
      withEmbeddings,
      categories: await categoryCounts(database, scope),
    };
  });
  return { ...envelope(value && value.withEmbeddings === null ? 'partial' : state, now), stats: value };
};

// ── Project picker ──────────────────────────────────────────

/** Projects with active memories or a workspace membership, named as the dashboard's picker names them. */
export const readMemoryProjects = async (
  paths: { magicContextDatabase: string; openCodeDatabase: string },
  now = () => new Date(),
): Promise<MemoryProjects> => {
  const { state, value } = await readBoth(paths, (magicContext, openCode) => {
    if (!hasColumns(tableColumns(magicContext, 'memories'), 'project_path', 'status')) return null;
    const index = readProjectIndex(magicContext, openCode);
    if (!index) return null;
    const picker = new Set(magicContext.prepare("SELECT DISTINCT project_path FROM memories WHERE status = 'active'").all()
      .map((row) => identityOf(stringValue(row.project_path) ?? '')));
    const members = workspacesReady(magicContext)
      ? magicContext.prepare('SELECT project_path, display_name, display_path FROM workspace_members').all()
      : [];
    const projects = new Map([...index.projects].map(([identity, project]) => [identity, { identity, ...project }]));
    for (const row of members) {
      const identity = stringValue(row.project_path) ?? '';
      picker.add(identity);
      const directory = stringValue(row.display_path) ?? '';
      if (!projects.has(identity)) projects.set(identity, { identity, name: stringValue(row.display_name) || path.basename(directory) || directory, path: directory });
    }
    const listed = [...picker]
      .map((identity) => projects.get(identity) ?? { identity, name: shortIdentity(identity), path: '' })
      .sort((a, b) => compareText(a.name, b.name) || compareText(a.identity, b.identity))
      .map((project) => ({ identity: redactSecretText(project.identity), name: redactSecretText(project.name), path: redactSecretText(project.path) }));
    const budget = answerBudget();
    const shown = listed.slice(0, MAX_PROJECTS).filter(budget.fits);
    return { projects: shown, truncated: budget.truncated || listed.length > MAX_PROJECTS };
  });
  return { ...envelope(state, now), projects: value?.projects ?? null, truncated: value?.truncated ?? false };
};

// ── Mural ───────────────────────────────────────────────────

type MuralData = NonNullable<Mural['mural']>;

/**
 * Why an image is not sent. A picture of memory text cannot be redacted. It draws the short cue that
 * each memory had at rendering time, so it is sent only when every cue can be read, belongs to the
 * current content, is not newer than the picture, and holds nothing that would be hidden as text.
 */
const withheld = (database: DatabaseSync, image: Uint8Array, memoryIds: unknown, renderedAt: number | null): MuralData['withheld'] => {
  if (!PNG_SIGNATURE.equals(image.subarray(0, PNG_SIGNATURE.length))) return 'not_png';
  let ids: unknown;
  try {
    ids = JSON.parse(String(memoryIds));
  } catch {
    return 'unchecked';
  }
  if (!Array.isArray(ids) || !ids.length || !ids.every((id) => Number.isSafeInteger(id))) return 'unchecked';
  if (renderedAt === null || !hasColumns(tableColumns(database, 'memories'), 'id', 'content', 'mural_cue', 'mural_cue_hash', 'mural_cue_at')) return 'unchecked';
  const read = database.prepare('SELECT content, mural_cue, mural_cue_hash, mural_cue_at FROM memories WHERE id = ?');
  for (const id of new Set(ids as number[])) {
    const row = read.get(id);
    const content = stringValue(row?.content);
    const cue = stringValue(row?.mural_cue);
    if (content === null) return 'unchecked';
    if (redactSecretText(content) !== content || (cue !== null && redactSecretText(cue) !== cue)) return 'hidden_secret';
    // Magic Context marks a cue with the SHA-256 of the content that it was made from.
    const cuedAt = finiteNumber(row?.mural_cue_at);
    if (!cue || cuedAt === null || cuedAt > renderedAt
      || stringValue(row?.mural_cue_hash) !== createHash('sha256').update(content).digest('hex')) return 'unchecked';
  }
  return null;
};

export const readMural = async (databasePath: string, project: string, now = () => new Date()): Promise<Mural> => {
  const { state, value } = await readFrom(databasePath, (database) => {
    const columns = tableColumns(database, 'mural_manifest');
    if (!hasColumns(columns, 'project_path', 'image', 'rendered_at', 'width', 'height')) return null;
    const optional = (name: string) => columns.has(name) ? name : `NULL AS ${name}`;
    const row = database.prepare(`SELECT rendered_at, width, height, ${optional('token_estimate')}, ${optional('memory_ids_json')},
        typeof(image) AS kind, length(image) AS bytes FROM mural_manifest WHERE project_path = ?`).get(project);
    if (!row) return { mural: null };
    const byteLength = finiteNumber(row.bytes) ?? 0;
    let reason: MuralData['withheld'] = stringValue(row.kind) !== 'blob' ? 'not_png' : byteLength > MAX_MURAL_BYTES ? 'too_large' : null;
    let png: string | null = null;
    if (!reason) {
      const image = database.prepare('SELECT image FROM mural_manifest WHERE project_path = ?').get(project)?.image as Uint8Array;
      reason = withheld(database, image, row.memory_ids_json, finiteNumber(row.rendered_at));
      if (!reason) png = Buffer.from(image).toString('base64');
    }
    return {
      mural: {
        renderedAt: timestamp(row.rendered_at),
        // The mural has a fixed size. 1,521 is the dashboard's estimate when none is stored.
        tokenEstimate: finiteNumber(row.token_estimate) ?? 1521,
        width: finiteNumber(row.width),
        height: finiteNumber(row.height),
        byteLength,
        png,
        withheld: reason,
      },
    };
  });
  return { ...envelope(state, now), mural: value?.mural ?? null };
};

// ── Routes ──────────────────────────────────────────────────

const scopeParams = { project: isProjectId, workspace: isRowId };
const listParams = {
  status: (value: string) => ['live', 'any', 'active', 'permanent', 'archived'].includes(value),
  search: (value: string) => value.length <= 200,
};
const scopeOf = (query: Record<string, string>): MemoryScope => ({
  project: query.project,
  workspace: query.workspace === undefined ? undefined : Number(query.workspace),
});

/** Route entries in the shape of `dashboard-routes.ts`. */
export const memoryRoutes = {
  '/dashboard/memories': {
    params: {
      ...scopeParams,
      status: listParams.status,
      category: (value: string) => /^[A-Z][A-Z0-9_]{0,63}$/.test(value),
      search: listParams.search,
      offset: (value: string) => /^\d{1,7}$/.test(value),
    },
    read: (config: ServiceConfig, query: Record<string, string>) => readMemories(config.paths.magicContextDatabase, {
      ...scopeOf(query), status: query.status, category: query.category, search: query.search, offset: Number(query.offset ?? 0),
    }),
  },
  '/dashboard/memories/stats': {
    params: { ...scopeParams, ...listParams },
    read: (config: ServiceConfig, query: Record<string, string>) =>
      readMemoryStats(config.paths.magicContextDatabase, { ...scopeOf(query), status: query.status, search: query.search }),
  },
  '/dashboard/memories/projects': {
    params: {},
    read: (config: ServiceConfig) => readMemoryProjects(config.paths),
  },
  '/dashboard/memories/mural': {
    params: { project: isProjectId },
    required: ['project'],
    read: (config: ServiceConfig, query: Record<string, string>) => readMural(config.paths.magicContextDatabase, query.project!),
  },
};
