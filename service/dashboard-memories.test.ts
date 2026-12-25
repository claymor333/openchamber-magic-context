import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { afterEach, describe, test } from 'node:test';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { memoriesSchema, memoryProjectsSchema, memoryStatsSchema, muralSchema } from '../dashboard-records-shared.js';
import { parseDto } from '../dashboard-shared.js';
import { assertCutToHostLimit, directoryIdentity, insert, watchStatements, WIDE, removeRoots, temporaryRoot } from './dashboard-fixtures.js';
import { memoryRoutes, readMemories, readMemoryProjects, readMemoryStats, readMural } from './dashboard-memories.js';

afterEach(removeRoots);

const SECRET = 'Zq9fK2mXv7';
const GIT = `git:${'a'.repeat(40)}`;
const OTHER = `git:${'b'.repeat(40)}`;
const EMPTY = `git:${'c'.repeat(40)}`;
const RAW = '/srv/fixture/legacy';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

const SCHEMA = `
  CREATE TABLE schema_migrations (version INTEGER);
  CREATE TABLE memories (id INTEGER PRIMARY KEY, project_path TEXT, category TEXT, content TEXT, status TEXT,
    source_type TEXT, seen_count INTEGER, retrieval_count INTEGER, first_seen_at INTEGER, created_at INTEGER,
    updated_at INTEGER, last_seen_at INTEGER, merged_from TEXT, importance INTEGER, scope TEXT, shareable INTEGER,
    mural_cue TEXT, mural_cue_hash TEXT, mural_cue_at INTEGER);
  CREATE VIRTUAL TABLE memories_fts USING fts5(content, category, content='memories', content_rowid='id', tokenize='porter unicode61');
  CREATE TABLE memory_embeddings (memory_id INTEGER, model_id TEXT);
  CREATE TABLE workspaces (id INTEGER PRIMARY KEY, name TEXT, created_at INTEGER, updated_at INTEGER, share_categories TEXT);
  CREATE TABLE workspace_members (workspace_id INTEGER, project_path TEXT, display_name TEXT, display_path TEXT, added_at INTEGER);
  CREATE TABLE session_projects (session_id TEXT, harness TEXT, project_path TEXT);
  CREATE TABLE mural_manifest (project_path TEXT, image BLOB, rendered_at INTEGER, memory_ids_json TEXT, width INTEGER, height INTEGER);
`;
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

const memory = (db: DatabaseSync, id: number, row: Record<string, string | number | null> = {}) => {
  const full = { id, project_path: GIT, category: 'NAMING', content: `plain note ${id}`, status: 'active', source_type: 'agent',
    seen_count: 1, retrieval_count: 0, first_seen_at: 1_790_000_000_000, created_at: 1_790_000_000_000,
    updated_at: 1_790_000_000_000 + id, last_seen_at: 1_790_000_000_000, merged_from: null, importance: 50, scope: 'project', shareable: 0, ...row };
  insert(db, 'memories', full);
  db.prepare('INSERT INTO memories_fts (rowid, content, category) VALUES (?, ?, ?)').run(id, full.content, full.category);
};

const store = async (fill: (db: DatabaseSync) => void = () => undefined, schema = SCHEMA) => {
  const file = path.join(await temporaryRoot(), 'context.db');
  const db = new DatabaseSync(file);
  db.exec(schema);
  fill(db);
  db.close();
  return file;
};

const basic = () => store((db) => {
  memory(db, 1, { content: 'the deploy script uses tabs', merged_from: '[7,8]' });
  memory(db, 2, { content: `deploy api_key=${SECRET} rotation`, category: 'CONSTRAINTS', status: 'permanent' });
  memory(db, 3, { content: 'archived deploy note', status: 'archived' });
  memory(db, 4, { project_path: RAW, content: 'legacy path memory' });
  memory(db, 5, { project_path: OTHER, content: 'other project memory' });
  db.exec("INSERT INTO memory_embeddings VALUES (1, 'a'), (1, 'b'), (5, 'a')");
});

const ids = (result: { memories: { id: number }[] | null }) => result.memories?.map((entry) => entry.id);

