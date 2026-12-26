import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, test } from 'node:test';
import { configToken, writeConfig, type ConfigChange, type ConfigTarget, type WriteHooks } from './config-writer.js';
import { removeRoots, temporaryRoot } from './dashboard-fixtures.js';

afterEach(async () => { await removeRoots(); });

const set = (name: string, value: unknown): ConfigChange => ({ path: name.split('.'), value });
const remove = (name: string): ConfigChange => ({ path: name.split('.'), remove: true });
const exists = (file: string) => fs.lstat(file).then(() => true, () => false);
const read = (file: string) => fs.readFile(file, 'utf8');
const mode = async (file: string) => (await fs.stat(file)).mode & 0o777;

type Stage = { root: string; folder: string; file: string; backupDir: string; target: ConfigTarget; home: string; project: string };

const stage = async (scope: 'user' | 'project', content: string | Buffer | null, name = 'magic-context.jsonc'): Promise<Stage> => {
  const root = await temporaryRoot();
  const home = path.join(root, 'home');
  const project = path.join(root, 'project');
  await fs.mkdir(home);
  await fs.mkdir(project);
  const folder = scope === 'user' ? path.join(home, '.config', 'cortexkit') : path.join(project, '.cortexkit');
  const file = path.join(folder, name);
  if (content !== null) {
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(file, content);
  }
  const target: ConfigTarget = scope === 'user'
    ? { scope, path: path.join(folder, 'magic-context.jsonc'), home }
    : { scope, directory: project };
  return { root, folder, file, backupDir: path.join(root, 'data', 'config-backups'), target, home, project };
};

const token = async (target: ConfigTarget): Promise<string> => {
  const result = await configToken(target);
  assert.equal(result.code, 'ok');
  return (result as { token: string }).token;
};

const write = async (at: Stage, changes: ConfigChange[], hooks?: WriteHooks) => {
  const result = await writeConfig({ target: at.target, token: await token(at.target), changes, backupDir: at.backupDir }, hooks);
  assert.deepEqual(Object.keys(result), ['code']);
  return result.code;
};

const backups = async (at: Stage): Promise<string[]> => {
  const names = await fs.readdir(at.backupDir).catch(() => [] as string[]);
  return Promise.all(names.sort().map((name) => read(path.join(at.backupDir, name))));
};

/** A refusal leaves the folder and the bytes of every file in it as they were. */
const refused = async (at: Stage, code: string, run: () => Promise<string>) => {
  const snapshot = async () => {
    const names = await fs.readdir(at.folder).catch(() => [] as string[]);
    return Promise.all(names.sort().map(async (name) => {
      const file = path.join(at.folder, name);
      const info = await fs.lstat(file);
      return [name, info.isFile() ? (await fs.readFile(file)).toString('base64') : 'other'];
    }));
  };
  const before = await snapshot();
  assert.equal(await run(), code);
  assert.deepEqual(await snapshot(), before);
  assert.deepEqual(await backups(at), []);
};

const COMMENTS = `// head
/* block */ {
  // above enabled
  "enabled" /* key */ : /* colon */ true /* value */, // after comma
  "memory": { // open nested
    "injection_budget_tokens": 4000 // budget
    // before close
  },
  "unlisted": { "a": [1, /* in list */ 2],   "b" :3 },
} // tail
`;

