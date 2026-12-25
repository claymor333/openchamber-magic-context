// The Messages view: the messages of the one session that the page asks for, newest page first. The
// rows and texts follow the Magic Context dashboard v0.21.7 (src-tauri/src/db.rs). Text is read for
// this answer only: nothing is kept, copied, indexed or logged.
import type { DatabaseSync, SQLInputValue, SQLOutputValue } from 'node:sqlite';
import type { SessionMessages } from '../dashboard-records-shared.js';
import type { ReadState } from '../dashboard-shared.js';
import type { ServiceConfig } from './config.js';
import { hasColumns, openReadOnly, readFrom } from './dashboard-db.js';
import { STORES } from './dashboard-sessions.js';
import { finiteNumber, stringValue, tableColumns, timestamp } from './diagnostics.js';
import { redactSecretText } from './redaction.js';

type Paths = { magicContextDatabase: string; openCodeDatabase: string };
type Store = (typeof STORES)[number];
type Message = NonNullable<SessionMessages['messages']>[number];
type Position = [number, string];

const PAGE_SIZE = 50;
const CHARACTERS = 500;
/** Of the text of one row, this much is read. */
const ROW_BYTES = 64 * 1024;
/** A longer word at the row limit starts far before the shown characters, so it may stay. */
const WORD_CHARACTERS = 4096;
const CHUNK = 50;
/** A request passes over at most this many rows without shown text. */
const SCANNED_ROWS = 2000;
const YIELD_MS = 10;

/** The text of a `content` or `parts` value, as the dashboard joins it. */
const listText = (field: '$.content' | '$.parts'): string => `CASE json_type(m.data, '${field}')
  WHEN 'text' THEN json_extract(m.data, '${field}')
  WHEN 'array' THEN (SELECT group_concat(json_extract(j.value, '$.text'), ' ') FROM json_each(m.data, '${field}') j
    WHERE j.type = 'object' AND json_type(j.value, '$.text') = 'text')
  ELSE '' END`;

/** OpenCode 2 keeps what the user typed in `text`. The dashboard does not read it and shows an empty row. */
const DATA_TEXT = `CASE
  WHEN json_type(m.data, '$.content') IS NOT NULL THEN ${listText('$.content')}
  WHEN json_type(m.data, '$.parts') IS NOT NULL THEN ${listText('$.parts')}
  ELSE '' END`;

const query = (store: Store, older: boolean): string => {
  const v2 = store.harness === 'opencode2';
  const text = v2
    ? `CASE WHEN m.type = 'user' AND json_type(m.data, '$.content') IS NULL AND json_type(m.data, '$.parts') IS NULL
        THEN json_extract(m.data, '$.text') ELSE ${DATA_TEXT} END`
    : `COALESCE(NULLIF((SELECT group_concat(json_extract(p.data, '$.text'), ' ') FROM part p
          WHERE p.message_id = m.id AND json_extract(p.data, '$.type') = 'text' AND json_extract(p.data, '$.text') IS NOT NULL), ''), ${DATA_TEXT})`;
  const role = v2
    ? "CASE WHEN m.type = 'assistant' THEN 'assistant' ELSE 'user' END"
    : "COALESCE(CAST(json_extract(m.data, '$.role') AS TEXT), '')";
  const rows = v2
    ? `m.session_id = ? AND m.type NOT IN ('idle', 'agent-switched', 'model-switched', 'location-switched') ${older ? 'AND m.seq < ?' : ''}
      ORDER BY m.seq DESC`
    : `m.session_id = ? ${older ? 'AND (m.time_created, m.id) < (?, ?)' : ''} ORDER BY m.time_created DESC, m.id DESC`;
  return `SELECT id, time, position, role, substr(raw, 1, ${ROW_BYTES}) AS head, length(raw) > ${ROW_BYTES} AS capped FROM (
    SELECT m.id AS id, m.time_created AS time, ${v2 ? 'm.seq' : 'm.time_created'} AS position, ${role} AS role,
      CAST(COALESCE(${text}, '') AS BLOB) AS raw
    FROM ${store.messages} m WHERE ${rows} LIMIT ${CHUNK})`;
};

const withoutCutWord = (text: string): string => {
  let end = text.length;
  while (end > 0 && text.length - end <= WORD_CHARACTERS && !/\p{White_Space}/u.test(text[end - 1]!)) end -= 1;
  return text.length - end <= WORD_CHARACTERS ? text.slice(0, end) : text;
};

/** Credentials are hidden in the whole text, then white space is joined, and only then is it cut. */
const preview = (head: SQLOutputValue | undefined, capped: boolean): { text: string; cut: boolean } => {
  let raw = head instanceof Uint8Array ? Buffer.from(head.buffer, head.byteOffset, head.byteLength).toString('utf8') : '';
  if (capped) raw = withoutCutWord(raw);
  const joined = redactSecretText(raw).replace(/\p{Cc}/gu, ' ').split(/\p{White_Space}+/u).filter(Boolean).join(' ');
  // Joining lines can complete a pattern that the first pass could not see.
  const points = Array.from(redactSecretText(Array.from(joined).slice(0, CHARACTERS + WORD_CHARACTERS).join('')));
  return { text: points.slice(0, CHARACTERS).join(''), cut: capped || points.length > CHARACTERS };
};

