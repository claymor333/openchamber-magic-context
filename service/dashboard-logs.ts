// The Logs view: whole entries of the Magic Context logs, as one list in time order, with credentials hidden. Each read is
// bounded and stateless: the page sends back the cursor of the read before.
import fs from 'node:fs/promises';
import type { LogEntry, Logs, ReadState } from '../dashboard-shared.js';
import type { DataPaths } from './diagnostics.js';
import { redactSecretText } from './redaction.js';

type LogPaths = Pick<DataPaths, 'magicContextLog' | 'magicContextLogFallbacks' | 'magicContextViewLogs'>;

const MAX_READ_BYTES = 512 * 1024;
const MAX_ENTRY_CHARS = 64 * 1024;
const FIRST_ENTRIES = 200;
const MAX_ENTRIES = 500;
const BRACKET = /^\[(\d{4}-\d\d-\d\dT[0-9:.+-]{1,24}Z?)\] ?(.*)$/;
const PLAIN = /^(\d{4}-\d\d-\d\dT[0-9:.+-]{1,24}Z?) +(TRACE|DEBUG|INFO|WARN|ERROR) +(.*)$/;

/** `logger`: the line is in the form of the logger, whose whole message can be fields. */
type Header = { at: string; level: string | null; session: string | null; message: string; logger?: boolean };