describe('config writer: what it changes', () => {
  test('changes only the given values, and keeps a comment in every position', async () => {
    const at = await stage('user', COMMENTS);
    assert.equal(await write(at, [set('enabled', false), set('memory.injection_budget_tokens', 5000), set('memory.enabled', false),
      set('keep_subagents', true)]), 'written');
    assert.equal(await read(at.file), `// head
/* block */ {
  // above enabled
  "enabled" /* key */ : /* colon */ false /* value */, // after comma
  "memory": { // open nested
    "injection_budget_tokens": 5000, // budget
    // before close
    "enabled": false
  },
  "unlisted": { "a": [1, /* in list */ 2],   "b" :3 },
  "keep_subagents": true,
} // tail
`);
    assert.deepEqual(await backups(at), [COMMENTS]);
  });

  test('keeps CRLF line ends, tabs, a byte order mark, and a missing last line end', async () => {
    const at = await stage('user', '\uFEFF{\r\n\t"enabled": true,\r\n\t"cache_ttl": "5m"\r\n}');
    assert.equal(await write(at, [set('enabled', false), set('memory.auto_search.enabled', false), set('cache_ttl', { default: '1h', 'a/b': 'never' })]), 'written');
    assert.equal(await read(at.file), '\uFEFF{\r\n\t"enabled": false,\r\n\t"cache_ttl": {\r\n\t\t"default": "1h",\r\n\t\t"a/b": "never"\r\n\t},'
      + '\r\n\t"memory": {\r\n\t\t"auto_search": {\r\n\t\t\t"enabled": false\r\n\t\t}\r\n\t}\r\n}');
  });

  test('adds to objects written on one line and to empty objects', async () => {
    const at = await stage('user', '{ "memory": { "enabled": true }, "mural": {}, "sqlite": {\n    // none yet\n  } }\n');
    assert.equal(await write(at, [set('memory.auto_promote', false), set('mural.enabled', true), set('sqlite.cache_size_mb', 128),
      set('historian.opencode.fallback_models', ['a/b', 'c/d'])]), 'written');
    assert.equal(await read(at.file), '{ "memory": { "enabled": true, "auto_promote": false }, "mural": { "enabled": true }, "sqlite": {\n'
      + '    // none yet\n    "cache_size_mb": 128\n  }, "historian": {"opencode":{"fallback_models":["a/b","c/d"]}} }\n');
  });

  test('changes, adds, and removes the entry of one model, and collapses a map to one value', async () => {
    const at = await stage('user', '{\n  "cache_ttl": {\n    "default": "5m", // base\n    "openai/gpt-5.5": "1h"\n  },\n  "execute_threshold_percentage": {"default": 65, "a/b": 30}\n}\n');
    assert.equal(await write(at, [set('cache_ttl.default', '30s'), { path: ['cache_ttl', 'openai/gpt-5.5'], remove: true }, set('cache_ttl.a/*', 'never'),
      set('execute_threshold_percentage', 70)]), 'written');
    assert.equal(await read(at.file), '{\n  "cache_ttl": {\n    "default": "30s", // base\n    "a/*": "never"\n  },\n  "execute_threshold_percentage": 70\n}\n');
  });

  test('replaces a model entry object and a list with the new value', async () => {
    const at = await stage('project', '{"dreamer": {"opencode": {"model": {"model": "a/b", "variant": "high"}, "fallback_models": [\n  "c/d"\n]}}}\n');
    assert.equal(await write(at, [set('dreamer.opencode.model', 'e/f'), set('dreamer.opencode.fallback_models', ['g/h'])]), 'written');
    assert.equal(await read(at.file), '{"dreamer": {"opencode": {"model": "e/f", "fallback_models": ["g/h"]}}}\n');
  });

  test('writes nothing and makes no backup when the file already says it', async () => {
    const at = await stage('user', '{"enabled": true, "cache_ttl": {"default": "5m"}}\n');
    await fs.chmod(at.file, 0o644);
    assert.equal(await write(at, [set('enabled', true), set('cache_ttl.default', '5m'), remove('language'), remove('memory.enabled')]), 'unchanged');
    assert.equal(await mode(at.file), 0o644);
    assert.deepEqual(await backups(at), []);
  });
});

