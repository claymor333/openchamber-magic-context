import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { primersSchema } from '../dashboard-records-shared.js';
import { parseDto } from '../dashboard-shared.js';
import { assertCutToHostLimit, insert, WIDE, removeRoots, temporaryRoot } from './dashboard-fixtures.js';
import { primerRoutes, readPrimers } from './dashboard-primers.js';

afterEach(removeRoots);

const SECRET = 'Zq9fK2mXv7';
const GIT = `git:${'a'.repeat(40)}`;
const OTHER = `git:${'b'.repeat(40)}`;

const SCHEMA = `
  CREATE TABLE primers (id INTEGER PRIMARY KEY, project_path TEXT, question TEXT, answer TEXT, status TEXT,
    total_support INTEGER, last_observed_at INTEGER, answer_refreshed_at INTEGER, created_at INTEGER);
  CREATE TABLE primer_candidates (id INTEGER PRIMARY KEY, project_path TEXT, question TEXT, session_id TEXT,
    source_compartment_start INTEGER, source_compartment_end INTEGER, source_message_time INTEGER);
`;

const store = async (fill: (db: DatabaseSync) => void = () => undefined, schema = SCHEMA) => {
  const file = path.join(await temporaryRoot(), 'context.db');
  const db = new DatabaseSync(file);
  db.exec(schema);
  fill(db);
  db.close();
  return file;
};

const primer = (db: DatabaseSync, id: number, row: Record<string, SQLInputValue> = {}) => insert(db, 'primers', {
  id, project_path: GIT, question: `question ${id}`, answer: `answer ${id}`, status: 'active', total_support: 2,
  last_observed_at: 100, answer_refreshed_at: null, created_at: 50, ...row,
});

const candidate = (db: DatabaseSync, id: number, row: Record<string, SQLInputValue> = {}) => insert(db, 'primer_candidates', {
  id, project_path: GIT, question: `candidate ${id}`, session_id: 'ses_fixture', source_compartment_start: 1,
  source_compartment_end: 2, source_message_time: 1_790_000_000_000, ...row,
});

const ids = (entries: { id: number }[] | null) => entries?.map((entry) => entry.id);

describe('dashboard primers', () => {
  const filled = () => store((db) => {
    primer(db, 1, { status: 'archived', last_observed_at: 900 });
    primer(db, 2, { last_observed_at: 100 });
    primer(db, 3, { last_observed_at: null, created_at: 500, answer: null });
    primer(db, 4, { project_path: OTHER, question: `password=${SECRET}`, answer: `api_key=${SECRET}`, last_observed_at: 999 });
    primer(db, 5, { last_observed_at: 100 });
    candidate(db, 1, { source_message_time: 1_790_000_000_000 });
    candidate(db, 2, { source_message_time: 1_790_000_000_000, question: `token=${SECRET}` });
    candidate(db, 3, { source_message_time: 1_800_000_000_000 });
    candidate(db, 4, { project_path: OTHER, source_message_time: 1_900_000_000_000 });
  });

  test('orders one project by status and last observation, and candidates newest first', async () => {
    const result = await readPrimers(await filled(), { project: GIT });
    assert.ok(parseDto(primersSchema, JSON.stringify(result)));
    assert.equal(result.state, 'ready');
    assert.deepEqual(ids(result.primers), [3, 2, 5, 1]);
    assert.deepEqual(ids(result.candidates), [3, 2, 1]);
    assert.deepEqual([result.primers[0].answer, result.primers[1].totalSupport], [null, 2]);
    assert.equal(result.candidates[0].sourceMessageTime, new Date(1_800_000_000_000).toISOString());
    assert.equal(JSON.stringify(result).includes(SECRET), false);
  });

  test('orders all projects by project first and removes credentials', async () => {
    const result = await readPrimers(await filled());
    assert.deepEqual([ids(result.primers), ids(result.candidates)], [[3, 2, 5, 1, 4], [3, 2, 1, 4]]);
    assert.equal(JSON.stringify(result).includes(SECRET), false);
  });

  test('returns at most 200 of each and says so', async () => {
    const file = await store((db) => { for (let id = 1; id <= 201; id += 1) primer(db, id); });
    const result = await readPrimers(file);
    assert.deepEqual([result.primers.length, result.truncated, result.candidates], [200, true, []]);
  });

  test('shows a missing table or column as unavailable', async () => {
    const half = await readPrimers(await store(undefined, SCHEMA.slice(0, SCHEMA.indexOf('CREATE TABLE primer_candidates'))));
    assert.deepEqual([half.state, half.primers, half.candidates], ['partial', [], null]);
    const none = await readPrimers(await store(undefined, 'CREATE TABLE primers (id INTEGER)'));
    assert.deepEqual([none.state, none.primers, none.candidates], ['unsupported', null, null]);
  });

  test('takes only a project identity', () => {
    assert.deepEqual(Object.keys(primerRoutes), ['/dashboard/primers']);
    assert.ok(primerRoutes['/dashboard/primers'].params.project(GIT));
    assert.equal(primerRoutes['/dashboard/primers'].params.project("x' OR '1"), false);
  });
});

describe('answer size', () => {
  test('counts the bytes of the primers', async () => {
    const file = await store((db) => {
      for (let n = 1; n <= 200; n += 1) primer(db, n, { answer: WIDE.repeat(15_000) });
    });
    assertCutToHostLimit(await readPrimers(file));
  });
});