// The line forms of dashboard v0.21.7 (log_parser.rs). The logger writes its name and a bracket of
// fields before the message; older lines write `magic-context session=… tag=…`.
const LOGGER = /^magic-context(?:\.[a-z][a-z0-9-]*)*:(?: +|$)/;
const MODULE = /^magic-context +/;
const TAGS = /^(?:tag=[^ "]+(?: +|$))+/;
const FIELD = / *([A-Za-z_][A-Za-z0-9_.-]*)=("[^"\\]*(?:\\.[^"\\]*)*"|[^ "]+)(?= |$)/y;

/** The bracket after the logger name, when it is a list of fields. Else it is part of the message. */
const boundFields = (rest: string): { session: string; after: string } | null => {
  if (!rest.startsWith('[')) return null;
  let quoted = false;
  let end = -1;
  for (let index = 1; index < rest.length && end < 0; index += 1) {
    if (quoted && rest[index] === '\\') index += 1;
    else if (rest[index] === '"') quoted = !quoted;
    else if (!quoted && rest[index] === ']') end = index;
  }
  const inner = rest.slice(1, Math.max(end, 1)).trimEnd();
  if (!inner) return null;
  let session = '';
  FIELD.lastIndex = 0;
  while (FIELD.lastIndex < inner.length) {
    const field = FIELD.exec(inner);
    if (!field) return null;
    if (field[1] === 'session') session = field[2]!.replace(/^"|"$/g, '');
  }
  return { session, after: rest.slice(end + 1).trimStart() };
};

// The ID of a session of any harness: `ses_…` of OpenCode, a UUID of Pi and Oh My Pi.
const SESSION_ID = /^[A-Za-z0-9_.-]{1,128}$/;

/**
 * The session that a value names, as `<issuer>:<id>` or as the ID alone. `keep`: the value is not
 * an ID, so it stays in the message.
 */
const sessionOf = (bound: string): { session: string | null; keep: boolean } => {
  const value = bound.slice(bound.indexOf(':') + 1);
  if (!value || value === 'global') return { session: null, keep: false };
  return SESSION_ID.test(value) ? { session: value, keep: false } : { session: null, keep: true };
};

const header = (line: string): Header | null => {
  const plain = PLAIN.exec(line);
  if (plain) {
    const level = plain[2]!.toLowerCase();
    const logger = LOGGER.exec(plain[3]!);
    if (logger) {
      const rest = plain[3]!.slice(logger[0].length);
      const fields = boundFields(rest);
      const { session, keep } = sessionOf(fields?.session ?? '');
      return { at: plain[1]!, level, session, message: fields && !keep ? fields.after : rest, logger: true };
    }
    const named = MODULE.exec(plain[3]!);
    const rest = plain[3]!.slice(named?.[0].length ?? 0);
    const bound = /^session=(\S*)(?: +(.*))?$/.exec(rest);
    const { session, keep } = sessionOf(bound?.[1] ?? '');
    const after = bound ? bound[2] ?? '' : rest;
    return { at: plain[1]!, level, session, message: keep ? rest : named ? after.replace(TAGS, '') : after };
  }
  const bracket = BRACKET.exec(line);
  if (!bracket) return null;
  const bound = /^\[magic-context\](?:\[([^\]]*)\])? ?(.*)$/.exec(bracket[2]!);
  const { session, keep } = sessionOf(bound?.[1]?.trim() ?? '');
  const message = !bound ? bracket[2]! : keep ? bracket[2]!.slice('[magic-context]'.length) : bound[2]!;
  return { at: bracket[1]!, level: null, session, message };
};

// A `key=value` field as the dashboard reads one: the value is bare, or quoted with known escapes.
const WHOLE_FIELD = /^[A-Za-z_][A-Za-z0-9_.-]*=(?:[^"]+|"(?:[^\\]|\\(?:[n"\\]|u[0-9a-fA-F]{4}))*")$/;

/**
 * The message without the fields at its end, which dashboard v0.21.7 reads apart before it looks
 * for a component. Only a line of the logger can be all fields; else the first word stays.
 */
const withoutFields = (message: string, mayBeEmpty: boolean): string => {
  let end = message.trimEnd().length;
  let cut = false;
  while (end > 0) {
    // Back to the space before the last token. A space between quotes does not end it.
    let start = end;
    let quoted = false;
    for (; start > 0 && (quoted || message[start - 1] !== ' '); start -= 1) {
      if (message[start - 1] !== '"') continue;
      let slashes = 0;
      while (message[start - 2 - slashes] === '\\') slashes += 1;
      if (slashes % 2 === 0) quoted = !quoted;
      start -= slashes;
    }
    if (quoted || !WHOLE_FIELD.test(message.slice(start, end)) || (start === 0 && !mayBeEmpty)) break;
    cut = true;
    end = start;
    while (end > 0 && message[end - 1] === ' ') end -= 1;
  }
  return cut ? message.slice(0, end) : message;
};

/** The rules of the Magic Context dashboard v0.21.7. */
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
    // An entry can hold several hundred thousand empty lines, so a run of them is taken in one step.
    const above = entries.at(-1);
    if (above) {
      let lines = 0;
      let next = position;
      for (; ; lines += 1) {
        const width = buffer[next] === 0x0a ? 1 : buffer[next] === 0x0d && buffer[next + 1] === 0x0a ? 2 : 0;
        if (!width) break;
        next += width;
      }
      if (lines) {
        // Joined with the other lines, this gives one line end for each line of the run.
        above.lines.push('\n'.repeat(lines - 1));
        above.bytes += next - position;
        position = next;
        continue;
      }
    }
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

type Found = { raw: Raw; identity: string; key: string };

/** Not /\n+$/: that pattern reads a long run of line ends again from each of its places when text follows. */
const withoutLineEnds = (text: string): string => {
  let end = text.length;
  while (end > 0 && text[end - 1] === '\n') end -= 1;
  return text.slice(0, end);
};

const finish = ({ raw, key }: Found): LogEntry => {
  // Redaction first, so that the cut cannot leave half of a credential that no rule knows.
  const text = redactSecretText(withoutLineEnds(raw.lines.join('\n')));
  // An ID with the form of a credential is shown nowhere.
  const id = raw.header?.session ?? null;
  return {
    id: raw.offset,
    key,
    at: raw.header?.at ?? null,
    level: raw.header?.level ?? null,
    component: component(withoutFields(raw.header?.message ?? '', Boolean(raw.header?.logger))),
    session: id !== null && redactSecretText(id) === id ? id : null,
    text: text.slice(0, MAX_ENTRY_CHARS),
    truncated: text.length > MAX_ENTRY_CHARS,
  };
};

/** Where the next read of each log starts and how large it was, by the identity of the file. */
const parseCursor = (cursor: string | null) => new Map((cursor ?? '').split(',').flatMap((part) => {
  const match = /^(\d+-\d+)-(\d+)(?:-(\d+))?$/.exec(part);
  return match ? [[match[1]!, { offset: Number(match[2]), size: Number(match[3] ?? match[2]) }] as const] : [];
}));

type LogFile = { file: string; identity: string };

/**
 * The logs that are there and that this account owns. One that cannot be read is passed over. It
 * is an error when it is a configured log, or when no other log is left.
 */
const logFiles = async (paths: LogPaths): Promise<LogFile[]> => {
  const candidates = paths.magicContextViewLogs ?? [paths.magicContextLog, ...paths.magicContextLogFallbacks ?? []];
  // Without fallbacks, the log was configured.
  const required = paths.magicContextLogFallbacks ? null : paths.magicContextLog;
  const uid = process.getuid?.();
  const found = new Map<string, LogFile>();
  let failure: unknown = null;
  for (const file of candidates) {
    // The temp folder is shared between accounts; another account's log is not ours.
    const shared = candidates.length > 1 && file !== required;
    try {
      const info = await fs.stat(file);
      if (!info.isFile() || (shared && uid !== undefined && info.uid !== uid)) continue;
      await fs.access(file, fs.constants.R_OK);
      const identity = `${info.dev}-${info.ino}`;
      if (!found.has(identity)) found.set(identity, { file, identity });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      if (file === required) throw error;
      failure = error;
    }
  }
  if (!found.size && failure) throw failure;
  return [...found.values()];
};

type Open = LogFile & { handle: Awaited<ReturnType<typeof fs.open>>; size: number };

/** The entries of one log from `start`, each with its place in the list. */
const readEntries = async ({ handle, identity, size }: Open, start: number, cut: boolean): Promise<{ found: Found[]; end: number }> => {
  const buffer = Buffer.alloc(size - start);
  const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
  const { entries, end } = group(buffer.subarray(0, bytesRead), start, cut);
  let time = 0;
  const found = entries.map((raw) => {
    // A line without a time stays with the one above it.
    time = Date.parse(raw.header?.at ?? '') || time;
    return { raw, identity, key: `${String(time).padStart(15, '0')}.${identity}.${String(raw.offset).padStart(16, '0')}` };
  });
  return { found, end };
};

export const readLogs = async (paths: LogPaths, cursorText: string | null, now = () => new Date()): Promise<Logs> => {
  const answer = (state: ReadState, rest: Partial<Logs> = {}): Logs => ({
    schemaVersion: 1, observedAt: now().toISOString(), state, path: '', cursor: null, reset: true, skipped: false, entries: [], ...rest,
  });
  const cursor = parseCursor(cursorText);
  const open: Open[] = [];
  try {
    for (const log of await logFiles(paths)) {
      const handle = await fs.open(log.file, 'r');
      open.push({ ...log, handle, size: 0 });
      const info = await handle.stat();
      Object.assign(open.at(-1)!, { identity: `${info.dev}-${info.ino}`, size: info.size });
    }
    if (!open.length) return answer('missing');

    // The list starts over when a log that it holds was truncated, replaced, or removed, or when
    // one has more new text than a read takes.
    const sizes = new Map(open.map((log) => [log.identity, log.size]));
    const flooded = [...cursor].some(([identity, { offset }]) => sizes.has(identity) && sizes.get(identity)! - offset > MAX_READ_BYTES);
    const reset = flooded || !cursor.size || [...cursor].some(([identity, { size }]) => !(sizes.get(identity)! >= size));

    const reads = [];
    for (const log of open) {
      const offset = reset ? undefined : cursor.get(log.identity)?.offset;
      const start = offset ?? Math.max(0, log.size - MAX_READ_BYTES);
      reads.push({ log, ...await readEntries(log, start, offset === undefined && start > 0) });
    }
    const all = reads.flatMap((read) => read.found).sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    const kept = all.slice(reset ? -FIRST_ENTRIES : -MAX_ENTRIES);
    const shown = new Set(kept);
    // The next read of a log starts at its last entry, because more lines can still be added to it.
    const next = reads.map(({ log, found, end }) => {
      const last = found.at(-1);
      return `${log.identity}-${last && shown.has(last) && last.raw.bytes <= MAX_ENTRY_CHARS ? last.raw.offset : end}-${log.size}`;
    });
    return answer('ready', {
      path: open.map((log) => redactSecretText(log.file)).join(' · '),
      cursor: next.join(','),
      reset,
      skipped: flooded || (!reset && all.length > kept.length),
      entries: kept.map(finish),
    });
  } catch (error) {
    return answer((error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'error');
  } finally {
    for (const { handle } of open) await handle.close().catch(() => undefined);
  }
};
