// The routes of editing: whether it is allowed, and the fixed write routes. A write runs only while
// the Allow editing setting is on, which the service reads again for each write.
import type { IncomingMessage } from 'node:http';
import * as z from 'zod/mini';
import type { EditingDto, WriteCode } from '../dashboard-editing-shared.js';
import type { ServiceConfig } from './config.js';
import { runDataWrite, sqliteSupported, WriteRefused, type DataWrite } from './dashboard-write.js';
import { dashboardWrites } from './dashboard-writes.js';
import { loadSqlite } from './diagnostics.js';
import { clearCopies, countCopies, createRecoveryStore } from './recovery.js';

const SETTING = 'allow-editing';
/** Removes the kept copies. It changes no data, so it also works while editing is off. */
const CLEAR = 'recovery-clear';
const MAX_BODY_BYTES = 64 * 1024;
const SETTING_TIMEOUT_MS = 5_000;

export type EditingOptions = {
  /** What OpenChamber keeps of the extension's settings. Without it, editing is off. */
  readSettings?: (() => Promise<Record<string, string>>) | undefined;
  /** The extension's own folder. Without it, a write that must keep old values is refused. */
  dataDirectory?: string | undefined;
  writes?: Record<string, DataWrite>;
  /** For tests. */
  sqliteVersion?: string;
  settingTimeoutMs?: number;
};

export type WriteReply = { status: number; body: { done: true } | { error: WriteCode | 'not-found' } };

const STATUS: Record<WriteCode, number> = {
  'editing-off': 403, 'setting-unreadable': 503, 'invalid-request': 400, 'too-large': 413, 'unavailable': 409,
  'sqlite-unsupported': 409, 'database-missing': 409, 'schema-unsupported': 409, 'managed-project': 409,
  'changed': 409, 'text-not-editable': 409, 'name-taken': 409, 'not-allowed': 409, 'busy': 503,
  'copy-failed': 500, 'write-failed': 500, 'service-busy': 429, 'clear-failed': 500,
};

const refused = (code: WriteCode, status = STATUS[code]): WriteReply => ({ status, body: { error: code } });
const notFound: WriteReply = { status: 404, body: { error: 'not-found' } };

/** The body, or null when it is longer than allowed. The rest of a long one is read and dropped. */
const readBody = (request: IncomingMessage): Promise<Buffer | null> => new Promise((resolve, reject) => {
  const chunks: Buffer[] = [];
  let bytes = 0;
  if (Number(request.headers['content-length']) > MAX_BODY_BYTES) {
    request.resume();
    resolve(null);
    return;
  }
  request.on('data', (chunk: Buffer) => {
    bytes += chunk.length;
    if (bytes <= MAX_BODY_BYTES) chunks.push(chunk);
    else {
      chunks.length = 0;
      resolve(null);
    }
  });
  request.on('end', () => resolve(Buffer.concat(chunks)));
  request.on('error', reject);
});

const parseJson = (bytes: Buffer): unknown => {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return undefined;
  }
};

const sqliteVersionHere = async (): Promise<string> => {
  const sqlite = await loadSqlite();
  if (!sqlite) return '0';
  const database = new sqlite.DatabaseSync(':memory:');
  try {
    return String(database.prepare('SELECT sqlite_version() AS version').get()!.version);
  } finally {
    database.close();
  }
};

export const createEditing = (config: ServiceConfig, options: EditingOptions = {}) => {
  const writes = options.writes ?? dashboardWrites;
  const recovery = options.dataDirectory ? createRecoveryStore(options.dataDirectory) : null;
  const known = (name: string): boolean => name === CLEAR || Object.hasOwn(writes, name);

  /** Throws when the setting cannot be read, so that a write can say which of the two it is. */
  const allowed = async (): Promise<boolean> => {
    if (!options.readSettings) throw new Error('no host');
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), options.settingTimeoutMs ?? SETTING_TIMEOUT_MS); });
    try {
      return (await Promise.race([options.readSettings(), late]))[SETTING] === 'true';
    } finally {
      clearTimeout(timer);
    }
  };

  const clear = async (bytes: Buffer): Promise<WriteReply> => {
    if (!z.strictObject({}).safeParse(parseJson(bytes)).success) return refused('invalid-request');
    if (!options.dataDirectory) return refused('unavailable');
    try {
      await clearCopies(options.dataDirectory);
    } catch {
      return refused('clear-failed');
    }
    return { status: 200, body: { done: true } };
  };

  const run = async (name: string, request: IncomingMessage): Promise<WriteReply> => {
    if (!known(name)) return notFound;
    if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers['content-type'] ?? '')) return refused('invalid-request', 415);
    const bytes = await readBody(request);
    if (!bytes) return refused('too-large');
    if (name === CLEAR) return clear(bytes);
    const write = writes[name]!;
    let on: boolean;
    try {
      on = await allowed();
    } catch {
      return refused('setting-unreadable');
    }
    if (!on) return refused('editing-off');
    if (!sqliteSupported(options.sqliteVersion ?? await sqliteVersionHere())) return refused('sqlite-unsupported');
    const input = write.body.safeParse(parseJson(bytes));
    if (!input.success) return refused('invalid-request');
    // A broken configuration must not make the service write to the default files instead.
    if (config.state === 'invalid') return refused('unavailable');
    try {
      await runDataWrite({ name, write, input: input.data, filePath: config.paths.magicContextDatabase, recovery });
    } catch (error) {
      return refused(error instanceof WriteRefused ? error.code : 'write-failed');
    }
    return { status: 200, body: { done: true } };
  };

  return {
    state: async (): Promise<EditingDto> => ({
      schemaVersion: 1,
      observedAt: new Date().toISOString(),
      state: 'ready',
      editing: await allowed().catch(() => false),
      copies: options.dataDirectory ? await countCopies(options.dataDirectory) : 0,
    }),
    /** `url` is a POST below /dashboard/write/. */
    write: async (url: URL, request: IncomingMessage): Promise<WriteReply> => {
      const name = url.pathname.slice('/dashboard/write/'.length);
      const reply = await (url.search ? Promise.resolve(known(name) ? refused('invalid-request') : notFound) : run(name, request));
      // Whatever was not read of the body is dropped.
      request.resume();
      return reply;
    },
  };
};