describe('dashboard memories', () => {
  test('lists memories newest first with every displayed field and no credential', async () => {
    const result = await readMemories(await basic());
    assert.ok(parseDto(memoriesSchema, JSON.stringify(result)));
    assert.equal(result.state, 'ready');
    assert.deepEqual(ids(result), [5, 4, 2, 1]);
    assert.equal(result.hasMore, false);
    assert.deepEqual(result.memories.at(-1).mergedFrom, [7, 8]);
    assert.deepEqual([result.memories.at(-1).hasEmbedding, result.memories[2].hasEmbedding], [true, false]);
    assert.equal(result.memories[1].project, directoryIdentity(RAW));
    assert.equal(JSON.stringify(result).includes(SECRET), false);
  });

  test('filters by project identity, status, and category', async () => {
    const file = await basic();
    assert.deepEqual(ids(await readMemories(file, { project: GIT })), [2, 1]);
    assert.deepEqual(ids(await readMemories(file, { project: GIT, status: 'live' })), [2, 1]);
    assert.deepEqual(ids(await readMemories(file, { project: GIT, status: 'any' })), [3, 2, 1]);
    assert.deepEqual(ids(await readMemories(file, { project: directoryIdentity(RAW) })), [4]);
    assert.deepEqual(ids(await readMemories(file, { status: 'archived' })), [3]);
    assert.deepEqual(ids(await readMemories(file, { project: GIT, category: 'CONSTRAINTS' })), [2]);
    assert.deepEqual(ids(await readMemories(file, { project: EMPTY })), []);
  });

  test('filters by workspace and names the member of each memory', async () => {
    const file = await store((db) => {
      memory(db, 1);
      memory(db, 2, { project_path: OTHER });
      db.exec(`INSERT INTO schema_migrations VALUES (35);
        INSERT INTO workspaces VALUES (1, 'pair', 1, 1, NULL), (2, 'none', 1, 1, NULL);
        INSERT INTO workspace_members VALUES (1, '${OTHER}', 'second', '/srv/second', 1)`);
    });
    const result = await readMemories(file, { workspace: 1 });
    assert.deepEqual([ids(result), result.memories[0].sourceName], [[2], 'second']);
    assert.deepEqual(ids(await readMemories(file, { workspace: 2 })), []);
  });

  test('reports a workspace filter as unavailable when the schema has no workspaces', async () => {
    const result = await readMemories(await basic(), { workspace: 1 });
    assert.deepEqual([result.state, result.memories], ['unsupported', null]);
  });

  test('searches with the word stemming of the index, and by substring for short words', async () => {
    const file = await basic();
    assert.deepEqual(ids(await readMemories(file, { search: 'scripts' })), [1]);
    assert.deepEqual(ids(await readMemories(file, { search: 'deploy', status: 'archived' })), [3]);
    assert.deepEqual(ids(await readMemories(file, { search: 'ab' })), [1]);
    // No word matches, so the dashboard looks for the text itself.
    assert.deepEqual(ids(await readMemories(file, { search: 'eploy scri' })), [1]);
    // Words match in any order, which a substring would not.
    assert.deepEqual(ids(await readMemories(file, { search: 'tabs deploy' })), [1]);
    assert.deepEqual(ids(await readMemories(file, { search: 'eploy zzz' })), []);
    assert.deepEqual(ids(await readMemories(file, { search: 'egacy pat' })), [4]);
    assert.deepEqual(ids(await readMemories(file, { search: '100%_"quoted' })), []);
  });

  test('cannot be used to find a hidden credential', async () => {
    const file = await basic();
    for (const probe of [SECRET, SECRET.slice(0, 6), SECRET.slice(0, 2), `api_key=${SECRET}`]) {
      assert.deepEqual(ids(await readMemories(file, { search: probe })), [], probe);
    }
    assert.deepEqual(ids(await readMemories(file, { search: 'rotation' })), [2]);
  });

  test('returns 200 memories a page', async () => {
    const file = await store((db) => { for (let id = 1; id <= 205; id += 1) memory(db, id); });
    const first = await readMemories(file);
    assert.deepEqual([first.memories.length, first.memories[0].id, first.hasMore], [200, 205, true]);
    const second = await readMemories(file, { offset: 200 });
    assert.deepEqual([ids(second), second.hasMore], [[5, 4, 3, 2, 1], false]);
    const searched = await readMemories(file, { search: 'plain', offset: 200 });
    assert.deepEqual([searched.memories.length, searched.hasMore], [5, false]);
  });

  test('shows missing columns and tables as unavailable', async () => {
    const reduced = await store((db) => db.exec(`INSERT INTO memories VALUES (1, '${GIT}', 'NAMING', 'x', 'active', 5)`),
      'CREATE TABLE memories (id INTEGER, project_path TEXT, category TEXT, content TEXT, status TEXT, updated_at INTEGER)');
    const result = await readMemories(reduced);
    assert.equal(result.state, 'partial');
    const [only] = result.memories;
    assert.deepEqual([only.importance, only.scope, only.shareable, only.hasEmbedding, only.seenCount], [null, null, null, null, null]);
    const stats = await readMemoryStats(reduced);
    assert.deepEqual([stats.state, stats.stats.total, stats.stats.withEmbeddings], ['partial', 1, null]);
    const none = await readMemories(await store(undefined, 'CREATE TABLE other (id INTEGER)'));
    assert.deepEqual([none.state, none.memories], ['unsupported', null]);
    const missing = await readMemories(path.join(await temporaryRoot(), 'none.db'));
    assert.deepEqual([missing.state, missing.memories], ['missing', null]);
    const noStats = await readMemoryStats(await store(undefined, 'CREATE TABLE other (id INTEGER)'));
    assert.deepEqual([noStats.state, noStats.stats], ['unsupported', null]);
  });

  test('puts the memory with the searched ID first', async () => {
    const file = await store((db) => {
      memory(db, 7, { content: 'first target', updated_at: 1 });
      memory(db, 8, { content: 'mentions 7 and #7 in text' });
      memory(db, 9, { content: 'also 7', category: 'CONSTRAINTS' });
      memory(db, 10, { status: 'archived', content: 'archived target' });
    });
    for (const search of ['7', '#7', ' #7 ']) assert.equal(ids(await readMemories(file, { search }))?.[0], 7, search);
    assert.deepEqual(ids(await readMemories(file, { search: '7' })), [7, 9, 8]);
    assert.deepEqual(ids(await readMemories(file, { search: '7', category: 'CONSTRAINTS' })), [9]);
    assert.deepEqual(ids(await readMemories(file, { search: '#10' })), []);
    assert.deepEqual(ids(await readMemories(file, { search: '#10', status: 'any' })), [10]);
    assert.deepEqual(ids(await readMemories(file, { search: '7', offset: 1 })), [9, 8]);
    // With a space it is text, and memory 7 does not hold the text.
    assert.equal(ids(await readMemories(file, { search: '# 7' }))?.includes(7), false);
  });

  test('counts categories by the status and search of the list', async () => {
    const file = await basic();
    const categories = async (scope: object) => (await readMemoryStats(file, scope)).stats.categories;
    assert.deepEqual(await categories({ status: 'any' }), [{ category: 'NAMING', count: 4 }, { category: 'CONSTRAINTS', count: 1 }]);
    assert.deepEqual(await categories({ status: 'archived' }), [{ category: 'NAMING', count: 1 }]);
    assert.deepEqual(await categories({ search: 'deploy' }), [{ category: 'CONSTRAINTS', count: 1 }, { category: 'NAMING', count: 1 }]);
    assert.deepEqual(await categories({ search: '#4' }), [{ category: 'NAMING', count: 1 }]);
    assert.deepEqual(await categories({ search: SECRET }), []);
    assert.equal((await readMemoryStats(file, { search: 'deploy', status: 'archived' })).stats.total, 5);
  });

  test('counts statuses, embedded memories, and categories without archived ones', async () => {
    const file = await basic();
    const result = await readMemoryStats(file);
    assert.ok(parseDto(memoryStatsSchema, JSON.stringify(result)));
    assert.deepEqual(result.stats, { total: 5, active: 3, permanent: 1, archived: 1, withEmbeddings: 2,
      categories: [{ category: 'NAMING', count: 3 }, { category: 'CONSTRAINTS', count: 1 }] });
    assert.deepEqual((await readMemoryStats(file, { project: GIT })).stats.total, 3);
    assert.deepEqual((await readMemoryStats(file, { project: EMPTY })).stats, { total: 0, active: 0, permanent: 0, archived: 0, withEmbeddings: 0, categories: [] });
  });

  test('lists the projects that have active memories or a workspace membership', async () => {
    const root = await temporaryRoot();
    const openCode = path.join(root, 'opencode.db');
    const db = new DatabaseSync(openCode);
    db.exec(`CREATE TABLE project (id TEXT, name TEXT, worktree TEXT);
      CREATE TABLE session_v2 (id TEXT, project_id TEXT, directory TEXT, time_updated INTEGER);
      INSERT INTO project VALUES ('p1', '', '/srv/named-by-folder'), ('p2', 'unused', '/srv/unused');
      INSERT INTO session_v2 VALUES ('ses_1', 'p1', '/srv/named-by-folder', 2), ('ses_2', 'p2', '/srv/unused', 1)`);
    db.close();
    const context = await store((magic) => {
      memory(magic, 1);
      memory(magic, 2, { project_path: OTHER });
      memory(magic, 3, { project_path: EMPTY, status: 'archived' });
      magic.exec(`INSERT INTO session_projects VALUES ('ses_1', 'opencode2', '${GIT}'), ('ses_2', 'opencode2', '${EMPTY}');
        INSERT INTO schema_migrations VALUES (35); INSERT INTO workspaces VALUES (1, 'w', 1, 1, NULL);
        INSERT INTO workspace_members VALUES (1, 'dir:0123456789ab', '', '/srv/member-folder', 1)`);
    });
    const result = await readMemoryProjects({ magicContextDatabase: context, openCodeDatabase: openCode });
    assert.ok(parseDto(memoryProjectsSchema, JSON.stringify(result)));
    assert.deepEqual(result.projects, [
      { identity: OTHER, name: `git:${'b'.repeat(10)}…`, path: '' },
      { identity: 'dir:0123456789ab', name: 'member-folder', path: '/srv/member-folder' },
      { identity: GIT, name: 'named-by-folder', path: '/srv/named-by-folder' },
    ]);
    const unreadable = await readMemoryProjects({ magicContextDatabase: context, openCodeDatabase: path.join(root, 'none.db') });
    assert.deepEqual([unreadable.state, unreadable.projects], ['missing', null]);
  });
});