describe('config writer: removal', () => {
  test('removes a setting with its comma and line, and keeps every comment', async () => {
    const at = await stage('user', `{
  // about a
  "keep_subagents": true, // why
  "language": "de",
  "memory": { "enabled": true, "auto_promote": false },
  "cache_ttl": {
    "default": "5m",
    "a/b": "1h" // long
  },
  "toast_duration_ms": 100
}
`);
    assert.equal(await write(at, [remove('keep_subagents'), remove('language'), remove('memory.enabled'), remove('cache_ttl.a/b'),
      remove('toast_duration_ms')]), 'written');
    assert.equal(await read(at.file), `{
  // about a
   // why
  "memory": { "auto_promote": false },
  "cache_ttl": {
    "default": "5m"
     // long
  }
}
`);
  });

  test('keeps a comment between the key, the value, and the comma of a removed setting', async () => {
    const at = await stage('user', '{\n  "language" /* one */ : /* two */ "de" /* three */, // four\n  "enabled": true,\n'
      + '  "mural": { "enabled" /* five */: true /* six */, "x": 1 },\n  "sqlite": { "cache_size_mb": 3, "mmap_size_mb" : // seven\n    4 }\n}\n');
    assert.equal(await write(at, [remove('language'), remove('mural.enabled'), remove('sqlite.mmap_size_mb')]), 'written');
    assert.equal(await read(at.file), '{\n  /* one */ /* two */ /* three */ // four\n  "enabled": true,\n'
      + '  "mural": { /* five */ /* six */ "x": 1 },\n  "sqlite": { "cache_size_mb": 3 // seven\n   }\n}\n');
  });

  test('keeps an empty dreamer object in the user file, because the Dreamer runs only with that block', async () => {
    const cases = [
      ['{\n  "dreamer": {\n    "opencode": {\n      "model": "a/b"\n    }\n  }\n}\n', 'dreamer.opencode.model', '{\n  "dreamer": {\n  }\n}\n'],
      ['{"enabled": true, "dreamer": {"disable": false}}\n', 'dreamer.disable', '{"enabled": true, "dreamer": {}}\n'],
      ['{"dreamer": {"tasks": {"verify": {"schedule": "0 3 * * *"}}}}\n', 'dreamer.tasks.verify.schedule', '{"dreamer": {}}\n'],
    ] as const;
    for (const [before, name, after] of cases) {
      const at = await stage('user', before);
      assert.equal(await write(at, [remove(name)]), 'written');
      assert.equal(await read(at.file), after, name);
    }
  });

  test('removes an empty dreamer object from a project file', async () => {
    const at = await stage('project', '{"enabled": true, "dreamer": {"disable": false}}\n');
    assert.equal(await write(at, [remove('dreamer.disable')]), 'written');
    assert.equal(await read(at.file), '{"enabled": true}\n');
  });

  test('removes the objects that it empties, but none that still holds a comment', async () => {
    const at = await stage('user', '{\n  "enabled": true,\n  "memory": {\n    "auto_search": {\n      "enabled": true\n    }\n  },\n'
      + '  "mural": { /* mine */ "enabled": true },\n  "sqlite": { "cache_size_mb": 3, "mmap_size_mb": 4 }\n}\n');
    assert.equal(await write(at, [remove('memory.auto_search.enabled'), remove('mural.enabled'), remove('sqlite.mmap_size_mb')]), 'written');
    assert.equal(await read(at.file), '{\n  "enabled": true,\n  "mural": { /* mine */ },\n  "sqlite": { "cache_size_mb": 3 }\n}\n');
  });

  test('removes the legacy Dreamer switch only together with a change of dreamer.disable', async () => {
    const source = '{\n  "dreamer": {\n    "enabled": false,\n    "inject_docs": true\n  }\n}\n';
    const at = await stage('project', source);
    await refused(at, 'key_refused', () => write(at, [remove('dreamer.enabled')]));
    await refused(at, 'value_refused', () => write(at, [set('dreamer.enabled', true), set('dreamer.disable', false)]));
    assert.equal(await write(at, [remove('dreamer.enabled'), set('dreamer.disable', false)]), 'written');
    assert.equal(await read(at.file), '{\n  "dreamer": {\n    "inject_docs": true,\n    "disable": false\n  }\n}\n');
  });
});

