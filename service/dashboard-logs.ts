// The Logs view: whole entries of the Magic Context log, with credentials hidden. Each read is
// bounded and stateless: the page sends back the cursor of the read before.
import fs from 'node:fs/promises';
import type { LogEntry, Logs, ReadState } from '../dashboard-shared.js';
import type { DataPaths } from './diagnostics.js';
import { redactSecretText } from './redaction.js';

type LogPaths = Pick<DataPaths, 'magicContextLog' | 'magicContextLogFallbacks'>;

const MAX_READ_BYTES = 512 * 1024;
const MAX_ENTRY_CHARS = 64 * 1024;
const FIRST_ENTRIES = 200;
const MAX_ENTRIES = 500;
// Two hosts can write two default logs. Stay on one until another is clearly newer.
const SWITCH_MS = 60_000;

const BRACKET = /^\[(\d{4}-\d\d-\d\dT[0-9:.+-]{1,24}Z?)\] ?(.*)$/;
const PLAIN = /^(\d{4}-\d\d-\d\dT[0-9:.+-]{1,24}Z?) +(TRACE|DEBUG|INFO|WARN|ERROR) +(.*)$/;

type Header = { at: string; level: string | null; session: string | null; message: string };

const sessionId = (value: string | undefined): string | null => /(ses_[A-Za-z0-9_-]{1,80})$/.exec(value ?? '')?.[1] ?? null;

const header = (line: string): Header | null => {
  const plain = PLAIN.exec(line);
  if (plain) {
    const rest = plain[3]!.replace(/^magic-context +/, '');
    const bound = /^session=(\S+) +(.*)$/.exec(rest);
    return { at: plain[1]!, level: plain[2]!.toLowerCase(), session: sessionId(bound?.[1]), message: bound ? bound[2]! : rest };
  }
  const bracket = BRACKET.exec(line);
  if (!bracket) return null;
  const bound = /^\[magic-context\](?:\[([^\]]{0,90})\])? ?(.*)$/.exec(bracket[2]!);
  return { at: bracket[1]!, level: null, session: sessionId(bound?.[1]), message: bound ? bound[2]! : bracket[2]! };
};

/** The rules of the Magic Context dashboard v0.20.0. */
const component = (message: string): string => {
  if (message.startsWith('event ')) return 'event';
  if (message.startsWith('transform')) return 'transform';
  if (message.includes('dreamer')) return 'dreamer';
  if (message.includes('historian') || message.includes('compartment')) return 'historian';
  if (message.includes('note-nudge') || message.includes('note nudge')) return 'note-nudge';
  return message.includes('nudge') ? 'nudge' : 'general';
};

type Raw = { offset: number; bytes: number; header: Header | null; lines: string[] };

/** Groups complete lines into entries. A line without a time belongs to the entry above it. */
const group = (buffer: Buffer, start: number, cut: boolean): { entries: Raw[]; end: number } => {
  const entries: Raw[] = [];
  let position = 0;
  // A read that starts inside the file can start inside a line.
  if (cut) position = buffer.indexOf(0x0a) + 1 || buffer.length;
  // Lines without a header there belong to an entry whose start was not read.
  let skipping = start > 0;
  for (let newline = buffer.indexOf(0x0a, position); newline >= 0; newline = buffer.indexOf(0x0a, position)) {
    const line = buffer.toString('utf8', position, newline).replace(/\r$/, '');
    const offset = start + position;
    const length = newline + 1 - position;
    position = newline + 1;
    const found = header(line);
    // They could be the rest of a key block, so they are dropped.
    if (skipping && !found) continue;
    skipping = false;
    const last = entries.at(-1);
    if (found || !last) {
      entries.push({ offset, bytes: length, header: found, lines: [found ? found.message : line] });
    } else {
      last.bytes += length;
      last.lines.push(line);
    }
  }
  return { entries, end: start + position };
};