describe('dashboard memory mural', () => {
  const mural = (image: Buffer | string, memoryIds = '[1]', content = 'harmless') => store((db) => {
    memory(db, 1, { content, mural_cue: 'short cue', mural_cue_hash: sha(content), mural_cue_at: 1_789_999_999_000 });
    db.prepare('INSERT INTO mural_manifest VALUES (?, ?, ?, ?, ?, ?)').run(GIT, image, 1_790_000_000_000, memoryIds, 10, 20);
  });

  test('returns the PNG as bytes with its sizes', async () => {
    const result = await readMural(await mural(PNG), GIT);
    assert.ok(parseDto(muralSchema, JSON.stringify(result)));
    assert.deepEqual(result.mural, { renderedAt: '2026-09-21T14:13:20.000Z', tokenEstimate: 1521, width: 10, height: 20,
      byteLength: PNG.length, png: PNG.toString('base64'), withheld: null });
  });

  test('withholds anything that is not a bounded PNG without hidden credentials', async () => {
    const reason = async (file: Promise<string>) => { const { mural: found } = await readMural(await file, GIT); return [found.png, found.withheld]; };
    assert.deepEqual(await reason(mural('<svg onload="x()"></svg>')), [null, 'not_png']);
    assert.deepEqual(await reason(mural(Buffer.from('<html></html>'))), [null, 'not_png']);
    assert.deepEqual(await reason(mural(Buffer.concat([PNG, Buffer.alloc(4 * 1024 * 1024)]))), [null, 'too_large']);
    assert.deepEqual(await reason(mural(PNG, '[1]', `api_key=${SECRET}`)), [null, 'hidden_secret']);
    assert.deepEqual(await reason(mural(PNG, '[1,99]')), [null, 'unchecked']);
    assert.deepEqual(await reason(mural(PNG, 'broken')), [null, 'unchecked']);
  });

  test('withholds a picture whose cue text cannot be matched with the current memory', async () => {
    const reason = async (cue: Record<string, string | number | null>) => {
      const file = await store((db) => {
        memory(db, 1, { content: 'harmless', mural_cue: 'short cue', mural_cue_hash: sha('harmless'), mural_cue_at: 1_789_999_999_000, ...cue });
        db.prepare('INSERT INTO mural_manifest VALUES (?, ?, ?, ?, ?, ?)').run(GIT, PNG, 1_790_000_000_000, '[1]', 10, 20);
      });
      const found = (await readMural(file, GIT)).mural!;
      return [found.png === null, found.withheld];
    };
    assert.deepEqual(await reason({}), [false, null]);
    // The content changed after the cue was written, for example a credential was removed.
    assert.deepEqual(await reason({ mural_cue_hash: sha(`api_key=${SECRET}`) }), [true, 'unchecked']);
    // The cue is newer than the picture, so the picture shows an older cue.
    assert.deepEqual(await reason({ mural_cue_at: 1_790_000_000_001 }), [true, 'unchecked']);
    assert.deepEqual(await reason({ mural_cue: null, mural_cue_hash: null, mural_cue_at: null }), [true, 'unchecked']);
    assert.deepEqual(await reason({ mural_cue: '' }), [true, 'unchecked']);
    assert.deepEqual(await reason({ mural_cue_at: null }), [true, 'unchecked']);
    assert.deepEqual(await reason({ mural_cue: `uses api_key=${SECRET}` }), [true, 'hidden_secret']);
  });

  test('withholds a picture when the database has no cue columns', async () => {
    for (const column of ['mural_cue', 'mural_cue_hash', 'mural_cue_at']) {
      const file = await store((db) => {
        memory(db, 1, { content: 'harmless', mural_cue: 'short cue', mural_cue_hash: sha('harmless'), mural_cue_at: 1 });
        db.prepare('INSERT INTO mural_manifest VALUES (?, ?, ?, ?, ?, ?)').run(GIT, PNG, 1_790_000_000_000, '[1]', 10, 20);
        db.exec(`ALTER TABLE memories DROP COLUMN ${column}`);
      });
      const found = (await readMural(file, GIT)).mural!;
      assert.deepEqual([found.png, found.withheld], [null, 'unchecked'], column);
    }
  });

  test('tells a project without a mural from a database without murals', async () => {
    const file = await mural(PNG);
    const none = await readMural(file, OTHER);
    assert.deepEqual([none.state, none.mural], ['ready', null]);
    const unsupported = await readMural(await store(undefined, 'CREATE TABLE memories (id INTEGER)'), GIT);
    assert.deepEqual([unsupported.state, unsupported.mural], ['unsupported', null]);
  });
});

