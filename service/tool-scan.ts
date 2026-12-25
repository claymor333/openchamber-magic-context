// Reads the JSON Lines files under another tool's session folder. Only real files and folders below
// the resolved root are read. A request reads a bounded number of bytes, the next one continues from
// the stored offset, and other work runs in between. Nothing is written, and no file content is kept:
// the caller's parser takes the fields that it needs.
import { createHash } from 'node:crypto';
import { constants, type Stats } from 'node:fs';
import fs, { type FileHandle } from 'node:fs/promises';
import path from 'node:path';

export type ScanLimits = { files: number; depth: number; lineBytes: number; requestBytes: number };
export const SCAN_LIMITS: ScanLimits = { files: 5_000, depth: 6, lineBytes: 1024 * 1024, requestBytes: 32 * 1024 * 1024 };

const CHUNK_BYTES = 256 * 1024;
/** Files and folders that one walk looks at. */
const WALKED_ENTRIES = 100_000;
/** Bytes before the offset that must be unchanged for a read to continue there. */
const CHECKED_BYTES = 64;
const YIELD_MS = 10;

export type Parser<State> = {
  start: (file: string) => State;
  /** `index` counts every line of the file, also the ones that are too long to be read. */
  line: (state: State, line: Buffer, index: number) => void;
};

export type ScannedFile<State> = { path: string; mtimeMs: number; complete: boolean; state: State };

export type ScanResult<State> = {
  /** The folder does not exist. */
  absent: boolean;
  files: ScannedFile<State>[];
  complete: boolean;
  /** A file count, depth or walk limit left something out. */
  truncated: boolean;
  skippedLinks: number;
  unreadable: number;
  pendingFiles: number;
  pendingBytes: number;
};

type Entry<State> = {
  dev: number;
  ino: number;
  size: number;
  mtimeMs: number;
  /** The start of the first line that is not yet read. */
  offset: number;
  lines: number;
  /** Inside a line that is too long. */
  skipping: boolean;
  checked: string;
  done: boolean;
  state: State;
};

const pause = () => new Promise<void>((resolve) => setImmediate(resolve));
const code = (error: unknown): string => (error as NodeJS.ErrnoException)?.code ?? '';

