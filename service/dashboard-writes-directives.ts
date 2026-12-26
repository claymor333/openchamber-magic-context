// The writes of the User Directives view, U1 to U6. The statements are the ones of dashboard v0.21.7
// (db.rs). A promotion also stores where the candidate came from, as the plugin does.
import * as z from 'zod/mini';
import { candidateVersion, directiveVersion } from './dashboard-directives.js';
import type { DataWrite, Write, WriteDatabase } from './dashboard-write.js';

type Sent = { id: number; version: string };
const sent = { id: z.int(), version: z.string() };
const sentBody = z.strictObject(sent);
const editBody = z.strictObject({ ...sent, content: z.string().check(z.refine((text) => text.trim() !== '')) });

const MEMORY_COLUMNS = ['id', 'content', 'status', 'promoted_at', 'source_candidate_ids', 'source_candidate_provenance', 'created_at', 'updated_at'];
const CANDIDATE_COLUMNS = ['id', 'content', 'session_id', 'source_compartment_start', 'source_compartment_end', 'created_at'];
const PROFILE_COLUMNS = ['project_path', 'project_memory_epoch', 'project_user_profile_version', 'updated_at'];

/** Tells every running session that the profile changed. */
const bumpProfile = (database: WriteDatabase, now: number): void => {
  database.run(`INSERT INTO project_state (project_path, project_memory_epoch, project_user_profile_version, updated_at)
    VALUES ('__global__', 0, 1, ?)
    ON CONFLICT(project_path) DO UPDATE SET
      project_user_profile_version = project_user_profile_version + 1,
      updated_at = excluded.updated_at`, now);
};

/** A directive, with `status` only while it has that status. */
const directive = (database: WriteDatabase, id: number, status?: 'active' | 'dismissed') => status
  ? database.get('SELECT * FROM user_memories WHERE id = ? AND status = ?', id, status)
  : database.get('SELECT * FROM user_memories WHERE id = ?', id);
const candidate = (database: WriteDatabase, id: number) => database.get('SELECT * FROM user_memory_candidates WHERE id = ?', id);

/** Directives are about the user, not about a project, so no project can manage them. */
const global = { touches: () => ({ projects: [] }) };
const noText = { text: () => [] };

const statusWrite = (from: 'active' | 'dismissed', to: 'active' | 'dismissed'): DataWrite<Sent> => ({
  body: sentBody,
  tables: { user_memories: MEMORY_COLUMNS, project_state: PROFILE_COLUMNS },
  entries: (database, input) => [{ row: directive(database, input.id, from), version: directiveVersion, sent: input.version }],
  ...global,
  ...noText,
  // Only the status changes, and the other action takes it back.
  recovery: () => [],
  apply: (database, input, { now }) => {
    database.run('UPDATE user_memories SET status = ?, updated_at = ? WHERE id = ?', to, now, input.id);
    bumpProfile(database, now);
  },
});

const edit: DataWrite<z.infer<typeof editBody>> = {
  body: editBody,
  tables: { user_memories: MEMORY_COLUMNS, project_state: PROFILE_COLUMNS },
  entries: (database, input) => [{ row: directive(database, input.id), version: directiveVersion, sent: input.version }],
  ...global,
  text: (database, input) => [{ stored: String(directive(database, input.id)!.content), next: input.content.trim(), limit: Infinity }],
  recovery: (database, input) => [{ table: 'user_memories', rows: [directive(database, input.id)!] }],
  apply: (database, input, { now }) => {
    database.run('UPDATE user_memories SET content = ?, updated_at = ? WHERE id = ?', input.content.trim(), now, input.id);
    bumpProfile(database, now);
  },
};

const remove: DataWrite<Sent> = {
  body: sentBody,
  tables: { user_memories: MEMORY_COLUMNS, project_state: PROFILE_COLUMNS },
  entries: (database, input) => [{ row: directive(database, input.id), version: directiveVersion, sent: input.version }],
  ...global,
  ...noText,
  recovery: (database, input) => [{ table: 'user_memories', rows: [directive(database, input.id)!] }],
  apply: (database, input, { now }) => {
    database.run('DELETE FROM user_memories WHERE id = ?', input.id);
    bumpProfile(database, now);
  },
};

const promote: DataWrite<Sent> = {
  body: sentBody,
  tables: { user_memories: MEMORY_COLUMNS, user_memory_candidates: CANDIDATE_COLUMNS, project_state: PROFILE_COLUMNS },
  entries: (database, input) => [{ row: candidate(database, input.id), version: candidateVersion, sent: input.version }],
  ...global,
  // The stored text moves to the new directive as it is.
  ...noText,
  recovery: (database, input) => [{ table: 'user_memory_candidates', rows: [candidate(database, input.id)!] }],
  apply: (database, input, { now }) => {
    const source = candidate(database, input.id)!;
    const provenance = JSON.stringify([{
      candidate_id: input.id,
      session_id: source.session_id,
      source_compartment_start: source.source_compartment_start,
      source_compartment_end: source.source_compartment_end,
    }]);
    database.run(`INSERT INTO user_memories (content, status, promoted_at, source_candidate_ids, source_candidate_provenance, created_at, updated_at)
      VALUES (?, 'active', ?, ?, ?, ?, ?)`, String(source.content), now, JSON.stringify([input.id]), provenance, now, now);
    database.run('DELETE FROM user_memory_candidates WHERE id = ?', input.id);
    bumpProfile(database, now);
  },
};

const removeCandidate: DataWrite<Sent> = {
  body: sentBody,
  tables: { user_memory_candidates: CANDIDATE_COLUMNS },
  entries: (database, input) => [{ row: candidate(database, input.id), version: candidateVersion, sent: input.version }],
  ...global,
  ...noText,
  recovery: (database, input) => [{ table: 'user_memory_candidates', rows: [candidate(database, input.id)!] }],
  apply: (database, input) => { database.run('DELETE FROM user_memory_candidates WHERE id = ?', input.id); },
};

export const directiveWrites: Record<string, Write> = {
  'directive-edit': edit,
  'directive-dismiss': statusWrite('active', 'dismissed'),
  'directive-restore': statusWrite('dismissed', 'active'),
  'directive-delete': remove,
  'candidate-promote': promote,
  'candidate-delete': removeCandidate,
};
