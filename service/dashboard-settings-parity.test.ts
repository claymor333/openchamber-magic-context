// The bytes of the config files after each kind of settings write, against dashboard v0.21.7.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, afterEach, describe, mock, test } from 'node:test';
import { parseDto } from '../dashboard-shared.js';
import { settingsSchema, type Settings } from '../dashboard-settings-shared.js';
import { insert, removeRoots } from './dashboard-fixtures.js';
import { closeServices, createWriteStore, startService, userConfigOf, type Editing } from './dashboard-write-fixtures.js';

after(async () => { await removeRoots(); });
afterEach(async () => { await closeServices(); });

const change = (name: string, value: unknown) => ({ path: name.split('.'), value });
const removal = (name: string) => ({ path: name.split('.'), remove: true });
const read = (file: string) => fs.readFile(file, 'utf8');

/** The identity of the project, as its own page names it. */
const IDENTITY = 'git:abcdef1';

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

const file = (...lines: string[]) => `${lines.join('\n')}\n`;
const PROJECT_FILE = file('// Project settings', '{', '  "cache_ttl": "5m", // keep', '  "dreamer": {', '    "tasks": {', '      "verify": {', '        "schedule": "0 3 * * *"', '      },', '      "verify-broad": {', '        "schedule": "0 4 * * 0" // weekly', '      }', '    }', '  }', '}');
/** The same settings with no comment inside the Dreamer block. */
const PLAIN_PROJECT_FILE = PROJECT_FILE.replace(' // weekly', '');
const USER_FILE = file('{', '  // My settings', '  "enabled": true,', '  "cache_ttl": "5m",', '  "history_budget_percentage": 0.15,', '  "historian": {', '    "opencode": {', '      "model": "openai/gpt-5",', '      "fallback_models": ["openai/gpt-5-mini"]', '    }', '  }', '}');

// What the save functions of dashboard v0.21.7 (`src/lib/jsonc.ts`, comment-json 5 and jsonc-parser 3.3.1)
// write for the same action on the same file. Recorded from a run of those functions.
const THEIRS = {
  switchOff: file('// Project settings', '{', '  "cache_ttl": "5m", // keep', '  "dreamer": {', '    "tasks": {', '      "verify": {', '        "schedule": ""', '      },', '      "verify-broad": {', '        "schedule": "0 4 * * 0"', '      }', '    }', '  }', '}'),
  schedule: file('// Project settings', '{', '  "cache_ttl": "5m", // keep', '  "dreamer": {', '    "tasks": {', '      "verify": {', '        "schedule": "0 3 * * *"', '      },', '      "verify-broad": {', '        "schedule": "0 4 * * 0"', '      },', '      "curate": {', '        "schedule": "0 5 * * *"', '      }', '    }', '  }', '}'),
  revert: file('// Project settings', '{', '  "cache_ttl": "5m" // keep', '}'),
  change: file('{', '  // My settings', '  "enabled": false,', '  "cache_ttl": "5m",', '  "history_budget_percentage": 0.2,', '  "historian": {', '    "opencode": {', '      "model": "openai/gpt-5",', '      "fallback_models": ["openai/gpt-5-mini"]', '    }', '  }', '}'),
  add: file('{', '  // My settings', '  "enabled": true,', '  "cache_ttl": "5m",', '  "history_budget_percentage": 0.15,', '  "historian": {', '    "opencode": {', '      "model": "openai/gpt-5",', '      "fallback_models": ["openai/gpt-5-mini"]', '    }', '  },', '  "temporal_awareness": false', '}'),
  remove: file('{', '  // My settings', '  "enabled": true,', '  "cache_ttl": "5m",', '  "historian": {', '    "opencode": {', '      "model": "openai/gpt-5",', '      "fallback_models": ["openai/gpt-5-mini"]', '    }', '  }', '}'),
  model: file('{', '  // My settings', '  "enabled": true,', '  "cache_ttl": "5m",', '  "history_budget_percentage": 0.15,', '  "historian": {', '    "opencode": {', '      "model": "openai/gpt-5",', '      "fallback_models": ["openai/gpt-5-mini"]', '    }', '  },', '  "dreamer": {"opencode":{"model":"openai/gpt-5-mini"}}', '}'),
  fallback: file('{', '  // My settings', '  "enabled": true,', '  "cache_ttl": "5m",', '  "history_budget_percentage": 0.15,', '  "historian": {', '    "opencode": {', '      "model": "openai/gpt-5",', '      "fallback_models": ["openai/gpt-5-mini","openai/gpt-5-nano"]', '    }', '  }', '}'),
};

