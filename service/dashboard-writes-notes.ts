// The writes of the notes of a session, N1 to N3. The statements are the ones of dashboard v0.21.7
// (db.rs). A note changes only while the session view lists it as the write says.
import * as z from 'zod/mini';
import { noteVersion, RECORD_CHARACTERS } from './dashboard-session-detail.js';
import type { DataWrite, StoredRow, Write, WriteDatabase } from './dashboard-write.js';

type Sent = { id: number; version: string };
const sent = { id: z.int(), version: z.string() };
const sentBody = z.strictObject(sent);
const editBody = z.strictObject({ ...sent, content: z.string().check(z.refine((text) => text.trim() !== '')) });

const COLUMNS = ['id', 'type', 'status', 'content', 'session_id', 'project_path', 'surface_condition', 'created_at', 'updated_at'];

/** The notes that the session view lists: active notes of a session, and smart notes that are not dismissed. */
const LISTED = {
  any: "((type = 'session' AND status = 'active') OR (type = 'smart' AND status != 'dismissed'))",
  session: "type = 'session' AND status = 'active'",
  smart: "type = 'smart' AND status != 'dismissed'",
};
const note = (database: WriteDatabase, id: number, listed: keyof typeof LISTED = 'any') =>
  database.get(`SELECT * FROM notes WHERE id = ? AND ${LISTED[listed]}`, id);

/** A note has the project that it names, and the projects of the session that wrote it. */
const projectsOf = (row: StoredRow | undefined) => ({
  projects: row?.project_path ? [String(row.project_path)] : [],
  sessions: row?.session_id ? [String(row.session_id)] : [],
});

const write = <Input extends Sent>(
  body: z.ZodMiniType<Input>,
  listed: keyof typeof LISTED,
  text: DataWrite<Input>['text'],
  apply: DataWrite<Input>['apply'],
): DataWrite<Input> => ({
  body,
  tables: { notes: COLUMNS },
  entries: (database, input) => [{ row: note(database, input.id, listed), version: noteVersion, sent: input.version }],
  touches: (database, input) => projectsOf(note(database, input.id, listed)),
  text,
  recovery: (database, input) => [{ table: 'notes', rows: [note(database, input.id, listed)!] }],
  apply,
});

export const noteWrites: Record<string, Write> = {
  'note-edit': write<z.infer<typeof editBody>>(editBody, 'session',
    (database, input) => [{ stored: String(note(database, input.id)!.content), next: input.content, limit: RECORD_CHARACTERS }],
    (database, input, { now }) => { database.run('UPDATE notes SET content = ?, updated_at = ? WHERE id = ?', input.content, now, input.id); }),
  'note-delete': write<Sent>(sentBody, 'any', () => [],
    (database, input) => { database.run('DELETE FROM notes WHERE id = ?', input.id); }),
  'note-dismiss': write<Sent>(sentBody, 'smart', () => [],
    (database, input, { now }) => { database.run("UPDATE notes SET status = 'dismissed', updated_at = ? WHERE id = ?", now, input.id); }),
};
