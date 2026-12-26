// The only code that writes a magic-context.jsonc file. It returns fixed codes, never text of a file.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { permittedKey, validValue } from './config-keys.js';
import { onlyChanged, patchConfig, type ConfigChange, type PatchRefusal } from './config-patch.js';
import { parseJsonc } from './dashboard-config.js';

export type { ConfigChange };

export type ConfigTarget =
  /** The user's `magic-context.jsonc` path, as in `DataPaths.magicContextUserConfig`. */
  | { scope: 'user'; path: string; home?: string }
  | { scope: 'project'; directory: string };

export type ConfigRefusal = PatchRefusal | 'invalid_request' | 'key_refused' | 'value_refused' | 'changed' | 'unreadable' | 'too_large'
  | 'unparsable' | 'link_refused' | 'legacy_config' | 'backup_failed' | 'write_failed';

export type WriteResult = { code: 'written' | 'unchanged' | ConfigRefusal };

export type TokenResult = { code: 'ok'; token: string } | { code: ConfigRefusal };

export type WriteRequest = {
  target: ConfigTarget; token: string; changes: ConfigChange[]; backupDir: string;
  /** Top-level objects of a project file that stay when a removal empties them. */
  keep?: readonly string[];
};

/** For tests: runs after the temporary file is written, before the last comparison. */
export type WriteHooks = { beforeRename?: () => Promise<void> };

const MAX_FILE_BYTES = 256 * 1024;
const MAX_CHANGES = 100;
const MAX_PATH_PARTS = 8;
const BACKUPS = 5;
// A write takes seconds, so a temporary file of this age is from a service that stopped in the middle.
const STALE_TEMPORARY_MS = 5 * 60_000;
// The end of a temporary file's name, after `.<config file name>.`. Another program does not use this end.
const TEMPORARY_END = /^[0-9a-f]{16}\.openchamber-tmp$/;
// A page must not get a plain hash of a file that can hold a key, so the token is keyed. OpenChamber
// gives the service a new token at each start, and both threads of the service see it: a token from a
// read thread is good on the thread that writes, and a restart makes old tokens invalid.
const serviceToken = process.env.OPENCHAMBER_SERVICE_TOKEN;
const TOKEN_KEY = serviceToken ? createHmac('sha256', serviceToken).update('magic-context-config').digest() : randomBytes(32);

class Refusal extends Error {
  constructor(readonly code: ConfigRefusal) { super(code); }
}

const errno = (error: unknown): string | undefined => (error as NodeJS.ErrnoException).code;

const entry = async (file: string) => {
  try {
    return await fs.lstat(file);
  } catch (error) {
    if (errno(error) === 'ENOENT' || errno(error) === 'ENOTDIR') return null;
    throw new Refusal('unreadable');
  }
};

type Located = { file: string; real: string; exists: boolean };

/** Where Magic Context would still read an old file, when neither of its own two files exists. */
const legacyFiles = (target: ConfigTarget): string[] => {
  const folders = target.scope === 'project'
    ? [target.directory, path.join(target.directory, '.opencode'), path.join(target.directory, '.pi')]
    : [path.join(path.dirname(path.dirname(target.path)), 'opencode'), path.join(target.home ?? os.homedir(), '.pi', 'agent')];
  return folders.flatMap((folder) => ['magic-context.jsonc', 'magic-context.json'].map((name) => path.join(folder, name)));
};

