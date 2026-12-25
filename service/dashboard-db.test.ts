import assert from 'node:assert/strict';
import { rename, rm } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, test } from 'node:test';
import { createStores, removeRoots } from './dashboard-fixtures.js';
import { readBothKept } from './dashboard-db.js';

afterEach(async () => { await removeRoots(); });

describe('kept read-only connections', () => {
  const paths = async () => {
    const stores = await createStores();
    return { magicContextDatabase: stores.context, openCodeDatabase: stores.openCode };
  };

  // The Cache view asks each second. A new connection would load the schema and the pages again.
  test('serve the next read, and cannot write', async () => {
    const both = await paths();
    const connections = async () => (await readBothKept(both, (magicContext, openCode) => [magicContext, openCode])).value!;
    const [first, second] = [await connections(), await connections()];
    assert.equal(second[0], first[0]);
    assert.equal(second[1], first[1]);
    assert.throws(() => first[0]!.exec('CREATE TABLE written (id)'));
    assert.throws(() => first[1]!.exec('CREATE TABLE written (id)'));
  });

  test('follow a replaced database file and report a removed one', async () => {
    const both = await paths();
    const tables = async () => readBothKept(both, (_, openCode) => openCode.prepare("SELECT name FROM sqlite_master WHERE name = 'replaced'").all().length);
    assert.equal((await tables()).value, 0);
    const other = new DatabaseSync(`${both.openCodeDatabase}.new`);
    other.exec('CREATE TABLE replaced (id)');
    other.close();
    await rename(`${both.openCodeDatabase}.new`, both.openCodeDatabase);
    assert.equal((await tables()).value, 1);
    await rm(both.openCodeDatabase);
    assert.deepEqual(await tables(), { state: 'missing', value: null });
  });
});