describe('config writer: which file', () => {
  test('writes the .jsonc file and leaves a .json file beside it', async () => {
    const at = await stage('user', '{"enabled": true}\n');
    const other = path.join(at.folder, 'magic-context.json');
    await fs.writeFile(other, '{"enabled": true}\n');
    assert.equal(await write(at, [set('enabled', false)]), 'written');
    assert.deepEqual([await read(at.file), await read(other)], ['{"enabled": false}\n', '{"enabled": true}\n']);
  });

  for (const scope of ['user', 'project'] as const) {
    test(`writes a ${scope} .json file when there is no .jsonc file`, async () => {
      const at = await stage(scope, '{"enabled": true}\n', 'magic-context.json');
      assert.equal(await write(at, [set('enabled', false)]), 'written');
      assert.deepEqual(await fs.readdir(at.folder), ['magic-context.json']);
      assert.equal(await read(at.file), '{"enabled": false}\n');
    });

    test(`creates a ${scope} .jsonc file and its folder when there is none, readable by the user only`, async () => {
      const at = await stage(scope, null);
      assert.equal(await write(at, [set('enabled', false), set('memory.auto_search.enabled', false)]), 'written');
      assert.equal(await read(at.file), '{\n  "enabled": false,\n  "memory": {\n    "auto_search": {\n      "enabled": false\n    }\n  }\n}\n');
      assert.equal(await mode(at.file), 0o600);
      assert.deepEqual(await fs.readdir(at.folder), ['magic-context.jsonc']);
      assert.deepEqual(await backups(at), []);
    });
  }

  test('creates no file for a removal', async () => {
    const at = await stage('user', null);
    assert.equal(await write(at, [remove('enabled')]), 'unchanged');
    assert.equal(await exists(at.folder), false);
  });

  test('creates no file while Magic Context still reads a legacy file', async () => {
    const user = ['home/.config/opencode/magic-context.jsonc', 'home/.config/opencode/magic-context.json', 'home/.pi/agent/magic-context.jsonc'];
    const project = ['project/magic-context.jsonc', 'project/.opencode/magic-context.json', 'project/.pi/magic-context.jsonc'];
    for (const [scope, legacy] of [...user.map((name) => ['user', name] as const), ...project.map((name) => ['project', name] as const)]) {
      const at = await stage(scope, null);
      const file = path.join(at.root, legacy);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, '{"enabled": false}');
      assert.deepEqual(await configToken(at.target), { code: 'legacy_config' }, legacy);
      assert.equal((await writeConfig({ target: at.target, token: 'x', changes: [set('enabled', true)], backupDir: at.backupDir })).code, 'legacy_config');
      assert.equal(await exists(at.file), false);
    }
    const at = await stage('user', '{"enabled": true}');
    await fs.mkdir(path.join(at.home, '.config', 'opencode'), { recursive: true });
    await fs.writeFile(path.join(at.home, '.config', 'opencode', 'magic-context.jsonc'), '{}');
    assert.equal(await write(at, [set('enabled', false)]), 'written');
  });
});

describe('config writer: links and modes', () => {
  test('follows a link of the user file and keeps the link', async () => {
    const at = await stage('user', null);
    const real = path.join(at.root, 'dotfiles', 'mc.jsonc');
    await fs.mkdir(path.dirname(real));
    await fs.writeFile(real, '{"enabled": true}\n', { mode: 0o644 });
    await fs.mkdir(at.folder, { recursive: true });
    await fs.symlink(real, at.file);
    assert.equal(await write(at, [set('enabled', false)]), 'written');
    assert.equal((await fs.lstat(at.file)).isSymbolicLink(), true);
    assert.equal(await read(real), '{"enabled": false}\n');
    assert.equal(await mode(real), 0o600);
    assert.deepEqual([await fs.readdir(at.folder), await fs.readdir(path.dirname(real))], [['magic-context.jsonc'], ['mc.jsonc']]);
  });

  test('refuses a user link that leads nowhere', async () => {
    const at = await stage('user', null);
    await fs.mkdir(at.folder, { recursive: true });
    await fs.symlink(path.join(at.root, 'gone'), at.file);
    assert.deepEqual(await configToken(at.target), { code: 'link_refused' });
    assert.equal((await writeConfig({ target: at.target, token: 'x', changes: [set('enabled', true)], backupDir: at.backupDir })).code, 'link_refused');
    assert.equal(await exists(path.join(at.root, 'gone')), false);
  });

  test('refuses a link for a project file or its folder, also when it leads nowhere', async () => {
    for (const link of ['file', 'folder', 'dangling'] as const) {
      const at = await stage('project', null);
      const outside = path.join(at.root, 'outside');
      await fs.mkdir(outside);
      await fs.writeFile(path.join(outside, 'magic-context.jsonc'), '{"enabled": true}\n');
      if (link === 'folder') {
        await fs.symlink(outside, at.folder);
      } else {
        await fs.mkdir(at.folder);
        await fs.symlink(link === 'file' ? path.join(outside, 'magic-context.jsonc') : path.join(outside, 'gone'), at.file);
      }
      assert.deepEqual(await configToken(at.target), { code: 'link_refused' }, link);
      assert.equal((await writeConfig({ target: at.target, token: 'x', changes: [set('enabled', false)], backupDir: at.backupDir })).code, 'link_refused', link);
      assert.equal(await read(path.join(outside, 'magic-context.jsonc')), '{"enabled": true}\n');
      assert.deepEqual(await fs.readdir(outside), ['magic-context.jsonc']);
      assert.deepEqual(await backups(at), []);
    }
  });

  test('keeps the mode of a project file and makes the backups readable by the user only', async () => {
    const at = await stage('project', '{"enabled": true}\n');
    await fs.chmod(at.file, 0o664);
    assert.equal(await write(at, [set('enabled', false)]), 'written');
    assert.equal(await mode(at.file), 0o664);
    assert.equal(await mode(at.backupDir), 0o700);
    const [name] = await fs.readdir(at.backupDir);
    assert.equal(await mode(path.join(at.backupDir, name!)), 0o600);
  });
});