/** The file that Magic Context reads: `.jsonc`, else `.json`, else the `.jsonc` to create. */
const locate = async (target: ConfigTarget): Promise<Located> => {
  let jsonc: string;
  if (target.scope === 'project') {
    if (!path.isAbsolute(target.directory) || !await fs.stat(target.directory).then((info) => info.isDirectory(), () => false)) {
      throw new Refusal('invalid_request');
    }
    const folder = path.join(target.directory, '.cortexkit');
    const info = await entry(folder);
    if (info?.isSymbolicLink()) throw new Refusal('link_refused');
    if (info && !info.isDirectory()) throw new Refusal('unreadable');
    jsonc = path.join(folder, 'magic-context.jsonc');
  } else {
    if (!path.isAbsolute(target.path) || !target.path.endsWith('.jsonc')) throw new Refusal('invalid_request');
    jsonc = target.path;
  }
  for (const file of [jsonc, jsonc.slice(0, -1)]) {
    const info = await entry(file);
    if (!info) continue;
    // A repository must not be able to point the write at another file.
    if (target.scope === 'project' && info.isSymbolicLink()) throw new Refusal('link_refused');
    try {
      return { file, real: await fs.realpath(file), exists: true };
    } catch {
      throw new Refusal('link_refused');
    }
  }
  for (const file of legacyFiles(target)) {
    if (await fs.stat(file).then(() => true, () => false)) throw new Refusal('legacy_config');
  }
  return { file: jsonc, real: jsonc, exists: false };
};

type Source = Located & { bytes: Buffer | null; mode: number; token: string };

