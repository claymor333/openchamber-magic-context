// Editing the settings: what the page reads before a change, and the writes of the config files.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, afterEach, describe, mock, test } from 'node:test';
import { parseDto } from '../dashboard-shared.js';
import { settingsSchema, type Settings } from '../dashboard-settings-shared.js';
import { readDreamer } from './dashboard-dreamer.js';
import { insert, removeRoots } from './dashboard-fixtures.js';
import { closeServices, createWriteStore, startService, userConfigOf, type Editing } from './dashboard-write-fixtures.js';

after(async () => { await removeRoots(); });
afterEach(async () => { await closeServices(); });

const change = (name: string, value: unknown) => ({ path: name.split('.'), value });
const removal = (name: string) => ({ path: name.split('.'), remove: true });
const read = (file: string) => fs.readFile(file, 'utf8');

/** A store with a user file, one project with a file of its own, and a service that edits them. */
const setup = async (user: string | null, project: string | null, editing: Editing = {}) => {
  const store = await createWriteStore();
  const userFile = userConfigOf(store);
  const directory = path.join(store.root, 'work');
  const projectFile = path.join(directory, '.cortexkit', 'magic-context.jsonc');
  await fs.mkdir(path.dirname(userFile), { recursive: true });
  await fs.mkdir(path.dirname(projectFile), { recursive: true });
  if (user !== null) await fs.writeFile(userFile, user);
  if (project !== null) await fs.writeFile(projectFile, project);
  const openCodeFile = path.join(store.root, '.local', 'share', 'opencode', 'opencode.db');
  await fs.mkdir(path.dirname(openCodeFile), { recursive: true });
  const openCode = new DatabaseSync(openCodeFile);
  openCode.exec(`CREATE TABLE project (id TEXT PRIMARY KEY, name TEXT, worktree TEXT);
    CREATE TABLE session_v2 (id TEXT PRIMARY KEY, project_id TEXT, parent_id TEXT, title TEXT, directory TEXT, time_updated INTEGER, time_archived INTEGER);`);
  insert(openCode, 'project', { id: 'p1', name: 'work', worktree: directory });
  insert(openCode, 'session_v2', { id: 'ses_work', project_id: 'p1', directory, time_updated: 1 });
  openCode.close();
  store.change((database) => { insert(database, 'session_projects', { session_id: 'ses_work', harness: 'opencode2', project_path: IDENTITY }); });
  const service = await startService(store, editing);
  const id = createHash('sha256').update(directory).digest('hex').slice(0, 16);

  const settings = async (query: string): Promise<Settings> => {
    const answer = await service.send('GET', `/dashboard/settings?${query}`);
    assert.equal(answer.status, 200);
    const parsed = parseDto(settingsSchema, JSON.stringify(answer.body));
    assert.ok(parsed, 'the answer has the shape of the page');
    return parsed;
  };
  const projectSettings = () => settings(`scope=project&id=${id}`);
  /** Saves with the token that a read gives now. */
  const save = async (scope: 'user' | 'project', changes: object[], token?: string) => {
    const at = scope === 'user' ? { scope } : { scope, id };
    const fresh = token ?? (await settings(scope === 'user' ? 'scope=user' : `scope=project&id=${id}`)).token;
    return (await service.write('config-save', { ...at, token: fresh, changes })).body as { done?: true; error?: string };
  };
  const revert = async () => (await service.write('config-revert', { id, token: (await projectSettings()).token })).body as { done?: true; error?: string };
  return { store, ...service, id, directory, userFile, projectFile, settings, projectSettings, save, revert };
};

const WEEKLY = '0 4 * * 0';
/** The identity of the project, as its own page names it. */
const IDENTITY = 'git:abcdef1';