describe('config writer: a file that someone else changes', () => {
  const external = '{"enabled": true, "language": "tr"}\n';

  test('refuses before the write when the file is not the one that was read', async () => {
    const at = await stage('user', '{"enabled": true}\n');
    const old = await token(at.target);
    await fs.writeFile(at.file, external);
    await refused(at, 'changed', async () => (await writeConfig({ target: at.target, token: old, changes: [set('enabled', false)], backupDir: at.backupDir })).code);
  });

  test('refuses when a file appeared, or a .jsonc file now comes before the .json file', async () => {
    for (const [first, then] of [[null, 'magic-context.jsonc'], ['magic-context.json', 'magic-context.jsonc']] as const) {
      const at = await stage('project', first ? '{"enabled": true}\n' : null, first ?? undefined);
      const old = await token(at.target);
      await fs.mkdir(at.folder, { recursive: true });
      await fs.writeFile(path.join(at.folder, then), '{"enabled": true}\n');
      await refused(at, 'changed', async () => (await writeConfig({ target: at.target, token: old, changes: [set('enabled', false)], backupDir: at.backupDir })).code);
    }
  });

  test('refuses before the rename, leaves the other text, and keeps no temporary file and no backup', async () => {
    const at = await stage('user', '{"enabled": true}\n');
    assert.equal(await write(at, [set('enabled', false)], { beforeRename: () => fs.writeFile(at.file, external) }), 'changed');
    assert.equal(await read(at.file), external);
    assert.deepEqual(await fs.readdir(at.folder), ['magic-context.jsonc']);
    assert.deepEqual(await backups(at), []);
  });

  test('refuses before the rename when another file takes over or a link changes', async () => {
    const json = await stage('user', '{"enabled": true}\n', 'magic-context.json');
    const jsonc = path.join(json.folder, 'magic-context.jsonc');
    assert.equal(await write(json, [set('enabled', false)], { beforeRename: () => fs.writeFile(jsonc, external) }), 'changed');
    assert.equal(await read(json.file), '{"enabled": true}\n');

    const created = await stage('project', null);
    assert.equal(await write(created, [set('enabled', false)], { beforeRename: () => fs.writeFile(created.file, external) }), 'changed');
    assert.equal(await read(created.file), external);
    assert.deepEqual(await fs.readdir(created.folder), ['magic-context.jsonc']);

    const linked = await stage('user', null);
    const [one, two] = [path.join(linked.root, 'one'), path.join(linked.root, 'two')];
    await fs.writeFile(one, '{"enabled": true}\n');
    await fs.writeFile(two, '{"enabled": true}\n');
    await fs.mkdir(linked.folder, { recursive: true });
    await fs.symlink(one, linked.file);
    assert.equal(await write(linked, [set('enabled', false)], {
      beforeRename: async () => { await fs.unlink(linked.file); await fs.symlink(two, linked.file); },
    }), 'changed');
    assert.deepEqual([await read(one), await read(two)], ['{"enabled": true}\n', '{"enabled": true}\n']);
  });

  test('lets only one of two writes from the same read win', async () => {
    const at = await stage('user', '{"enabled": true}\n');
    const old = await token(at.target);
    const run = (change: ConfigChange) => writeConfig({ target: at.target, token: old, changes: [change], backupDir: at.backupDir });
    const results = await Promise.all([run(set('enabled', false)), run(set('language', 'de'))]);
    assert.deepEqual(results.map((result) => result.code), ['written', 'changed']);
    assert.equal(await read(at.file), '{"enabled": false}\n');
  });

  test('gives a token that is no plain hash of the file, and differs by file', async () => {
    const at = await stage('user', '{"enabled": true}\n');
    const other = await stage('user', '{"enabled": true}\n');
    const first = await token(at.target);
    assert.equal(first, await token(at.target));
    assert.notEqual(first, await token(other.target));
    // Neither a plain hash of the bytes, nor one of where the file is and its bytes, in the form of the token.
    const location = JSON.stringify([at.file, await fs.realpath(at.file), true]);
    for (const algorithm of ['sha256', 'sha1', 'md5']) {
      for (const parts of [[await read(at.file)], [location, await read(at.file)]]) {
        const hash = createHash(algorithm);
        for (const part of parts) hash.update(part);
        assert.equal(first.includes(hash.digest('base64url')), false);
      }
    }
  });
});