describe('dashboard memory routes', () => {
  const accepts = (route: string, key: string, value: string) => memoryRoutes[route].params[key](value);

  test('takes only fixed, checked parameters', () => {
    assert.deepEqual(Object.keys(memoryRoutes), ['/dashboard/memories', '/dashboard/memories/stats', '/dashboard/memories/projects', '/dashboard/memories/mural']);
    assert.deepEqual(Object.keys(memoryRoutes['/dashboard/memories'].params), ['project', 'workspace', 'status', 'category', 'search', 'offset']);
    assert.ok(accepts('/dashboard/memories', 'project', GIT));
    assert.equal(accepts('/dashboard/memories', 'project', '/etc/passwd'), false);
    assert.equal(accepts('/dashboard/memories', 'status', "active' OR 1=1"), false);
    assert.ok(accepts('/dashboard/memories', 'status', 'live') && accepts('/dashboard/memories', 'status', 'any'));
    assert.deepEqual(Object.keys(memoryRoutes['/dashboard/memories/stats'].params), ['project', 'workspace', 'status', 'search']);
    assert.equal(accepts('/dashboard/memories', 'category', 'x;--'), false);
    assert.equal(accepts('/dashboard/memories', 'search', 'x'.repeat(201)), false);
    assert.equal(accepts('/dashboard/memories', 'offset', '-1'), false);
    assert.equal(accepts('/dashboard/memories', 'workspace', '0'), false);
    assert.deepEqual(memoryRoutes['/dashboard/memories/mural'].required, ['project']);
  });

  test('hands the parameters to the reader', async () => {
    const paths = { magicContextDatabase: await basic() };
    const result = await memoryRoutes['/dashboard/memories'].read({ paths }, { project: GIT, status: 'permanent' });
    assert.deepEqual(ids(result), [2]);
  });
});

describe('answer size', () => {
  test('counts the bytes of the memories, as the host does', async () => {
    const file = await store((db) => {
      for (let n = 1; n <= 200; n += 1) memory(db, n, { content: WIDE.repeat(20_000) });
    });
    assertCutToHostLimit(await readMemories(file, {}));
  });
});

describe('memory search cost', () => {
  test('reads every memory once for a search and lets other work run while it hides credentials', async () => {
    const file = await store((db) => {
      for (let n = 1; n <= 350; n += 1) memory(db, n);
      db.exec("INSERT INTO memories_fts(memories_fts) VALUES ('rebuild')");
    });
    for (const search of ['zzqx', 'plain']) {
      const watch = watchStatements();
      const result = await readMemories(file, { search }).finally(watch.stop);
      assert.equal(result.memories!.length, search === 'plain' ? 200 : 0);
      const texts = watch.calls.filter((call) => /\bcontent\b/.test(call.sql) && !call.sql.includes(' IN ('));
      assert.equal(texts.length, 1, texts.map((call) => call.sql).join(' | '));
      const turns = watch.turns() - texts[0]!.turn;
      assert.ok(turns >= 4, `${turns} turns after the memories were read`);
    }
  });
});