describe('settings: what the page reads before a change', () => {
  test('gives the token, the listed settings of the file, and those that it inherits', async () => {
    const at = await setup('{ "enabled": true, "embedding": { "api_key": "sk-secret" }, "cache_ttl": { "default": "5m", "a/b": "1h" } }',
      '// mine\n{ "memory": { "enabled": false }, "dreamer": { "tasks": { "curate": { "schedule": "" } } } }');
    const data = await at.projectSettings();
    assert.equal(data.blocked, null);
    assert.ok(data.token);
    assert.deepEqual(data.values, [
      { path: ['memory', 'enabled'], value: false, hidden: false },
      { path: ['dreamer', 'tasks', 'curate', 'schedule'], value: '', hidden: false },
    ]);
    assert.deepEqual(data.inherited.map((entry) => [entry.path.join(' '), entry.value]),
      [['enabled', true], ['cache_ttl default', '5m'], ['cache_ttl a/b', '1h']]);
    assert.equal(data.dreamer.block, true);
    assert.equal(data.dreamer.disabled, false);
    assert.equal(data.dreamer.schedules.curate, '');
    assert.equal(data.dreamer.schedules.verify, '0 3 * * *');
    // verify has no entry, so Magic Context turns verify-broad off.
    assert.equal(data.dreamer.schedules['verify-broad'], '');
    assert.equal(JSON.stringify(data).includes('sk-secret'), false);
  });

  test('hides a value that holds a secret and gives no control over it', async () => {
    const at = await setup('{ "cache_ttl": { "default": "5m", "a/b": "password=Zq9fK2mXv7Lp4TrB8nWc3HsD6" } }', null);
    const data = await at.settings('scope=user');
    assert.deepEqual(data.values[1], { path: ['cache_ttl', 'a/b'], value: null, hidden: true });
    assert.equal(JSON.stringify(data).includes('Zq9fK2'), false);
  });

  test('names the settings that this file can change, so that the page draws the right controls', async () => {
    const at = await setup('{}', '{}');
    const user = (await at.settings('scope=user')).permitted;
    const project = (await at.projectSettings()).permitted;
    const named = (list: typeof user, key: string) => list.find((item) => item.key === key);
    assert.ok(named(user, 'language'));
    assert.equal(named(project, 'language'), undefined);
    assert.equal(named(user, 'embedding.endpoint'), undefined);
    assert.equal(named(user, 'dreamer.enabled'), undefined);
    assert.deepEqual(named(project, 'toast_duration_ms'),
      { key: 'toast_duration_ms', group: 'general', type: 'number', min: 0, max: 60_000, integer: false, values: null, map: null, fallback: 5000 });
  });

  test('says why a file cannot be changed, and gives no token', async () => {
    const broken = await setup('{ "enabled": ', null);
    assert.deepEqual([(await broken.settings('scope=user')).token, (await broken.settings('scope=user')).blocked], [null, 'unparsable']);
    // A project write also needs the user file, for the rules of the Dreamer.
    assert.equal((await broken.projectSettings()).blocked, 'unparsable');
    const linked = await setup('{}', null);
    await fs.symlink(linked.userFile, linked.projectFile);
    assert.equal((await linked.projectSettings()).blocked, 'link_refused');
  });

  test('refuses a query that names no setting file, and finds a project by its identity', async () => {
    const at = await setup('{}', '{}');
    for (const query of ['', 'scope=other', 'scope=project&id=xyz', 'scope=project&identity=%2Fetc', 'scope=user&path=%2Fetc']) {
      assert.equal((await at.send('GET', `/dashboard/settings?${query}`)).status, 400, query);
    }
    assert.equal((await at.settings('scope=project&id=0000000000000000')).state, 'missing');
    assert.equal((await at.settings(`scope=project&project=${IDENTITY}`)).id, at.id);
  });
  test('takes the token before the values, so that a change in between is refused', async () => {
    const at = await setup('{}', '{ "dreamer": { "tasks": { "curate": { "schedule": "" } } } }');
    // The file changes right after it was read for the first time.
    const open = fs.open;
    let changed = false;
    const opened = mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
      const handle = await open(...args);
      if (String(args[0]) === at.projectFile && !changed) {
        changed = true;
        const close = handle.close.bind(handle);
        handle.close = async () => {
          await close();
          await fs.writeFile(at.projectFile, '{ "dreamer": { "tasks": { "curate": { "schedule": "0 1 * * *" } } } }');
        };
      }
      return handle;
    });
    const data = await at.projectSettings();
    opened.mock.restore();
    assert.equal(changed, true);
    assert.deepEqual(await at.save('project', [change('dreamer.inject_docs', false)], data.token!), { error: 'changed' });
  });
});

