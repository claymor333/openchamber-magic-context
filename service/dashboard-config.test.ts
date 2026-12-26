import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createStores, insert, removeRoots } from './dashboard-fixtures.js';
import { readProjectConfig, readUserConfig } from './dashboard-config.js';
import { configSchema, parseDto, projectConfigSchema, type ConfigRow } from '../dashboard-shared.js';

afterEach(async () => { await removeRoots(); });

const SECRET = 'Zq9fK2mXv7Lp4TrB8nWc3HsD6yGj1aQe';

const USER_CONFIG = `// api_key = "COMMENTED-${SECRET}"
{
  "$schema": "https://example.invalid/schema.json",
  /* "password": "${SECRET}" */
  "enabled": false,
  "language": "de",
  "execute_threshold_tokens": { "default": 180000, "anthropic/claude-sonnet-5-6": 220000 },
  "embedding": { "provider": "openai-compatible", "api_key": "${SECRET}", "endpoint": "https://user:${SECRET}@embed.example.invalid/v1?key=${SECRET}" },
  "rerank": { "api_key": "{env:RERANK_KEY}", "endpoint": "https://rerank.example.invalid/hooks/${SECRET}", "model": "{file:~/model-name}" },
  "system_prompt_injection": { "skip_signatures": ["curl -u admin:${SECRET.slice(0, 10)} https://example.invalid", "// not a comment, /* nor this */"] },
  "profiles": { "work": { "embedding": { "api_key": "${SECRET}" } } },
  "made_up_setting": "${SECRET}",
  "embedding_typo": { "token": "${SECRET}" },
  "memory": { "enabled": true, "surprise": "${SECRET}" },
}
`;

const seed = async () => {
  const stores = await createStores();
  const userFile = path.join(stores.root, 'user', 'magic-context.jsonc');
  await fs.mkdir(path.dirname(userFile), { recursive: true });
  await fs.writeFile(userFile, USER_CONFIG);
  const project = async (name: string, config: string | null) => {
    const directory = path.join(stores.root, name);
    await fs.mkdir(path.join(directory, '.cortexkit'), { recursive: true });
    if (config !== null) await fs.writeFile(path.join(directory, '.cortexkit', 'magic-context.jsonc'), config);
    return directory;
  };
  const own = await project('with-config', '{ "historian": { "model": "anthropic/claude" }, "memory": { "enabled": false } }');
  const none = await project('without-config', null);
  const broken = await project('broken', '{ "enabled": ');
  const huge = await project('huge', `{ "language": "${'x'.repeat(300_000)}" }`);
  const linkedFile = await project('linked-file', null);
  await fs.symlink(userFile, path.join(linkedFile, '.cortexkit', 'magic-context.jsonc'));
  const linkedFolder = path.join(stores.root, 'linked-folder');
  await fs.mkdir(linkedFolder);
  await fs.symlink(path.join(own, '.cortexkit'), path.join(linkedFolder, '.cortexkit'));
  const sessionOnly = await project('session-only', '{ "enabled": true }');
  const db = stores.open();
  for (const [index, directory] of [own, none, broken, huge, linkedFile, linkedFolder, path.join(stores.root, 'deleted')].entries()) {
    insert(db.openCode, 'project', { id: `p${index}`, name: null, worktree: directory });
  }
  insert(db.openCode, 'session_v2', { id: 's1', project_id: 'p0', parent_id: null, title: 's1', directory: sessionOnly, time_updated: 1_000, time_archived: null });
  insert(db.context, 'session_projects', { session_id: 's1', harness: 'opencode2', project_path: 'git:abc' });
  db.close();
  return { userFile, paths: { magicContextDatabase: stores.context, openCodeDatabase: stores.openCode, magicContextUserConfig: userFile } };
};

const rowsByKey = (rows: ConfigRow[]) => new Map(rows.map((row) => [row.key, row]));