describe('config writer: backups', () => {
  test('keeps the last five of each config file', async () => {
    const at = await stage('user', '{"toast_duration_ms": 0}\n');
    const other: Stage = { ...await stage('project', '{"toast_duration_ms": 9000}\n'), backupDir: at.backupDir };
    assert.equal(await write(other, [set('toast_duration_ms', 100)]), 'written');
    for (let value = 1; value <= 7; value += 1) assert.equal(await write(at, [set('toast_duration_ms', value)]), 'written');
    const kept = await backups(at);
    assert.equal(kept.length, 6);
    for (const value of [2, 3, 4, 5, 6]) assert.ok(kept.includes(`{"toast_duration_ms": ${value}}\n`), String(value));
    // The one of the other file stays.
    assert.ok(kept.includes('{"toast_duration_ms": 9000}\n'));
  });

  test('refuses a backup folder whose real path is in the project, and leaves the project as it was', async () => {
    for (const kind of ['through a link', 'named like a parent', 'project opened through a link'] as const) {
      const at = await stage('project', '{"enabled": true}\n');
      await fs.chmod(at.project, 0o755);
      let { target, backupDir } = at;
      if (kind === 'through a link') {
        await fs.symlink(at.project, path.join(at.root, 'linked'));
        backupDir = path.join(at.root, 'linked', 'data', 'config-backups');
      }
      if (kind === 'named like a parent') backupDir = path.join(at.project, '..data');
      if (kind === 'project opened through a link') {
        await fs.symlink(at.project, path.join(at.root, 'alias'));
        target = { scope: 'project', directory: path.join(at.root, 'alias') };
        backupDir = path.join(at.project, 'data', 'config-backups');
      }
      const result = await writeConfig({ target, token: await token(target), changes: [set('enabled', false)], backupDir });
      assert.equal(result.code, 'backup_failed', kind);
      assert.equal(await read(at.file), '{"enabled": true}\n');
      assert.deepEqual(await fs.readdir(at.project), ['.cortexkit'], kind);
      assert.equal(await mode(at.project), 0o755, kind);
    }
  });

  test('writes nothing when the backup cannot be made', async () => {
    for (const kind of ['file', 'link', 'in the project'] as const) {
      const at = await stage('project', '{"enabled": true}\n');
      let backupDir = at.backupDir;
      await fs.mkdir(path.dirname(backupDir), { recursive: true });
      if (kind === 'file') await fs.writeFile(backupDir, 'not a folder');
      if (kind === 'link') await fs.symlink(at.home, backupDir);
      if (kind === 'in the project') backupDir = path.join(at.project, 'backups');
      const result = await writeConfig({ target: at.target, token: await token(at.target), changes: [set('enabled', false)], backupDir });
      assert.equal(result.code, 'backup_failed', kind);
      assert.equal(await read(at.file), '{"enabled": true}\n');
      assert.deepEqual(await fs.readdir(at.folder), ['magic-context.jsonc']);
      assert.deepEqual(await fs.readdir(at.home), []);
      assert.equal(await exists(path.join(at.project, 'backups')), false);
    }
  });
});