const load = async (target: ConfigTarget): Promise<Source> => {
  const located = await locate(target);
  let bytes: Buffer | null = null;
  let mode = 0o600;
  if (located.exists) {
    let handle: Awaited<ReturnType<typeof fs.open>> | null = null;
    try {
      // Non-blocking, so that a pipe in place of the file cannot hold the service.
      handle = await fs.open(located.real, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
      const info = await handle.stat();
      if (!info.isFile()) throw new Refusal('unreadable');
      const buffer = Buffer.alloc(MAX_FILE_BYTES + 1);
      let length = 0;
      while (length < buffer.length) {
        const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
        if (!bytesRead) break;
        length += bytesRead;
      }
      if (length > MAX_FILE_BYTES) throw new Refusal('too_large');
      bytes = buffer.subarray(0, length);
      mode = info.mode & 0o777;
    } catch (error) {
      throw error instanceof Refusal ? error : new Refusal('unreadable');
    } finally {
      await handle?.close().catch(() => undefined);
    }
  }
  const token = createHmac('sha256', TOKEN_KEY).update(JSON.stringify([located.file, located.real, bytes !== null]))
    .update(bytes ?? '').digest('base64url');
  return { ...located, bytes, mode, token };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const validForm = (change: unknown): change is ConfigChange => isRecord(change) && Array.isArray(change.path)
  && change.path.length > 0 && change.path.length <= MAX_PATH_PARTS && change.path.every((part) => typeof part === 'string')
  && (Object.hasOwn(change, 'value') ? !Object.hasOwn(change, 'remove') : change.remove === true);

/** The request has the right form, and each change names a permitted setting and a permitted value. */
const check = ({ target, token, changes, backupDir }: WriteRequest): void => {
  if (typeof token !== 'string' || typeof backupDir !== 'string' || !path.isAbsolute(backupDir)
    || !(target?.scope === 'user' ? typeof target.path === 'string' : target?.scope === 'project' && typeof target.directory === 'string')
    || !Array.isArray(changes) || !changes.length || changes.length > MAX_CHANGES || !changes.every(validForm)) {
    throw new Refusal('invalid_request');
  }
  // No setting twice, and none together with one inside it.
  const names = changes.map((change) => JSON.stringify(change.path).slice(0, -1));
  if (names.some((name, at) => names.some((other, index) => index !== at && (other === name || other.startsWith(`${name},`))))) {
    throw new Refusal('invalid_request');
  }
  const found = changes.map((change) => ({ change, permitted: permittedKey(target.scope, change.path) }));
  if (found.some(({ permitted }) => !permitted)) throw new Refusal('key_refused');
  // The old switch goes only with a change of the one that replaced it.
  const keys = found.map(({ permitted }) => permitted!.key.key);
  if (keys.includes('dreamer.enabled') && !keys.includes('dreamer.disable')) throw new Refusal('key_refused');
  for (const { change, permitted } of found) {
    if (!('remove' in change) && !validValue(permitted!.key, permitted!.model, change.value)) throw new Refusal('value_refused');
  }
};

const decode = (bytes: Buffer): string => {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Refusal('unparsable');
  }
};

/** The new text of the file, or null when it already says all of it. */
const patched = (source: Source, target: ConfigTarget, changes: ConfigChange[], keep: readonly string[]): string | null => {
  const original = source.bytes ? decode(source.bytes) : '{\n}\n';
  const mark = original.startsWith('\uFEFF') ? '\uFEFF' : '';
  const text = original.slice(mark.length);
  const before = parseJsonc(text);
  if (!before) throw new Refusal('unparsable');
  // Magic Context runs the Dreamer only when this block exists. A project's block can go when the user has one,
  // which only the caller knows.
  const result = patchConfig(text, parseJsonc, changes, target.scope === 'user' ? ['dreamer'] : keep);
  if ('code' in result) throw new Refusal(result.code);
  if (result.text === text) return null;
  const after = parseJsonc(result.text);
  if (!after || !onlyChanged(before, after, changes)) throw new Refusal('write_failed');
  // A map that needs a default must still have one.
  for (const change of changes) {
    const { key, model } = permittedKey(target.scope, change.path)!;
    if (key.map !== 'value_or_map_with_default') continue;
    const map = (model === null ? change.path : change.path.slice(0, -1))
      .reduce<unknown>((node, name) => isRecord(node) ? node[name] : undefined, after);
    if (isRecord(map) && !Object.hasOwn(map, 'default')) throw new Refusal('value_refused');
  }
  if (Buffer.byteLength(mark + result.text) > MAX_FILE_BYTES) throw new Refusal('too_large');
  return mark + result.text;
};

/** A new file that only this account can read, with its content on the disk. */
const create = async (file: string, content: Buffer | string, mode: number): Promise<void> => {
  const handle = await fs.open(file, 'wx', 0o600);
  try {
    await handle.writeFile(content);
    // The mode of `open` is cut by the umask.
    await handle.chmod(mode);
    await handle.sync();
  } catch (error) {
    await fs.rm(file, { force: true });
    throw error;
  } finally {
    await handle.close();
  }
};

let sequence = 0;
const backupPrefix = (file: string): string => `${createHash('sha256').update(file).digest('hex').slice(0, 16)}-`;

/** Whether a folder is the other one or inside it. Both are real paths. */
const within = (directory: string, folder: string): boolean => {
  const relative = path.relative(directory, folder);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

/** Copies the bytes as they were. Returns the path of the copy. */
const backUp = async (source: Source, target: ConfigTarget, folder: string): Promise<string> => {
  try {
    const made = await fs.mkdir(folder, { recursive: true, mode: 0o700 });
    if (!(await fs.lstat(folder)).isDirectory()) throw new Error('not a folder');
    // Never in the project: a repository could publish it. Real paths, because a link can lead there.
    if (target.scope === 'project' && within(await fs.realpath(target.directory), await fs.realpath(folder))) {
      // Take back the folders that were just made. `rmdir` removes empty ones only.
      for (let at = path.resolve(folder); made && at.length >= made.length; at = path.dirname(at)) await fs.rmdir(at);
      throw new Error('inside the project');
    }
    await fs.chmod(folder, 0o700);
    sequence += 1;
    const name = `${backupPrefix(source.file)}${String(Date.now()).padStart(15, '0')}-${String(sequence).padStart(9, '0')}-${randomBytes(4).toString('hex')}.bak`;
    await create(path.join(folder, name), source.bytes!, 0o600);
    return path.join(folder, name);
  } catch {
    throw new Refusal('backup_failed');
  }
};

/** Keeps the newest copies of one config file, the one just made among them. */
const prune = async (file: string, made: string): Promise<void> => {
  const folder = path.dirname(made);
  const others = (await fs.readdir(folder))
    .filter((name) => name.startsWith(backupPrefix(file)) && name !== path.basename(made)).sort();
  await Promise.all(others.slice(0, Math.max(0, others.length - (BACKUPS - 1))).map((name) => fs.rm(path.join(folder, name), { force: true })));
};

/** Deletes the temporary files of this module that a stopped service left beside a file. They can hold a key. */
const removeStale = async (file: string): Promise<void> => {
  const prefix = `.${path.basename(file)}.`;
  for (const name of await fs.readdir(path.dirname(file))) {
    if (!name.startsWith(prefix) || !TEMPORARY_END.test(name.slice(prefix.length))) continue;
    const found = path.join(path.dirname(file), name);
    // `lstat` does not follow a link, so only a file that is one itself is deleted.
    const info = await fs.lstat(found);
    if (info.isFile() && Date.now() - info.mtimeMs > STALE_TEMPORARY_MS) await fs.rm(found, { force: true });
  }
};

const replace = async (request: WriteRequest, hooks: WriteHooks): Promise<WriteResult['code']> => {
  const { target, token, changes, backupDir, keep = [] } = request;
  const source = await load(target);
  if (source.token !== token) return 'changed';
  // Nothing to remove from a file that does not exist.
  if (!source.exists && changes.every((change) => 'remove' in change)) return 'unchanged';
  const text = patched(source, target, changes, keep);
  if (text === null) return 'unchanged';
  const backup = source.exists ? await backUp(source, target, backupDir) : null;
  const folder = path.dirname(source.real);
  // Only tidying: a folder that does not exist yet, or a file that cannot be deleted, does not stop the write.
  await removeStale(source.real).catch(() => undefined);
  const temporary = path.join(folder, `.${path.basename(source.real)}.${randomBytes(8).toString('hex')}.openchamber-tmp`);
  let written = false;
  try {
    if (!source.exists) await fs.mkdir(folder, { recursive: true, ...target.scope === 'user' ? { mode: 0o700 } : {} });
    // The user file is private; a project file keeps the mode that it has.
    await create(temporary, text, target.scope === 'user' ? 0o600 : source.mode);
    await hooks.beforeRename?.();
    const now = await load(target).catch(() => null);
    if (now?.token !== token) return 'changed';
    if (source.exists) {
      await fs.rename(temporary, source.real);
    } else {
      // A link fails when a file is there by now, and a rename would replace it.
      try {
        await fs.link(temporary, source.real);
      } catch (error) {
        if (errno(error) === 'EEXIST') return 'changed';
        throw error;
      }
    }
    written = true;
  } finally {
    await fs.rm(temporary, { force: true }).catch(() => undefined);
    if (!written && backup) await fs.rm(backup, { force: true }).catch(() => undefined);
  }
  // The file is replaced: what fails from here does not undo it.
  if (backup) await prune(source.file, backup).catch(() => undefined);
  return 'written';
};

const refusal = (error: unknown, otherwise: ConfigRefusal): ConfigRefusal => error instanceof Refusal ? error.code : otherwise;

/** What the page read. A write is refused when the file is no longer this one with these bytes. */
export const configToken = async (target: ConfigTarget): Promise<TokenResult> => {
  try {
    return { code: 'ok', token: (await load(target)).token };
  } catch (error) {
    return { code: refusal(error, 'unreadable') };
  }
};

let queue: Promise<unknown> = Promise.resolve();

/** Changes the given settings in one file. One write runs at a time. */
export const writeConfig = async (request: WriteRequest, hooks: WriteHooks = {}): Promise<WriteResult> => {
  try {
    check(request);
  } catch (error) {
    return { code: refusal(error, 'invalid_request') };
  }
  const result = queue.then(() => replace(request, hooks))
    // A file too deeply nested to walk ends here too.
    .catch((error: unknown) => refusal(error, error instanceof RangeError ? 'unparsable' : 'write_failed'));
  queue = result;
  return { code: await result };
};