describe('config view', () => {
  test('shows settings with secrets, unknown values, and comments removed', async () => {
    const { paths } = await seed();
    const config = await readUserConfig(paths);
    parseDto(configSchema, JSON.stringify(config));
    const text = JSON.stringify(config);
    assert.equal(text.includes(SECRET), false);
    assert.equal(text.includes(SECRET.slice(0, 10)), false);
    assert.equal(text.includes('COMMENTED'), false);
    assert.equal(config.user.state, 'ready');
    const rows = rowsByKey(config.user.rows);
    const shown = (key: string) => [rows.get(key)?.show, rows.get(key)?.value];
    assert.deepEqual(shown('enabled'), ['value', 'false']);
    assert.deepEqual(shown('language'), ['value', 'de']);
    assert.deepEqual(shown('execute_threshold_tokens.default'), ['value', '180000']);
    assert.deepEqual(shown('execute_threshold_tokens.anthropic/claude-sonnet-5-6'), ['value', '220000']);
    assert.equal(rows.has('execute_threshold_tokens'), false);
    assert.deepEqual(shown('embedding.api_key'), ['set', null]);
    assert.deepEqual(shown('embedding.endpoint'), ['value', 'https://embed.example.invalid/v1']);
    assert.deepEqual(shown('rerank.api_key'), ['value', '{env:RERANK_KEY}']);
    assert.deepEqual(shown('rerank.model'), ['value', '{file:~/model-name}']);
    assert.deepEqual(shown('rerank.endpoint'), ['value', 'https://rerank.example.invalid']);
    assert.match(rows.get('system_prompt_injection.skip_signatures')!.value!, /\/\/ not a comment, \/\* nor this \*\//);
    assert.deepEqual(shown('profiles.work.embedding.api_key'), ['set', null]);
    // An unknown object shows as one name. Nothing below it leaves.
    for (const key of ['made_up_setting', 'embedding_typo', 'memory.surprise']) assert.deepEqual(shown(key), ['unknown', null], key);
    // Unset settings show the default of Magic Context, or none.
    assert.deepEqual([rows.get('toast_duration_ms')?.show, rows.get('toast_duration_ms')?.value], ['default', '5000']);
    assert.deepEqual([rows.get('dreamer.tasks.verify.schedule')?.show, rows.get('dreamer.tasks.verify.schedule')?.value], ['default', '0 3 * * *']);
    assert.equal(rows.get('embedding.model')?.show, 'unset');
    assert.equal(rows.get('embedding.api_key')?.group, 'memory');
    assert.equal(rows.get('historian.opencode.model')?.group, 'models');
    assert.equal(rows.get('dreamer.tasks.verify.schedule')?.group, 'schedule');
    assert.ok(rows.get('enabled')?.about);
  });

  test('lists the project directories that have a file, and reads only their own settings', async () => {
    const { paths } = await seed();
    const config = await readUserConfig(paths);
    assert.equal(config.projectCount, 7);
    assert.deepEqual(config.projects.map((project) => [project.name, project.state]).sort(), [
      ['broken', 'cannot_parse'], ['huge', 'too_large'], ['linked-file', 'refused'], ['linked-folder', 'refused'],
      ['session-only', 'ready'], ['with-config', 'ready'],
    ]);
    const read = async (name: string) => readProjectConfig(paths, config.projects.find((project) => project.name === name)!.id);
    const own = await read('with-config');
    parseDto(projectConfigSchema, JSON.stringify(own));
    assert.deepEqual(own.file.rows.map((row) => [row.key, row.value]), [['memory.enabled', 'false'], ['historian.model', null]]);
    for (const name of ['linked-file', 'linked-folder', 'broken', 'huge']) {
      assert.deepEqual((await read(name)).file.rows, [], name);
    }
    assert.equal((await readProjectConfig(paths, 'ffffffffffffffff')).file.state, 'absent');
  });

  test('reads magic-context.json where there is no magic-context.jsonc', async () => {
    const { paths, userFile } = await seed();
    const json = userFile.replace(/c$/, '');
    await fs.writeFile(json, '{ "language": "fr" }');
    const user = async () => {
      const { user: file } = await readUserConfig(paths);
      return [file.state, path.basename(file.path), rowsByKey(file.rows).get('language')?.value];
    };
    assert.deepEqual(await user(), ['ready', 'magic-context.jsonc', 'de']);
    await fs.rm(userFile);
    assert.deepEqual(await user(), ['ready', 'magic-context.json', 'fr']);
    await fs.rm(json);
    assert.deepEqual(await user(), ['absent', 'magic-context.jsonc', undefined]);

    const root = path.dirname(path.dirname(userFile));
    const own = path.join(root, 'without-config', '.cortexkit', 'magic-context.json');
    await fs.writeFile(own, '{ "language": "es" }');
    // A link to a file elsewhere is refused under this name too.
    await fs.writeFile(userFile, '{ "language": "de" }');
    const linked = path.join(root, 'linked-file', '.cortexkit');
    await fs.rm(path.join(linked, 'magic-context.jsonc'));
    await fs.symlink(userFile, path.join(linked, 'magic-context.json'));
    const { projects } = await readUserConfig(paths);
    const read = async (name: string) => (await readProjectConfig(paths, projects.find((project) => project.name === name)!.id)).file;
    const file = await read('without-config');
    assert.deepEqual([file.state, file.path, file.rows.map((row) => [row.key, row.value])], ['ready', own, [['language', 'es']]]);
    const refused = await read('linked-file');
    assert.deepEqual([refused.state, refused.rows], ['refused', []]);
  });

  test('reads a hostile file near the size limit without blocking the service', async () => {
    const { paths, userFile } = await seed();
    for (const [name, content, state] of [
      ['a string that never closes, full of escaped quotes', `{"a":"${'\\"'.repeat(131_000)}`, 'cannot_parse'],
      ['comments that never close', `{${'/*'.repeat(131_000)}`, 'cannot_parse'],
      ['commas and comments', `{"a":[${'1,/**/'.repeat(43_000)}]}`, 'ready'],
    ] as const) {
      await fs.writeFile(userFile, content);
      const started = performance.now();
      const config = await readUserConfig(paths);
      const milliseconds = Math.round(performance.now() - started);
      assert.equal(config.user.state, state, name);
      // A read of this size takes tens of milliseconds. The bound only catches quadratic time.
      assert.ok(milliseconds < 3_000, `${name}: ${milliseconds} ms`);
    }
  });

  test('keeps the meaning of comments, strings, and trailing commas', async () => {
    const { paths, userFile } = await seed();
    for (const [content, expected] of [
      ['\uFEFF{ "language": "a // b /* c */ \\" ,}", }', 'a // b /* c */ " ,}'],
      ['{ "language": "de" /* one */ , // two\n }', 'de'],
      ['{ "language": "de" , /* */ }', 'de'],
      ['{ "language": "de" } // no newline', 'de'],
      ['{ "language": "de",, }', null],
      ['{ "language": "de" } /* open', null],
      ['{ "language": "de', null],
    ] as const) {
      await fs.writeFile(userFile, content);
      const { user } = await readUserConfig(paths);
      assert.equal(user.state, expected === null ? 'cannot_parse' : 'ready', content);
      if (expected !== null) assert.equal(rowsByKey(user.rows).get('language')?.value, expected, content);
    }
  });

  test('lists the token threshold, which takes values for single models only, one time', async () => {
    const { paths, userFile } = await seed();
    const cases: Array<[string, string[]]> = [
      ['{}', ['execute_threshold_tokens']],
      ['{ "execute_threshold_tokens": {} }', ['execute_threshold_tokens']],
      ['{ "execute_threshold_tokens": { "default": 90000 } }', ['execute_threshold_tokens.default']],
      ['{ "execute_threshold_tokens": { "a/b": 90000 } }', ['execute_threshold_tokens.a/b', 'execute_threshold_tokens.default']],
    ];
    for (const [text, keys] of cases) {
      await fs.writeFile(userFile, text);
      const { user } = await readUserConfig(paths);
      assert.deepEqual(user.rows.map((row) => row.key).filter((key) => key.startsWith('execute_threshold_tokens')), keys, text);
    }
  });

  test('reports a missing, linked, or broken user file and keeps the project list', async () => {
    const { paths, userFile } = await seed();
    const elsewhere = `${userFile}.real`;
    await fs.rename(userFile, elsewhere);
    assert.equal((await readUserConfig(paths)).user.state, 'absent');
    // A user may link their own file, for example from a dotfiles folder.
    await fs.symlink(elsewhere, userFile);
    assert.equal((await readUserConfig(paths)).user.state, 'ready');
    await fs.writeFile(elsewhere, '[1, 2]');
    const config = await readUserConfig(paths);
    assert.equal(config.user.state, 'cannot_parse');
    assert.equal(config.projects.length, 6);
  });
});