describe('config writer: temporary files that a crash left', () => {
  const HOUR_AGO = new Date(Date.now() - 3_600_000);
  const old = (file: string) => fs.lutimes(file, HOUR_AGO, HOUR_AGO);

  for (const [scope, name] of [['user', 'magic-context.jsonc'], ['project', 'magic-context.json']] as const) {
    test(`are deleted at the next ${scope} write when they are some minutes old, and nothing else is`, async () => {
      const at = await stage(scope, '{"enabled": true}\n', name);
      let left = '';
      await write(at, [set('enabled', false)], { beforeRename: async () => {
        left = (await fs.readdir(at.folder)).find((file) => file !== name)!;
      } });
      const another = (digit: string) => left.replace(/[0-9a-f]{16}/, digit.repeat(16));
      const outside = path.join(at.root, 'outside');
      await fs.writeFile(outside, 'keep');
      await old(outside);
      const stale = [left, another('a')];
      const kept = [another('b'), `.${name}.0123456789abcdef.tmp`, `.${name}.swp`, `${left}.old`, left.slice(1),
        left.replace(name, 'opencode.jsonc'), left.replace(/[0-9a-f]{16}/, 'notours')];
      for (const file of [...stale, ...kept]) {
        await fs.writeFile(path.join(at.folder, file), 'secret');
        if (file !== another('b')) await old(path.join(at.folder, file));
      }
      await fs.symlink(outside, path.join(at.folder, another('c')));
      await old(path.join(at.folder, another('c')));
      await fs.mkdir(path.join(at.folder, another('d')));
      await old(path.join(at.folder, another('d')));

      assert.equal(await write(at, [set('enabled', true)]), 'written');
      assert.deepEqual((await fs.readdir(at.folder)).sort(), [name, ...kept, another('c'), another('d')].sort());
      assert.equal(await read(outside), 'keep');
    });
  }
});