const finish = (raw: Raw): LogEntry => {
  // Redaction first, so that the cut cannot leave half of a credential that no rule knows.
  const text = redactSecretText(raw.lines.join('\n').replace(/\n+$/, ''));
  return {
    id: raw.offset,
    at: raw.header?.at ?? null,
    level: raw.header?.level ?? null,
    component: component(raw.header?.message ?? ''),
    session: raw.header?.session ?? null,
    text: text.slice(0, MAX_ENTRY_CHARS),
    truncated: text.length > MAX_ENTRY_CHARS,
  };
};

type Cursor = { identity: string; offset: number };

const parseCursor = (cursor: string | null): Cursor | null => {
  const match = /^(\d+-\d+)-(\d+)$/.exec(cursor ?? '');
  return match ? { identity: match[1]!, offset: Number(match[2]) } : null;
};

/**
 * The log that the last read used, unless another default log of this account is clearly newer.
 * With several default places, one that cannot be read is passed over. It is an error only when
 * no other log is left.
 */
const currentLog = async (paths: LogPaths, cursor: Cursor | null): Promise<string | null> => {
  const candidates = [paths.magicContextLog, ...paths.magicContextLogFallbacks ?? []];
  const several = candidates.length > 1;
  const uid = process.getuid?.();
  const found: Array<{ file: string; identity: string; modified: number }> = [];
  let failure: unknown = null;
  for (const file of candidates) {
    try {
      const info = await fs.stat(file);
      // The temp folder is shared between accounts; another account's log is not ours.
      if (!info.isFile() || (several && uid !== undefined && info.uid !== uid)) continue;
      if (several) await fs.access(file, fs.constants.R_OK);
      found.push({ file, identity: `${info.dev}-${info.ino}`, modified: info.mtimeMs });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      if (!several) throw error;
      failure = error;
    }
  }
  if (!found.length && failure) throw failure;
  const newest = [...found].sort((a, b) => b.modified - a.modified)[0];
  const current = found.find((entry) => entry.identity === cursor?.identity);
  return current && newest && newest.modified - current.modified <= SWITCH_MS ? current.file : newest?.file ?? null;
};

export const readLogs = async (paths: LogPaths, cursorText: string | null, now = () => new Date()): Promise<Logs> => {
  const answer = (state: ReadState, rest: Partial<Logs> = {}): Logs => ({
    schemaVersion: 1, observedAt: now().toISOString(), state, path: '', cursor: null, reset: true, skipped: false, entries: [], ...rest,
  });
  const cursor = parseCursor(cursorText);
  let handle: Awaited<ReturnType<typeof fs.open>> | null = null;
  try {
    const file = await currentLog(paths, cursor);
    if (!file) return answer('missing');
    handle = await fs.open(file, 'r');
    const info = await handle.stat();
    const identity = `${info.dev}-${info.ino}`;
    const same = cursor?.identity === identity && cursor.offset <= info.size;
    const follows = same && info.size - cursor.offset <= MAX_READ_BYTES;
    const start = follows ? cursor.offset : Math.max(0, info.size - MAX_READ_BYTES);
    const buffer = Buffer.alloc(info.size - start);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
    const { entries, end } = group(buffer.subarray(0, bytesRead), start, !follows && start > 0);
    const kept = entries.slice(follows ? -MAX_ENTRIES : -FIRST_ENTRIES);
    const last = kept.at(-1);
    // The next read starts at the last entry, because more lines can still be added to it.
    const next = last && last.bytes <= MAX_ENTRY_CHARS ? last.offset : end;
    return answer('ready', {
      path: redactSecretText(file),
      cursor: `${identity}-${next}`,
      reset: !follows,
      skipped: (same && !follows) || (follows && entries.length > kept.length),
      entries: kept.map(finish),
    });
  } catch (error) {
    return answer((error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'error');
  } finally {
    await handle?.close().catch(() => undefined);
  }
};