describe('settings: the written files against dashboard v0.21.7', () => {
  test('turns a task off with the same bytes', async () => {
    const at = await setup(null, PLAIN_PROJECT_FILE);
    assert.deepEqual(await at.save('project', [change('dreamer.tasks.verify.schedule', '')]), { done: true });
    assert.equal(await read(at.projectFile), THEIRS.switchOff);
  });
  test('adds a task schedule with the same bytes', async () => {
    const at = await setup(null, PLAIN_PROJECT_FILE);
    assert.deepEqual(await at.save('project', [change('dreamer.tasks.curate.schedule', '0 5 * * *')]), { done: true });
    assert.equal(await read(at.projectFile), THEIRS.schedule);
  });
  test('returns to the inherited values with the same bytes', async () => {
    const at = await setup(null, PLAIN_PROJECT_FILE);
    assert.deepEqual(await at.revert(), { done: true });
    assert.equal(await read(at.projectFile), THEIRS.revert);
  });
  test('changes two general settings with the same bytes', async () => {
    const at = await setup(USER_FILE, null);
    assert.deepEqual(await at.save('user', [change('enabled', false), change('history_budget_percentage', 0.2)]), { done: true });
    assert.equal(await read(at.userFile), THEIRS.change);
  });
  test('adds a general setting with the same bytes', async () => {
    const at = await setup(USER_FILE, null);
    assert.deepEqual(await at.save('user', [change('temporal_awareness', false)]), { done: true });
    assert.equal(await read(at.userFile), THEIRS.add);
  });
  test('removes a general setting with the same bytes', async () => {
    const at = await setup(USER_FILE, null);
    assert.deepEqual(await at.save('user', [removal('history_budget_percentage')]), { done: true });
    assert.equal(await read(at.userFile), THEIRS.remove);
  });
  test('changes a list of fallback models with the same bytes', async () => {
    const at = await setup(USER_FILE, null);
    assert.deepEqual(await at.save('user', [change('historian.opencode.fallback_models', ['openai/gpt-5-mini', 'openai/gpt-5-nano'])]), { done: true });
    assert.equal(await read(at.userFile), THEIRS.fallback);
  });
  // The documented differences.
  test('keeps a comment in a task entry, which v0.21.7 drops when it writes a schedule', async () => {
    const at = await setup(null, PROJECT_FILE);
    assert.deepEqual(await at.save('project', [change('dreamer.tasks.verify.schedule', '')]), { done: true });
    assert.equal(await read(at.projectFile), THEIRS.switchOff.replace('"0 4 * * 0"\n', '"0 4 * * 0" // weekly\n'));
  });
  test('lays out a new block over lines, where v0.21.7 writes it on one line', async () => {
    const at = await setup(USER_FILE, null);
    assert.deepEqual(await at.save('user', [change('dreamer.opencode.model', 'openai/gpt-5-mini')]), { done: true });
    assert.equal(await read(at.userFile), THEIRS.model.replace('"dreamer": {"opencode":{"model":"openai/gpt-5-mini"}}',
      '"dreamer": {\n    "opencode": {\n      "model": "openai/gpt-5-mini"\n    }\n  }'));
  });
  test('keeps a task entry that holds a comment on return to inherited, which v0.21.7 deletes', async () => {
    const at = await setup(null, PROJECT_FILE);
    assert.deepEqual(await at.revert(), { done: true });
    assert.equal(await read(at.projectFile), file('// Project settings', '{', '  "cache_ttl": "5m", // keep', '  "dreamer": {', '    "tasks": {',
      '      "verify-broad": {', '        "schedule": "0 4 * * 0" // weekly', '      }', '    }', '  }', '}'));
  });
});