describe('config writer: refusals', () => {
  const change = [set('enabled', false)];

  test('refuses a file that Magic Context could not read', async () => {
    const bytes = [
      '{ "enabled": ', '[1]', '', '{ "enabled": true } x', '{ "enabled": true /* open', 'null',
      Buffer.concat([Buffer.from('{"language": "'), Buffer.from([0xff, 0xfe]), Buffer.from('"}')]),
      `{"a": ${'['.repeat(100_000)}${']'.repeat(100_000)}}`,
    ];
    for (const content of bytes) {
      const at = await stage('user', content);
      await refused(at, 'unparsable', () => write(at, change));
    }
  });

  test('refuses a file, and a result, over 256 KiB, and something that is no file', async () => {
    const large = await stage('user', `{"unlisted": "${'x'.repeat(256 * 1024)}"}`);
    assert.deepEqual(await configToken(large.target), { code: 'too_large' });
    const grows = await stage('user', `{"unlisted": "${'x'.repeat(256 * 1024 - 20)}"}`);
    await refused(grows, 'too_large', () => write(grows, change));
    const folder = await stage('project', null);
    await fs.mkdir(folder.file, { recursive: true });
    assert.deepEqual(await configToken(folder.target), { code: 'unreadable' });
  });

  test('refuses a setting that is written twice', async () => {
    for (const content of ['{"memory": {"enabled": true}, "memory": {"enabled": true}}', '{"enabled": true, "enabled": true}',
      '{"cache_ttl": {"default": "5m", "default": "1h"}}']) {
      const at = await stage('user', content);
      await refused(at, 'duplicate_key', () => write(at, [content.includes('cache') ? set('cache_ttl.default', '30s') : set(content.includes('memory') ? 'memory.enabled' : 'enabled', false)]));
    }
  });

  test('refuses a change that does not fit what the file holds', async () => {
    const cases: Array<[string, ConfigChange, string]> = [
      ['{"cache_ttl": "5m"}', set('cache_ttl.a/b', '1h'), 'shape_mismatch'],
      ['{"memory": false}', set('memory.enabled', true), 'shape_mismatch'],
      ['{"memory": []}', remove('memory.enabled'), 'shape_mismatch'],
      ['{"cache_ttl": {"default": "5m"}}', set('cache_ttl', { default: '1h' }), 'shape_mismatch'],
      ['{"cache_ttl": {"default": "5m", "a/b": "1h"}}', remove('cache_ttl.default'), 'value_refused'],
      ['{}', set('cache_ttl.a/b', '1h'), 'value_refused'],
    ];
    for (const [content, one, code] of cases) {
      const at = await stage('user', content);
      await refused(at, code, () => write(at, [one]));
    }
    const at = await stage('user', '{}');
    assert.equal(await write(at, [set('keep_reasoning_tokens.a/b', 5)]), 'written');
  });

  test('refuses the whole request for one key or value that is not permitted', async () => {
    const cases: Array<['user' | 'project', ConfigChange, string]> = [
      ['user', set('embedding.api_key', 'k'), 'key_refused'],
      ['user', remove('auto_update'), 'key_refused'],
      ['project', set('language', 'de'), 'key_refused'],
      ['project', set('historian.opencode.model', 'a/b'), 'key_refused'],
      ['user', set('dreamer.opencode.model', '{env:SECRET}'), 'value_refused'],
      ['user', set('cache_ttl', { default: '5m', '{file:/etc/passwd}': '1h' }), 'value_refused'],
      ['user', set('cache_ttl.{env:HOME}', '1h'), 'key_refused'],
      ['user', set('history_budget_percentage', 0.9), 'value_refused'],
    ];
    for (const [scope, bad, code] of cases) {
      const at = await stage(scope, '{"enabled": true}\n');
      await refused(at, code, () => write(at, [set('enabled', false), bad]));
    }
  });

  test('refuses a request of the wrong form', async () => {
    const at = await stage('user', '{"enabled": true}\n');
    const good = { target: at.target, token: await token(at.target), changes: [set('enabled', false)], backupDir: at.backupDir };
    const bad: unknown[] = [
      { ...good, changes: [] },
      { ...good, changes: 'enabled' },
      { ...good, changes: [null] },
      { ...good, changes: [{ path: 'enabled', value: false }] },
      { ...good, changes: [{ path: ['enabled'] }] },
      { ...good, changes: [{ path: ['enabled'], value: false, remove: true }] },
      { ...good, changes: [{ path: ['enabled'], value: false, remove: false }] },
      { ...good, changes: [{ path: ['enabled'], remove: 'yes' }] },
      { ...good, changes: [set('enabled', false), set('enabled', true)] },
      { ...good, changes: [set('cache_ttl', '5m'), set('cache_ttl.default', '1h')] },
      { ...good, changes: Array.from({ length: 101 }, (_, index) => set(`keep_reasoning_tokens.m${index}`, 1)) },
      { ...good, token: 7 },
      { ...good, backupDir: 'relative' },
      { ...good, target: { scope: 'project', directory: 'relative' } },
      { ...good, target: { scope: 'project', directory: path.join(at.root, 'missing') } },
      { ...good, target: { scope: 'user', path: 'relative' } },
    ];
    for (const [index, request] of bad.entries()) {
      await refused(at, 'invalid_request', async () => {
        const result = await writeConfig(request as Parameters<typeof writeConfig>[0]);
        return `${result.code}`;
      }).catch((error: unknown) => { throw new Error(`case ${index}`, { cause: error }); });
    }
  });

  test('reports a folder that it cannot write to, and changes nothing', { skip: process.getuid?.() === 0 }, async () => {
    const at = await stage('user', '{"enabled": true}\n');
    const old = await token(at.target);
    await fs.chmod(at.folder, 0o500);
    const result = await writeConfig({ target: at.target, token: old, changes: change, backupDir: at.backupDir });
    await fs.chmod(at.folder, 0o700);
    assert.equal(result.code, 'write_failed');
    assert.equal(await read(at.file), '{"enabled": true}\n');
    assert.deepEqual(await backups(at), []);
  });
});

/** Calls the writer in a process of its own, as a service with this token. */
const asService = (serviceToken: string, name: 'configToken' | 'writeConfig', argument: object): { code: string; token?: string } => {
  const writer = JSON.stringify(new URL('./config-writer.ts', import.meta.url).href);
  const run = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e',
    `const writer = await import(${writer}); console.log(JSON.stringify(await writer.${name}(${JSON.stringify(argument)})));`],
  { encoding: 'utf8', env: { ...process.env, OPENCHAMBER_SERVICE_TOKEN: serviceToken } });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout);
};

describe('the token of a service that runs more than one thread', () => {
  test('is accepted by another loaded copy of the writer with the same service token, and by no other', async () => {
    const at = await stage('user', '{ "enabled": true }');
    const read = asService('start-one', 'configToken', at.target);
    assert.equal(read.code, 'ok');
    const request = { target: at.target, token: read.token, changes: [set('enabled', false)], backupDir: at.backupDir };
    // After a restart the service has another token.
    assert.deepEqual(asService('start-two', 'writeConfig', request), { code: 'changed' });
    assert.deepEqual(asService('start-one', 'writeConfig', request), { code: 'written' });
  });
});
