// The Logs view reads every log that dashboard v0.21.7 reads, as one list in time order.
import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { removeRoots, temporaryRoot } from './dashboard-fixtures.js';
import { readLogs } from './dashboard-logs.js';
import { defaultDataPaths, resolveServiceConfig } from './config.js';
import { logsSchema, parseDto } from '../dashboard-shared.js';
import { mergeLogs } from '../dashboard/view-logs.js';

afterEach(async () => { await removeRoots(); });

const line = (second: number, message: string) => `[2026-12-25T10:00:${String(second).padStart(2, '0')}.000Z] [magic-context] ${message}\n`;

const setUp = async () => {
  const root = await temporaryRoot();
  const files = ['one.log', 'two.log', 'three.log'].map((name) => path.join(root, name));
  return { files, paths: { magicContextLog: files[0]!, magicContextLogFallbacks: [files[1]!], magicContextViewLogs: files } };
};
const read = async (paths: Parameters<typeof readLogs>[0], cursor: string | null) =>
  parseDto(logsSchema, JSON.stringify(await readLogs(paths, cursor)))!;
const texts = (entries: Array<{ text: string }>) => entries.map((entry) => entry.text);

describe('logs of every harness', () => {
  test('are the files that dashboard v0.21.7 reads', () => {
    const storage = path.join('/home/x', '.local', 'share', 'cortexkit', 'magic-context', 'logs');
    const temp = (name: string) => path.join('/t', name, 'magic-context', 'magic-context.log');
    const files = defaultDataPaths('/home/x', '/t').magicContextViewLogs!;
    for (const file of [
      ...['opencode', 'opencode2', 'pi', 'omp', 'dashboard'].map(temp),
      ...['opencode.', 'opencode2.', 'pi.', 'omp.', ''].map((name) => path.join(storage, `magic-context.${name}log`)),
    ]) assert.ok(files.includes(file), file);
    assert.equal(new Set(files).size, files.length);
  });

  test('keep a configured log first among them', async () => {
    const home = await temporaryRoot();
    const filePath = path.join(home, 'extension.json');
    const log = path.join(home, 'mine.log');
    await fs.writeFile(filePath, JSON.stringify({ magicContextLogPath: log }));
    const { paths } = await resolveServiceConfig({ home, temp: path.join(home, 'tmp'), filePath });
    assert.equal(paths.magicContextViewLogs![0], log);
    assert.equal(paths.magicContextViewLogs!.length, defaultDataPaths(home, path.join(home, 'tmp')).magicContextViewLogs!.length + 1);
  });

  test('are one list in time order, and read on in each file', async () => {
    const { files, paths } = await setUp();
    await fs.writeFile(files[0]!, line(1, 'one a') + line(4, 'one b'));
    await fs.writeFile(files[1]!, line(2, 'two a') + line(3, 'two b'));
    const first = await read(paths, null);
    assert.deepEqual(texts(first.entries), ['one a', 'two a', 'two b', 'one b']);
    assert.equal(first.path, `${files[0]} · ${files[1]}`);

    await fs.appendFile(files[1]!, line(5, 'two c'));
    const next = await read(paths, first.cursor);
    assert.equal(next.reset, false);
    assert.deepEqual(texts(mergeLogs(first, next).entries), ['one a', 'two a', 'two b', 'one b', 'two c']);

    // A log that appears is added to the list; the entries on screen stay.
    await fs.writeFile(files[2]!, line(6, 'three a'));
    const more = await read(paths, next.cursor);
    assert.equal(more.reset, false);
    assert.deepEqual(texts(mergeLogs(mergeLogs(first, next), more).entries), ['one a', 'two a', 'two b', 'one b', 'two c', 'three a']);
  });

  test('start over when one of them is truncated, replaced, or gone', async () => {
    const { files, paths } = await setUp();
    await fs.writeFile(files[0]!, line(1, 'one a'));
    await fs.writeFile(files[1]!, line(2, 'two a'.repeat(20)));
    const first = await read(paths, null);

    await fs.writeFile(files[1]!, line(3, 'new'));
    const truncated = await read(paths, first.cursor);
    assert.deepEqual([truncated.reset, texts(truncated.entries)], [true, ['one a', 'new']]);

    await fs.writeFile(`${files[0]}.next`, line(4, 'replaced'));
    await fs.rename(`${files[0]}.next`, files[0]!);
    const replaced = await read(paths, truncated.cursor);
    assert.deepEqual([replaced.reset, texts(replaced.entries)], [true, ['new', 'replaced']]);

    await fs.rm(files[0]!);
    const gone = await read(paths, replaced.cursor);
    assert.deepEqual([gone.reset, texts(gone.entries)], [true, ['new']]);
  });

  test('keep the newest 200 entries of all of them at the first read', async () => {
    const { files, paths } = await setUp();
    const many = (from: number, name: string) => Array.from({ length: 150 }, (_, index) => line(from + Math.floor(index / 10), `${name} ${index}`)).join('');
    await fs.writeFile(files[0]!, many(0, 'old'));
    await fs.writeFile(files[1]!, many(30, 'new'));
    const logs = await read(paths, null);
    assert.equal(logs.entries.length, 200);
    assert.equal(logs.entries.filter((entry) => entry.text.startsWith('new ')).length, 150);
    assert.equal(logs.entries.at(-1)!.text, 'new 149');
    // The log whose entries are all newer stays the last one, also after the next read.
    const next = await read(paths, logs.cursor);
    assert.equal(mergeLogs(logs, next).entries.at(-1)!.text, 'new 149');
  });
});
