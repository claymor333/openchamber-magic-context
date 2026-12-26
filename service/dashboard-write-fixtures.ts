// A synthetic store, sample writes, and a running service for the tests of the dashboard writes.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import * as z from 'zod/mini';
import { defaultDataPaths } from './config.js';
import { insert, temporaryRoot } from './dashboard-fixtures.js';
import type { DataWrite } from './dashboard-write.js';
import { createExtensionService } from './server.js';
import { entryVersion } from './write-version.js';

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, description TEXT, applied_at INTEGER);
  CREATE TABLE authority_managed (project_path TEXT PRIMARY KEY, context_store_uuid TEXT, marked_at INTEGER);
  CREATE TABLE authority_repair_pending (project_path TEXT PRIMARY KEY, started_at INTEGER);
  CREATE TABLE session_projects (session_id TEXT, harness TEXT, project_path TEXT);
  CREATE TABLE entries (id INTEGER PRIMARY KEY, project_path TEXT, session_id TEXT, content TEXT, status TEXT);
  CREATE TABLE links (entry_id INTEGER REFERENCES entries(id) DEFERRABLE INITIALLY DEFERRED);
`;

export type Entry = { id: number; project_path: string | null; session_id: string | null; content: string; status: string };

export const createWriteStore = async (schema = 95) => {
  const root = await temporaryRoot();
  const store = path.join(root, 'store');
  await fs.mkdir(store);
  const file = path.join(store, 'context.db');
  const data = path.join(root, 'data');
  await fs.mkdir(data, { mode: 0o700 });
  const change = (run: (database: DatabaseSync) => void): void => {
    const database = new DatabaseSync(file);
    try {
      run(database);
    } finally {
      database.close();
    }
  };
  change((database) => {
    database.exec(SCHEMA);
    insert(database, 'schema_migrations', { version: schema, description: 'synthetic', applied_at: 1 });
    // Rows of a fork are above this floor and do not count for the schema version.
    insert(database, 'schema_migrations', { version: 10_001, description: 'synthetic fork', applied_at: 1 });
    insert(database, 'entries', { id: 1, project_path: 'git:aaaa', session_id: null, content: 'first', status: 'active' });
    insert(database, 'entries', { id: 2, project_path: null, session_id: 'ses_two', content: 'second', status: 'active' });
    insert(database, 'session_projects', { session_id: 'ses_two', harness: 'opencode2', project_path: 'git:bbbb' });
  });
  const entry = (id: number): Entry | undefined => {
    let found: Entry | undefined;
    change((database) => { found = database.prepare('SELECT * FROM entries WHERE id = ?').get(id) as Entry | undefined; });
    return found && { ...found };
  };
  return { root, store, file, data, change, entry };
};

/** The hash of every file of a folder. The shared-memory index of SQLite changes with each read and does not count. */
export const snapshot = async (folder: string): Promise<Record<string, string>> => {
  const found: Record<string, string> = {};
  for (const name of (await fs.readdir(folder, { recursive: true })).sort()) {
    const file = path.join(folder, name);
    if (name.endsWith('-shm') || !(await fs.stat(file)).isFile()) continue;
    found[name] = createHash('sha256').update(await fs.readFile(file)).digest('hex');
  }
  return found;
};

export const entryToken = entryVersion('entry', ['id', 'content', 'status', 'project_path']);

const editBody = z.strictObject({ id: z.int(), version: z.string(), content: z.string() });
type Edit = z.infer<typeof editBody>;

const columns = { entries: ['id', 'project_path', 'session_id', 'content', 'status'] };
const current: DataWrite<{ id: number; version: string }>['entries'] = (database, input) =>
  [{ row: database.get('SELECT * FROM entries WHERE id = ?', input.id), version: entryToken, sent: input.version }];
const touched: DataWrite<{ id: number }>['touches'] = (database, input) => {
  const row = database.get('SELECT project_path, session_id FROM entries WHERE id = ?', input.id);
  return {
    projects: typeof row?.project_path === 'string' ? [row.project_path] : [],
    sessions: typeof row?.session_id === 'string' ? [row.session_id] : [],
  };
};

/** The longest text that the reader of this store would send whole. */
export const TEXT_LIMIT = 100;

/** A change of text that keeps the old row, as a real edit does. */
export const editWrite: DataWrite<Edit> = {
  body: editBody,
  tables: columns,
  entries: current,
  touches: touched,
  text: (database, input) => [{ stored: String(database.get('SELECT content FROM entries WHERE id = ?', input.id)?.content), next: input.content, limit: TEXT_LIMIT }],
  recovery: (database, input) => [{ table: 'entries', rows: database.all('SELECT * FROM entries WHERE id = ?', input.id) }],
  apply: (database, input) => { database.run('UPDATE entries SET content = ? WHERE id = ?', input.content, input.id); },
};

/** A change that stores no old values. */
export const markWrite: DataWrite<{ id: number; version: string }> = {
  body: z.strictObject({ id: z.int(), version: z.string() }),
  tables: columns,
  entries: current,
  touches: touched,
  text: () => [],
  recovery: () => [],
  apply: (database, input) => { database.run("UPDATE entries SET status = 'dismissed' WHERE id = ?", input.id); },
};

export type Editing = NonNullable<Parameters<typeof createExtensionService>[0]['editing']>;

const servers: http.Server[] = [];
export const closeServices = () => Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));

const freePort = async (): Promise<number> => {
  const probe = http.createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', () => resolve()));
  const { port } = probe.address() as { port: number };
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
};

export const TOKEN = 'synthetic-service-token';

/** The user's config file of a store. The default would follow XDG_CONFIG_HOME to the real one. */
export const userConfigOf = (store: { root: string }): string => path.join(store.root, 'user-config', 'cortexkit', 'magic-context.jsonc');

/** The service with the given writes. Editing is on unless the test says otherwise. */
export const startService = async (store: { file: string; data: string; root: string }, editing: Editing = {}) => {
  const port = await freePort();
  const server = createExtensionService({
    port,
    token: TOKEN,
    config: { state: 'configured', paths: { ...defaultDataPaths(store.root, store.root), magicContextDatabase: store.file, magicContextUserConfig: userConfigOf(store) } },
    logProvider: null,
    editing: { readSettings: async () => ({ 'allow-editing': 'true' }), dataDirectory: store.data, ...editing },
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', () => resolve()));

  const send = (method: string, route: string, body?: string | Buffer, headers: Record<string, string> = {}): Promise<{ status: number; body: Record<string, unknown> }> =>
    new Promise((resolve, reject) => {
      const request = http.request({ host: '127.0.0.1', port, method, path: route, headers: { authorization: `Bearer ${TOKEN}`, ...headers } }, (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => resolve({ status: response.statusCode!, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
      });
      request.on('error', reject);
      request.end(body);
    });
  return {
    send,
    write: (name: string, body: unknown, headers: Record<string, string> = {}) =>
      send('POST', `/dashboard/write/${name}`, JSON.stringify(body), { 'content-type': 'application/json', ...headers }),
  };
};
