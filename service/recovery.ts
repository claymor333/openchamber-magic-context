// The private copies in the extension's data folder: the old rows that a write is about to lose, and
// the backups of config files. They hold stored text as it is, so only the user can read them.
import { randomBytes } from 'node:crypto';
import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, unlinkSync, writeFileSync, chmodSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { RecoveryStore } from './dashboard-write.js';

const ROWS = 'recovery';
/** The config writer puts its backups here. */
export const CONFIG_BACKUPS = 'config-backups';
const KEPT_ACTIONS = 100;
const COPY_NAME = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z-\d{8}-[0-9a-f]{8}\.json$/;

let saved = 0;

const rowFolder = (dataDirectory: string): string => {
  const folder = path.join(dataDirectory, ROWS);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  // A link would put the copies somewhere else.
  if (!lstatSync(folder).isDirectory()) throw new Error('Not a folder');
  chmodSync(folder, 0o700);
  return folder;
};

const sync = (file: string): void => {
  const handle = openSync(file, 'r');
  try {
    fsyncSync(handle);
  } finally {
    closeSync(handle);
  }
};

const remove = (file: string): void => {
  try {
    unlinkSync(file);
  } catch {
    // It stays until the next prune or clear.
  }
};

const json = (value: unknown): string => JSON.stringify(value, (_key, part) => typeof part === 'bigint' ? String(part)
  : part instanceof Uint8Array ? { base64: Buffer.from(part).toString('base64') } : part);

/** Every part of `save` is synchronous, because it runs inside the transaction of a write. */
export const createRecoveryStore = (dataDirectory: string): RecoveryStore => ({
  save: (action, kept) => {
    const folder = rowFolder(dataDirectory);
    const time = new Date().toISOString();
    saved += 1;
    // The names sort by age.
    const file = path.join(folder, `${time.replaceAll(':', '-')}-${String(saved).padStart(8, '0')}-${randomBytes(4).toString('hex')}.json`);
    const handle = openSync(file, 'wx', 0o600);
    try {
      writeFileSync(handle, json({ action, time, kept }));
      fsyncSync(handle);
      sync(folder);
    } catch (error) {
      remove(file);
      throw error;
    } finally {
      closeSync(handle);
    }
    return {
      discard: () => remove(file),
      done: () => {
        try {
          const copies = readdirSync(folder).filter((name) => COPY_NAME.test(name)).sort();
          for (const name of copies.slice(0, -KEPT_ACTIONS)) remove(path.join(folder, name));
        } catch {
          // The write is committed. The next one prunes again.
        }
      },
    };
  },
});

/** How many copies and config backups there are. Null when they cannot be listed. */
export const countCopies = async (dataDirectory: string): Promise<number | null> => {
  let count = 0;
  for (const name of [ROWS, CONFIG_BACKUPS]) {
    try {
      // A link is not followed, here or below.
      const folder = path.join(dataDirectory, name);
      if (!(await fs.lstat(folder)).isDirectory()) continue;
      const found = await fs.readdir(folder, { recursive: true, withFileTypes: true });
      count += found.filter((entry) => entry.isFile()).length;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return null;
    }
  }
  return count;
};

/** Removes the copies and the config backups. A link is removed, not what it points to. */
export const clearCopies = async (dataDirectory: string): Promise<void> => {
  const results = await Promise.allSettled([ROWS, CONFIG_BACKUPS].map((name) => fs.rm(path.join(dataDirectory, name), { recursive: true, force: true })));
  if (results.some((result) => result.status === 'rejected')) throw new Error('Not all copies were removed');
};
