import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { describe, test } from 'node:test';
import { copy } from '../dashboard/copy.js';

// Each view has its own file of text and of routes, and the registries spread them into one
// object. A spread keeps the last of two equal keys without an error, so these tests look.
const parts = async (folder: string, prefix: string, suffix: string): Promise<string[]> => {
  const names = (await fs.readdir(new URL(folder, import.meta.url)))
    .filter((name) => name.startsWith(prefix) && /\.ts$/.test(name) && !name.endsWith('.test.ts'));
  const keys: string[] = [];
  for (const name of names) {
    const loaded = await import(new URL(`${folder}${name}`, import.meta.url).href) as Record<string, Record<string, object>>;
    const [, table] = Object.entries(loaded).find(([key]) => key.endsWith(suffix))!;
    keys.push(...Object.keys(suffix === 'Copy' ? table.en! : table));
  }
  return keys.sort();
};

describe('dashboard page parts', () => {
  test('give every text key one owner, and the page has all of them', async () => {
    assert.deepEqual(await parts('../dashboard/', 'copy-', 'Copy'), Object.keys(copy.en).sort());
  });

  test('give every route one owner', async () => {
    const paths = await parts('./', 'dashboard-routes-', 'Routes');
    assert.ok(paths.length > 0);
    assert.deepEqual(paths, [...new Set(paths)]);
  });
});