const positionOf = (openCode: DatabaseSync, store: Store, sessionId: string, id: string): Position | null => {
  const column = store.harness === 'opencode2' ? 'seq' : 'time_created';
  const row = openCode.prepare(`SELECT ${column} AS position FROM ${store.messages} WHERE id = ? AND session_id = ?`).get(id, sessionId);
  const position = finiteNumber(row?.position);
  return position === null ? null : [position, id];
};

const compare = (a: Position, b: Position): number => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0);

type Range = { sequence: number; start: Position; end: Position };

/** Where each compartment of the session starts and ends. Null: they cannot be read. */
const compartmentRanges = async (paths: Paths, openCode: DatabaseSync, store: Store, sessionId: string): Promise<Range[] | null> => {
  const { value } = await readFrom(paths.magicContextDatabase, (magicContext) =>
    hasColumns(tableColumns(magicContext, 'compartments'), 'session_id', 'sequence', 'start_message_id', 'end_message_id')
      ? magicContext.prepare('SELECT sequence, start_message_id AS first, end_message_id AS last FROM compartments WHERE session_id = ? ORDER BY sequence').all(sessionId)
      : null);
  return value && value.flatMap((row) => {
    const start = positionOf(openCode, store, sessionId, stringValue(row.first) ?? '');
    const end = positionOf(openCode, store, sessionId, stringValue(row.last) ?? '');
    return start && end ? [{ sequence: finiteNumber(row.sequence) ?? 0, start, end }] : [];
  });
};

const storeOf = (openCode: DatabaseSync, sessionId: string): Store | null | undefined => {
  const readable = STORES.filter((store) => tableColumns(openCode, store.sessions).has('id')
    && hasColumns(tableColumns(openCode, store.messages), 'id', 'session_id', 'time_created', 'data', ...store.harness === 'opencode2' ? ['type', 'seq'] : [])
    && (store.harness === 'opencode2' || hasColumns(tableColumns(openCode, 'part'), 'message_id', 'data')));
  if (!readable.length) return null;
  return readable.find((store) => openCode.prepare(`SELECT 1 FROM ${store.sessions} WHERE id = ?`).get(sessionId));
};

const readPage = async (openCode: DatabaseSync, store: Store, sessionId: string, before: string | undefined, ranges: Range[] | null) => {
  let from = before === undefined ? null : positionOf(openCode, store, sessionId, before);
  if (before !== undefined && !from) return { messages: [], older: null };
  const messages: Message[] = [];
  let scanned = 0;
  let yielded = performance.now();
  for (;;) {
    const values: SQLInputValue[] = [sessionId];
    if (from) values.push(...store.harness === 'opencode2' ? [from[0]] : from);
    const rows = openCode.prepare(query(store, from !== null)).all(...values);
    for (const [index, row] of rows.entries()) {
      const id = stringValue(row.id) ?? '';
      const position: Position = [finiteNumber(row.position) ?? 0, id];
      from = position;
      scanned += 1;
      const role = stringValue(row.role) ?? '';
      const { text, cut } = preview(row.head, Boolean(row.capped));
      // The dashboard leaves out assistant rows without text, for example bare tool calls.
      if (role.toLowerCase() !== 'assistant' || text.trim()) {
        messages.push({
          id,
          time: timestamp(row.time),
          role: redactSecretText(role),
          text,
          cut,
          compartment: ranges?.find((range) => compare(position, range.start) >= 0 && compare(position, range.end) <= 0)?.sequence ?? null,
        });
      }
      if (messages.length === PAGE_SIZE || scanned === SCANNED_ROWS) {
        const more = index < rows.length - 1 || rows.length === CHUNK;
        return { messages: messages.reverse(), older: more ? id : null };
      }
      if (performance.now() - yielded > YIELD_MS) {
        await new Promise((resolve) => setImmediate(resolve));
        yielded = performance.now();
      }
    }
    if (rows.length < CHUNK) return { messages: messages.reverse(), older: null };
  }
};

export const readSessionMessages = async (paths: Paths, sessionId: string, before?: string, now = () => new Date()): Promise<SessionMessages> => {
  const answer = (state: ReadState, messages: Message[] | null, older: string | null = null): SessionMessages =>
    ({ schemaVersion: 1, observedAt: now().toISOString(), state, session: sessionId, messages, older });
  const opened = await openReadOnly(paths.openCodeDatabase);
  if (opened.state !== 'ready') return answer(opened.state, null);
  try {
    const store = storeOf(opened.database, sessionId);
    if (store === null) return answer('unsupported', null);
    if (!store) return answer('ready', []);
    const ranges = await compartmentRanges(paths, opened.database, store, sessionId);
    const page = await readPage(opened.database, store, sessionId, before, ranges);
    return answer(ranges ? 'ready' : 'partial', page.messages, page.older);
  } catch {
    return answer('error', null);
  } finally {
    opened.database.close();
  }
};

const isId = (value: string): boolean => /^[A-Za-z0-9_-]{1,128}$/.test(value);

/** Route entries in the shape of `dashboard-routes.ts`. */
export const messageRoutes = {
  '/dashboard/sessions/messages': {
    params: { session: isId, before: isId },
    required: ['session'],
    read: (config: ServiceConfig, parameters: Record<string, string>) => readSessionMessages(config.paths, parameters.session!, parameters.before),
  },
};
