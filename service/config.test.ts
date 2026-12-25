import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { configFilePath, defaultDataPaths, resolveServiceConfig } from './config.js';

const roots: string[] = [];
// The cases below expect the home folder unless they set this themselves.
delete process.env.XDG_CONFIG_HOME;

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

const temporaryHome = async (): Promise<string> => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'magic-context-config-'));
  roots.push(root);
  return root;
};

describe('extension service configuration', () => {
  test('uses documented same-user defaults and a fixed config file location', async () => {
    const home = await temporaryHome();
    const temp = path.join(home, 'tmp');
    const result = await resolveServiceConfig({ home, temp });
    assert.deepEqual(result, { paths: defaultDataPaths(home, temp), state: 'default' });
    assert.equal(configFilePath(home), path.join(home, '.config', 'openchamber', 'extensions', 'openchamber-magic-context.json'));
    assert.deepEqual(result.paths, {
      magicContextStorageDir: path.join(home, '.local', 'share', 'cortexkit', 'magic-context'),
      magicContextDatabase: path.join(home, '.local', 'share', 'cortexkit', 'magic-context', 'context.db'),
      openCodeDatabase: path.join(home, '.local', 'share', 'opencode', 'opencode.db'),
      magicContextLog: path.join(temp, 'opencode', 'magic-context', 'magic-context.log'),
      magicContextLogFallbacks: [
        path.join(temp, 'opencode2', 'magic-context', 'magic-context.log'),
        path.join(home, '.local', 'share', 'cortexkit', 'magic-context', 'logs', 'opencode2', 'magic-context.log'),
        path.join(home, '.local', 'share', 'cortexkit', 'magic-context', 'logs', 'opencode', 'magic-context.log'),
      ],
      magicContextViewLogs: [
        ...['opencode', 'opencode2', 'pi', 'omp', 'dashboard'].map((harness) => path.join(temp, harness, 'magic-context', 'magic-context.log')),
        ...['magic-context.opencode.log', 'magic-context.opencode2.log', 'magic-context.pi.log', 'magic-context.omp.log', 'magic-context.log', path.join('opencode2', 'magic-context.log'), path.join('opencode', 'magic-context.log')]
          .map((name) => path.join(home, '.local', 'share', 'cortexkit', 'magic-context', 'logs', name)),
      ],
      magicContextUserConfig: path.join(home, '.config', 'cortexkit', 'magic-context.jsonc'),
    });
  });

  test('looks for the user file of Magic Context under an absolute XDG_CONFIG_HOME', async () => {
    const home = await temporaryHome();
    const temp = path.join(home, 'tmp');
    const filePath = path.join(home, 'extension-config.json');
    const userFile = async () => (await resolveServiceConfig({ home, temp, filePath })).paths.magicContextUserConfig;
    const inHome = path.join(home, '.config', 'cortexkit', 'magic-context.jsonc');
    const xdg = path.join(home, 'xdg');
    try {
      // With and without a config file of the extension.
      for (const content of [null, JSON.stringify({ magicContextLogPath: path.join(home, 'mc.log') })]) {
        if (content) await fs.writeFile(filePath, content);
        process.env.XDG_CONFIG_HOME = xdg;
        assert.equal(await userFile(), path.join(xdg, 'cortexkit', 'magic-context.jsonc'));
        // Magic Context ignores a relative value.
        process.env.XDG_CONFIG_HOME = 'relative/xdg';
        assert.equal(await userFile(), inHome);
        process.env.XDG_CONFIG_HOME = '';
        assert.equal(await userFile(), inHome);
      }
    } finally {
      delete process.env.XDG_CONFIG_HOME;
    }
  });

  test('moves the storage log fallbacks with a configured storage folder and drops them for a configured log', async () => {
    const home = await temporaryHome();
    const temp = path.join(home, 'tmp');
    const storage = path.join(home, 'custom', 'mc');
    const filePath = path.join(home, 'extension-config.json');
    await fs.writeFile(filePath, JSON.stringify({ magicContextStorageDir: storage }));
    const moved = await resolveServiceConfig({ home, temp, filePath });
    assert.equal(moved.paths.magicContextLogFallbacks?.[1], path.join(storage, 'logs', 'opencode2', 'magic-context.log'));
    await fs.writeFile(filePath, JSON.stringify({ magicContextLogPath: path.join(home, 'mc.log') }));
    const configured = await resolveServiceConfig({ home, temp, filePath });
    assert.equal(configured.paths.magicContextLog, path.join(home, 'mc.log'));
    assert.equal(configured.paths.magicContextLogFallbacks, undefined);
  });

  test('applies only absolute path overrides from the fixed server-side file', async () => {
    const home = await temporaryHome();
    const filePath = path.join(home, 'extension-config.json');
    await fs.writeFile(filePath, JSON.stringify({
      magicContextStorageDir: path.join(home, 'custom', 'mc'),
      openCodeDatabasePath: path.join(home, 'custom', 'opencode.db'),
      magicContextLogPath: path.join(home, 'custom', 'mc.log'),
    }));
    const result = await resolveServiceConfig({ home, temp: path.join(home, 'tmp'), filePath });
    assert.equal(result.state, 'configured');
    assert.equal(result.paths.magicContextStorageDir, path.join(home, 'custom', 'mc'));
    assert.equal(result.paths.magicContextDatabase, path.join(home, 'custom', 'mc', 'context.db'));
    assert.equal(result.paths.openCodeDatabase, path.join(home, 'custom', 'opencode.db'));
    assert.equal(result.paths.magicContextLog, path.join(home, 'custom', 'mc.log'));
  });

  test('rejects relative, oversized, unknown, and malformed configuration rather than silently using defaults', async () => {
    const home = await temporaryHome();
    const filePath = path.join(home, 'extension-config.json');
    for (const text of [
      JSON.stringify({ openCodeDatabasePath: '../other.db' }),
      JSON.stringify({ extraPath: '/tmp/secret' }),
      '{broken',
    ]) {
      await fs.writeFile(filePath, text);
      assert.equal((await resolveServiceConfig({ home, filePath })).state, 'invalid');
    }
    await fs.writeFile(filePath, ' '.repeat(16 * 1024 + 1));
    assert.equal((await resolveServiceConfig({ home, filePath })).state, 'invalid');
  });
});