export const createScanner = <State>(root: string, parser: Parser<State>, limits: ScanLimits = SCAN_LIMITS) => {
  const entries = new Map<string, Entry<State>>();
  let queue: Promise<unknown> = Promise.resolve();
  /** The last walk, for a scan that only reads on. */
  let walked: { files: { path: string; stats: Stats }[]; truncated: boolean; skippedLinks: number; unreadable: number } | null = null;

  /** Every `.jsonl` file below `base`, newest first. Links are not followed. */
  const walk = async (base: string) => {
    const found: { path: string; stats: Stats }[] = [];
    let skippedLinks = 0;
    let unreadable = 0;
    let truncated = false;
    let walked = 0;
    const folders = [{ path: base, depth: 0 }];
    while (folders.length) {
      const folder = folders.pop()!;
      let names: string[];
      try {
        names = await fs.readdir(folder.path);
      } catch {
        unreadable += 1;
        continue;
      }
      for (const name of names.sort()) {
        if ((walked += 1) > WALKED_ENTRIES) return { found, skippedLinks, unreadable, truncated: true };
        const full = path.join(folder.path, name);
        const stats = await fs.lstat(full).catch(() => null);
        if (!stats) continue;
        if (stats.isSymbolicLink()) skippedLinks += 1;
        else if (stats.isDirectory()) {
          if (folder.depth < limits.depth) folders.push({ path: full, depth: folder.depth + 1 });
          else truncated = true;
        } else if (stats.isFile() && name.endsWith('.jsonl')) found.push({ path: full, stats });
      }
    }
    found.sort((a, b) => b.stats.mtimeMs - a.stats.mtimeMs || a.path.localeCompare(b.path));
    if (found.length > limits.files) truncated = true;
    return { found: found.slice(0, limits.files), skippedLinks, unreadable, truncated };
  };

  const checksum = async (handle: FileHandle, offset: number): Promise<string> => {
    const start = Math.max(0, offset - CHECKED_BYTES);
    const bytes = Buffer.alloc(offset - start);
    await handle.read(bytes, 0, bytes.length, start);
    return createHash('sha256').update(bytes).digest('hex');
  };

  const readFile = async (file: string, stats: Stats, budget: { left: number }): Promise<Entry<State> | null> => {
    const known = entries.get(file);
    const same = known && known.dev === stats.dev && known.ino === stats.ino;
    if (same && known.done && known.size === stats.size && known.mtimeMs === stats.mtimeMs) return known;
    const fresh = (): Entry<State> => ({ dev: stats.dev, ino: stats.ino, size: stats.size, mtimeMs: stats.mtimeMs, offset: 0, lines: 0,
      skipping: false, checked: '', done: false, state: parser.start(file) });
    if (budget.left <= 0) {
      // Not read now. What an earlier request read stays, marked as incomplete.
      if (same) return Object.assign(known, { done: false });
      return fresh();
    }
    // O_NOFOLLOW guards the file itself and the real path guards the folders above it.
    const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const opened = await handle.stat();
      if (!opened.isFile() || opened.ino !== stats.ino || await fs.realpath(file) !== file) return null;
      const rewritten = !same || opened.size < known.offset || (opened.size === known.size && opened.mtimeMs !== known.mtimeMs)
        || (known.offset > 0 && await checksum(handle, known.offset) !== known.checked);
      const entry = rewritten ? fresh() : known;
      Object.assign(entry, { size: opened.size, mtimeMs: opened.mtimeMs, done: false });
      const buffer = Buffer.alloc(CHUNK_BYTES);
      let position = entry.offset;
      let pending: Buffer[] = [];
      let pendingBytes = 0;
      let yielded = performance.now();
      while (position < opened.size && budget.left > 0) {
        const { bytesRead } = await handle.read(buffer, 0, Math.min(CHUNK_BYTES, opened.size - position), position);
        if (!bytesRead) break;
        budget.left -= bytesRead;
        const chunk = buffer.subarray(0, bytesRead);
        let start = 0;
        for (let end = chunk.indexOf(10); end >= 0; end = chunk.indexOf(10, start)) {
          const piece = chunk.subarray(start, end);
          if (!entry.skipping && pendingBytes + piece.length <= limits.lineBytes) {
            parser.line(entry.state, pendingBytes ? Buffer.concat([...pending, piece]) : piece, entry.lines);
          }
          entry.skipping = false;
          entry.lines += 1;
          pending = [];
          pendingBytes = 0;
          start = end + 1;
          entry.offset = position + start;
          if (performance.now() - yielded > YIELD_MS) {
            await pause();
            yielded = performance.now();
          }
        }
        position += bytesRead;
        const rest = chunk.subarray(start);
        if (entry.skipping || pendingBytes + rest.length > limits.lineBytes) {
          entry.skipping = true;
          pending = [];
          pendingBytes = 0;
          entry.offset = position;
        } else if (rest.length) {
          pending.push(Buffer.from(rest));
          pendingBytes += rest.length;
        }
        await pause();
        yielded = performance.now();
      }
      if (position >= opened.size) {
        // A last line without a newline counts, and is read again when the file grows.
        if (pendingBytes) parser.line(entry.state, Buffer.concat(pending), entry.lines);
        entry.done = true;
      }
      entry.checked = await checksum(handle, entry.offset);
      return entry;
    } finally {
      await handle.close();
    }
  };

  const scanOnce = async (budget: { left: number }, keepWalk: boolean): Promise<ScanResult<State>> => {
    const result: ScanResult<State> = { absent: false, files: [], complete: true, truncated: false, skippedLinks: 0, unreadable: 0, pendingFiles: 0, pendingBytes: 0 };
    if (!keepWalk || !walked) {
      walked = null;
      let base: string;
      try {
        base = await fs.realpath(root);
      } catch (error) {
        entries.clear();
        return code(error) === 'ENOENT' ? { ...result, absent: true } : { ...result, unreadable: 1 };
      }
      const { found, ...rest } = await walk(base);
      walked = { files: found, ...rest };
    }
    Object.assign(result, { truncated: walked.truncated, skippedLinks: walked.skippedLinks, unreadable: walked.unreadable });
    const present = new Set(walked.files.map((file) => file.path));
    for (const file of entries.keys()) if (!present.has(file)) entries.delete(file);
    for (const file of walked.files) {
      let entry: Entry<State> | null = null;
      try {
        entry = await readFile(file.path, file.stats, budget);
      } catch (error) {
        // A file of a kept walk can be gone by now.
        if (!keepWalk || code(error) !== 'ENOENT') result.unreadable += 1;
      }
      if (!entry) {
        entries.delete(file.path);
        continue;
      }
      entries.set(file.path, entry);
      if (!entry.done) {
        result.complete = false;
        result.pendingFiles += 1;
        result.pendingBytes += Math.max(0, entry.size - entry.offset);
      }
      result.files.push({ path: file.path, mtimeMs: entry.mtimeMs, complete: entry.done, state: entry.state });
    }
    return result;
  };

  return {
    /**
     * One request's share of the scan. Requests take turns. `budget.left` counts down. With
     * `keepWalk`, the files of the last walk are read on and the folders are not walked again.
     */
    scan: (budget: { left: number }, keepWalk = false): Promise<ScanResult<State>> => {
      const next = queue.then(() => scanOnce(budget, keepWalk));
      queue = next.catch(() => undefined);
      return next;
    },
  };
};