describe('settings: Dreamer schedules (D1, D2)', () => {
  test('turns a task off with one value, and changes no other byte', async () => {
    const project = '// team\n{\n  "dreamer": {\n    "tasks": {\n      "verify": { "schedule": "0 3 * * *" }, // nightly\n      "verify-broad": { "schedule": "0 4 * * 0" }\n    }\n  }\n}\n';
    const at = await setup('{}', project);
    assert.deepEqual(await at.save('project', [change('dreamer.tasks.verify-broad.schedule', '')]), { done: true });
    assert.equal(await read(at.projectFile), project.replace('"0 4 * * 0" }', '"" }'));
    assert.equal((await at.projectSettings()).dreamer.schedules.verify, '0 3 * * *');
  });

  test('writes the schedule of verify-broad with the first task entry, so that it does not go off', async () => {
    const at = await setup('{ "dreamer": { "inject_docs": true } }', null);
    assert.deepEqual(await at.save('project', [change('dreamer.tasks.curate.schedule', '')]), { done: true });
    assert.equal(await read(at.projectFile),
      `{\n  "dreamer": {\n    "tasks": {\n      "curate": {\n        "schedule": ""\n      },\n      "verify-broad": {\n        "schedule": "${WEEKLY}"\n      }\n    }\n  }\n}\n`);
    assert.equal((await at.projectSettings()).dreamer.schedules['verify-broad'], WEEKLY);
  });

  test('keeps verify-broad on when the user turns verify off', async () => {
    const at = await setup('{ "dreamer": { "tasks": { "verify": { "schedule": "0 3 * * *" } } } }', null);
    assert.equal((await at.settings('scope=user')).dreamer.schedules['verify-broad'], WEEKLY);
    assert.deepEqual(await at.save('user', [change('dreamer.tasks.verify.schedule', '')]), { done: true });
    const data = await at.settings('scope=user');
    assert.deepEqual([data.dreamer.schedules.verify, data.dreamer.schedules['verify-broad']], ['', WEEKLY]);
  });

  test('writes a threshold together with the schedule in effect', async () => {
    const at = await setup('{}', null);
    assert.deepEqual(await at.save('user', [change('dreamer.tasks.promote-primers.promotion_threshold', 5)]), { done: true });
    const data = await at.settings('scope=user');
    assert.equal(data.dreamer.schedules['promote-primers'], '0 3 * * *');
    assert.equal(data.dreamer.schedules['verify-broad'], WEEKLY);
    assert.deepEqual(data.values.find((entry) => entry.path.join('.') === 'dreamer.tasks.promote-primers.schedule')?.value, '0 3 * * *');
  });

  test('keeps the empty block of a project when no other file has a dreamer block', async () => {
    const at = await setup('{}', '{\n  "dreamer": {\n    "inject_docs": false\n  }\n}\n');
    assert.equal((await at.projectSettings()).dreamer.inheritedBlock, false);
    assert.deepEqual(await at.save('project', [removal('dreamer.inject_docs')]), { done: true });
    assert.equal(await read(at.projectFile), '{\n  "dreamer": {\n  }\n}\n');
    const data = await at.projectSettings();
    assert.deepEqual([data.dreamer.block, data.dreamer.schedules.curate], [true, '0 4 * * 0']);
  });

  test('names the profile that is selected, with the models that it sets', async () => {
    const profiles = '"profiles": { "work": { "historian": { "opencode": { "model": "a/one" } } }, "other": {} }';
    const at = await setup(`{ "profile": "work", ${profiles} }`, '{}');
    const expected = { name: 'work', paths: [['historian', 'opencode', 'model']] };
    assert.deepEqual((await at.settings('scope=user')).profile, expected);
    assert.deepEqual((await at.projectSettings()).profile, expected);
    await fs.writeFile(at.projectFile, '{ "profile": "other" }');
    assert.deepEqual((await at.projectSettings()).profile, { name: 'other', paths: [] });
    assert.deepEqual((await at.settings('scope=user')).profile, expected);
    await fs.writeFile(at.userFile, `{ "profile": "gone", ${profiles} }`);
    assert.equal((await at.settings('scope=user')).profile, null);
  });

  test('drops the empty block of a project when the user file or its profile has one', async () => {
    for (const user of ['{ "dreamer": {} }', '{ "profile": "p", "profiles": { "p": { "dreamer": {} } } }']) {
      const at = await setup(user, '{\n  "dreamer": {\n    "inject_docs": false\n  }\n}\n');
      assert.equal((await at.projectSettings()).dreamer.inheritedBlock, true, user);
      assert.deepEqual(await at.save('project', [removal('dreamer.inject_docs')]), { done: true });
      assert.equal(await read(at.projectFile), '{\n}\n', user);
    }
  });

  test('knows no profile while one of the profiles is not valid, as Magic Context does', async () => {
    // Each case was also loaded with Magic Context 0.49.167.
    const cases: Array<[boolean, string]> = [
      [true, '"other": {}'],
      [true, '"other": { "dreamer": { "omp": { "thinking_level": "auto" } } }'],
      [true, '"other": { "historian": { "opencode": { "fallback_models": [{ "model": "a/b", "variant": "high" }] } } }'],
      [false, '"other": { "memory": {} }'],
      [false, '"other": { "dreamer": { "claude": {} } }'],
      [false, '"other": { "dreamer": { "opencode": { "tasks": {} } } }'],
      [false, '"other": { "dreamer": { "opencode": { "thinking_level": "low" } } }'],
      [false, '"other": { "dreamer": { "pi": { "thinking_level": "auto" } } }'],
      [false, '"other": { "historian": { "opencode": { "model": 1 } } }'],
      [false, '"other": { "historian": { "opencode": { "fallback_models": [{ "model": "a/b", "thinking_level": "low" }] } } }'],
      [false, '" ": {}'],
      [false, '"other": null'],
    ];
    for (const [valid, other] of cases) {
      const at = await setup(`{ "profile": "p", "profiles": { "p": { "dreamer": {} }, ${other} } }`, '{ "dreamer": { "inject_docs": false } }');
      const { profile, dreamer } = await at.projectSettings();
      assert.equal(profile?.name, valid ? 'p' : undefined, other);
      assert.equal(dreamer.inheritedBlock, valid, other);
    }
  });

  test('refuses the removal of a schedule', async () => {
    const at = await setup('{ "dreamer": { "tasks": { "verify": { "schedule": "" } } } }', null);
    const before = await read(at.userFile);
    assert.deepEqual(await at.save('user', [removal('dreamer.tasks.verify.schedule')]), { error: 'not-allowed' });
    assert.equal(await read(at.userFile), before);
  });

  test('refuses task changes while either file has old Dreamer keys', async () => {
    const cases: Array<[string, string]> = [
      ['{ "dreamer": { "schedule": "02:00-06:00" } }', '{}'],
      ['{}', '{ "dreamer": { "tasks": ["verify"] } }'],
      ['{}', '{ "dreamer": { "user_memories": { "enabled": true } } }'],
      ['{ "dreamer": { "tasks": { "consolidate": { "schedule": "0 1 * * *" } } } }', '{}'],
      ['{ "experimental": { "user_memories": { "enabled": true } } }', '{}'],
    ];
    for (const [user, project] of cases) {
      const at = await setup(user, project);
      const { dreamer } = await at.projectSettings();
      assert.equal(dreamer.oldKeys, true, user + project);
      assert.equal(dreamer.oldKeysFile, user === '{}' ? at.projectFile : at.userFile, user + project);
      assert.deepEqual(await at.save('project', [change('dreamer.tasks.curate.schedule', '')]), { error: 'not-allowed' }, user + project);
      assert.equal(await read(at.projectFile), project);
    }
  });

  // The loader of 0.49.167 turns `verify` off in such a project when the user file gets its first task.
  test('refuses the first task entry of the user file while it would change a project with old keys', async () => {
    for (const project of [
      '{ "dreamer": { "schedule": "02:00-06:00" } }', '{ "dreamer": { "user_memories": { "enabled": true } } }',
      '{ "dreamer": { "pin_key_files": { "enabled": true } } }', '{ "dreamer": { "task_timeout_minutes": 5 } }',
      '{ "dreamer": { "max_runtime_minutes": 5 } }', '{ "experimental": { "user_memories": { "enabled": true } } }',
      '{ "experimental": { "pin_key_files": { "enabled": true } } }',
    ]) {
      const at = await setup('{}', project);
      // The notice of the user page names the project file that keeps its tasks read-only.
      assert.equal((await at.settings('scope=user')).dreamer.oldKeysFile, at.projectFile, project);
      assert.deepEqual(await at.save('user', [change('dreamer.tasks.curate.schedule', '')]), { error: 'not-allowed' }, project);
      assert.equal(await read(at.userFile), '{}');
    }
  });

  // There the first task of the user file changes nothing that it would not change without the old keys.
  test('lets the user file take a task while only the project itself cannot', async () => {
    for (const project of [
      '{ "dreamer": { "tasks": ["verify"] } }', '{ "dreamer": { "tasks": { "consolidate": { "schedule": "0 1 * * *" } } } }',
      '{ "dreamer": { "schedule": "02:00-06:00", "tasks": { "curate": { "schedule": "0 1 * * *" } } } }',
    ]) {
      const at = await setup('{}', project);
      assert.equal((await at.settings('scope=user')).dreamer.oldKeys, false, project);
      assert.equal((await at.projectSettings()).dreamer.oldKeysFile, at.projectFile, project);
      assert.deepEqual(await at.save('project', [change('dreamer.tasks.curate.schedule', '')]), { error: 'not-allowed' }, project);
      assert.deepEqual(await at.save('user', [change('dreamer.tasks.curate.schedule', '')]), { done: true }, project);
      assert.equal(await read(at.projectFile), project);
    }
  });

  test('keeps the schedules in effect when a removal takes the last value of a task entry', async () => {
    const at = await setup('{}', '{ "dreamer": { "tasks": { "promote-primers": { "promotion_threshold": 3 } } } }');
    const threshold = 'dreamer.tasks.promote-primers.promotion_threshold';
    assert.deepEqual(await at.save('project', [removal(threshold)]), { done: true });
    // The entry had no schedule, so the task was off, and verify-broad with it.
    assert.deepEqual(JSON.parse(await read(at.projectFile)).dreamer.tasks,
      { 'promote-primers': { schedule: '' }, 'verify-broad': { schedule: '' } });
  });

  test('removes a threshold beside a schedule and changes no task', async () => {
    const at = await setup('{ "dreamer": { "tasks": { "verify": { "schedule": "0 3 * * *" }, "promote-primers": { "schedule": "0 1 * * *", "promotion_threshold": 3 } } } }', null);
    assert.deepEqual(await at.save('user', [removal('dreamer.tasks.promote-primers.promotion_threshold')]), { done: true });
    assert.deepEqual(JSON.parse(await read(at.userFile)).dreamer.tasks, {
      verify: { schedule: '0 3 * * *' }, 'promote-primers': { schedule: '0 1 * * *' }, 'verify-broad': { schedule: '0 4 * * 0' },
    });
  });

  test('removes the legacy switch together with a change of dreamer.disable', async () => {
    const at = await setup('{ "dreamer": { "enabled": false } }', null);
    const data = await at.projectSettings();
    assert.deepEqual([data.dreamer.disabled, data.dreamer.legacyOff], [true, 'user']);
    assert.equal((await at.settings('scope=user')).dreamer.legacyOff, 'own');
    assert.deepEqual(await at.save('user', [change('dreamer.disable', false)]), { done: true });
    assert.equal((await read(at.userFile)).includes('enabled'), false);
    assert.equal((await at.settings('scope=user')).dreamer.disabled, false);
  });

  test('names the file whose old switch keeps the Dreamer of a project off', async () => {
    const legacy = async (user: string, project: string) => {
      const data = await (await setup(user, project)).projectSettings();
      return [data.dreamer.disabled, data.dreamer.legacyOff];
    };
    assert.deepEqual(await legacy('{}', '{ "dreamer": { "enabled": false } }'), [true, 'own']);
    assert.deepEqual(await legacy('{ "dreamer": { "enabled": false } }', '{ "dreamer": { "enabled": false } }'), [true, 'user']);
    // The project's own switch wins over the user's, as Magic Context merges the files before it reads them.
    assert.deepEqual(await legacy('{ "dreamer": { "enabled": false } }', '{ "dreamer": { "enabled": true } }'), [false, null]);
  });

  test('refuses an old version token and a second click with the same one, and changes no byte', async () => {
    const at = await setup('{}', '{ "dreamer": { "tasks": {} } }');
    const old = (await at.projectSettings()).token!;
    assert.deepEqual(await at.save('project', [change('dreamer.tasks.curate.schedule', '')], old), { done: true });
    const written = await read(at.projectFile);
    assert.deepEqual(await at.save('project', [change('dreamer.tasks.curate.schedule', '0 1 * * *')], old), { error: 'changed' });
    assert.equal(await read(at.projectFile), written);
  });

  test('keeps a backup, and refuses a key that is not listed for this stage or a value outside its range', async () => {
    const at = await setup('{}', '{ "enabled": true }');
    for (const changes of [[change('embedding.api_key', 'x')], [change('dreamer.tasks.curate.schedule', 'every night')],
      [change('dreamer.tasks.curate.schedule', ''), change('__proto__.polluted', true)]]) {
      assert.deepEqual(await at.save('project', changes), { error: 'not-allowed' });
    }
    assert.equal(await read(at.projectFile), '{ "enabled": true }');
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    assert.deepEqual(await at.save('project', [change('dreamer.tasks.curate.schedule', '')]), { done: true });
    const [backup] = await fs.readdir(path.join(at.store.data, 'config-backups'));
    assert.equal(await read(path.join(at.store.data, 'config-backups', backup!)), '{ "enabled": true }');
  });

  test('takes a model, and refuses a Historian model in a project, an address, and a token', async () => {
    const at = await setup('{}', '{}');
    for (const changes of [[change('historian.opencode.model', 'a/b')], [change('dreamer.opencode.model', 'https://example.invalid/m')],
      [change('dreamer.opencode.model', '{env:MODEL}/x')], [change('dreamer.opencode.fallback_models', ['a/b', '{file:/etc/passwd}/x'])],
      [change('embedding.model', 'a/b')]]) {
      assert.deepEqual(await at.save('project', changes), { error: 'not-allowed' });
    }
    assert.equal(await read(at.projectFile), '{}');
    assert.deepEqual(await at.save('project', [change('dreamer.pi.tasks.verify.model', 'a/b'), change('dreamer.pi.thinking_level', 'low')]), { done: true });
    assert.deepEqual(await at.save('user', [change('historian.opencode.model', 'a/b'), change('historian.opencode.fallback_models', ['c/d'])]), { done: true });
    const list = (await at.projectSettings()).permitted;
    assert.equal(list.find((item) => item.key === 'historian.opencode.model'), undefined);
    assert.deepEqual(list.find((item) => item.key === 'dreamer.pi.thinking_level')!.values, ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
  });

  test('writes nothing while editing is off', async () => {
    const at = await setup('{}', '{}', { readSettings: async () => ({}) });
    assert.deepEqual(await at.save('project', [change('dreamer.tasks.curate.schedule', '')]), { error: 'editing-off' });
    assert.equal(await read(at.projectFile), '{}');
  });
});

describe('settings: return to the inherited values (D3)', () => {
  test('removes the listed Dreamer settings and keeps the other keys and comments', async () => {
    const project = '// team\n{\n  "enabled": true,\n  "dreamer": {\n    "disable": false, // ours\n    "inject_docs": true,\n    "tasks": {\n      "curate": { "schedule": "" }\n    }\n  }\n}\n';
    const at = await setup('{ "dreamer": { "tasks": { "curate": { "schedule": "0 1 * * *" } } } }', project);
    assert.deepEqual(await at.revert(), { done: true });
    const left = await read(at.projectFile);
    for (const kept of ['// team', '// ours', '"enabled": true']) assert.ok(left.includes(kept), kept);
    for (const gone of ['disable', 'inject_docs', 'curate']) assert.equal(left.includes(gone), false, gone);
    const data = await at.projectSettings();
    assert.deepEqual(data.values.map((entry) => entry.path.join('.')), ['enabled']);
    assert.equal(data.dreamer.schedules.curate, '0 1 * * *');
  });

  test('writes the inherited schedule for an entry that keeps a hand-written key', async () => {
    const at = await setup('{ "dreamer": {} }', '{ "dreamer": { "tasks": { "curate": { "schedule": "", "token_budget": 5 } } } }');
    assert.deepEqual(await at.revert(), { done: true });
    const data = await at.projectSettings();
    assert.equal(data.dreamer.schedules.curate, '0 4 * * 0');
    assert.equal(data.dreamer.schedules['verify-broad'], WEEKLY);
  });

  test('refuses an old version token also when nothing is left to remove', async () => {
    const at = await setup('{}', '{ "dreamer": { "inject_docs": false } }');
    const token = (await at.projectSettings()).token!;
    await fs.writeFile(at.projectFile, '{}');
    assert.deepEqual((await at.write('config-revert', { id: at.id, token })).body, { error: 'changed' });
  });

  test('says unchanged when the project sets no Dreamer setting', async () => {
    const at = await setup('{}', '{ "enabled": true }');
    assert.deepEqual(await at.revert(), { done: true });
    assert.equal(await read(at.projectFile), '{ "enabled": true }');
  });
});

describe('settings: the tasks that the Dreamer view shows', () => {
  test('give verify-broad as off when the tasks have no verify, as Magic Context reads them', async () => {
    const at = await setup('{}', '{ "dreamer": { "tasks": { "curate": { "schedule": "" } } } }');
    at.store.change((database) => {
      database.exec('CREATE TABLE task_schedule_state (project_path TEXT, task TEXT, schedule TEXT, last_run_at INTEGER, next_due_at INTEGER, last_status TEXT, last_error TEXT, retry_count INTEGER)');
      insert(database, 'task_schedule_state', { project_path: IDENTITY, task: 'curate', schedule: '' });
    });
    const view = await readDreamer({ magicContextDatabase: at.store.file, openCodeDatabase: path.join(at.store.root, '.local', 'share', 'opencode', 'opencode.db'), magicContextUserConfig: at.userFile }, { project: IDENTITY });
    assert.equal(view.projects?.[0]?.tasks.find((task) => task.task === 'verify-broad')?.schedule, '');
  });
});
