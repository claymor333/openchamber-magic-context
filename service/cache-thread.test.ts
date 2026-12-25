import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, test } from 'node:test';
import { createStores, insert, removeRoots } from './dashboard-fixtures.js';
import { createThreadedCacheReads, directCacheReads } from './cache-thread.js';
import { resolveServiceConfig } from './config.js';
import { createExtensionService } from './server.js';

afterEach(async () => { await removeRoots(); });

const ENTRY = new URL('./main.ts', import.meta.url);

const stores = async () => {
  const data = await createStores();
  const db = data.open();
  insert(db.openCode, 'session_v2', { id: 'a', project_id: 'p', title: 'a', directory: '/work', time_updated: 1 });
  insert(db.openCode, 'session_message', { id: 'm', session_id: 'a', type: 'assistant', seq: 1, time_created: 1, time_updated: 1, data: JSON.stringify({ tokens: { input: 1, cache: { read: 1, write: 0 } } }) });
  db.close();
  return { magicContextDatabase: data.context, openCodeDatabase: data.openCode };
};

const body = <T extends { observedAt: string }>({ observedAt: _, ...rest }: T) => rest;

describe('cache reads on their own thread', () => {
  test('give the answers of a direct read', async () => {
    const paths = await stores();
    const threaded = createThreadedCacheReads(ENTRY);
    const sessions = await threaded.sessions(paths, false, 200, null);
    assert.deepEqual(body(sessions), body(await directCacheReads.sessions(paths, false, 200, null)));
    assert.equal(sessions.state, 'ready');
    assert.deepEqual(body(await threaded.events(paths, 'a', 200)), body(await directCacheReads.events(paths, 'a', 200)));
  });

  // A query blocks its thread. On the thread of the service it would hold up a Sidebar request.
  test('run no query on the thread that serves requests', async (t) => {
    const paths = await stores();
    const config = { ...await resolveServiceConfig({}), state: 'ready' as const, paths: { ...(await resolveServiceConfig({})).paths, ...paths } };
    const server = createExtensionService({ port: 1, token: 'secret', config, logProvider: null, cacheReads: createThreadedCacheReads(ENTRY) });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const prepare = t.mock.method(DatabaseSync.prototype, 'prepare');
    try {
      const get = async (path: string) => (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, { headers: { authorization: 'Bearer secret' } })).json() as Promise<{ state: string; sessions?: unknown[]; events?: unknown[] }>;
      assert.equal((await get('/dashboard/cache/sessions')).sessions?.length, 1);
      assert.equal((await get('/dashboard/cache/events?session=a')).events?.length, 1);
      assert.equal(prepare.mock.callCount(), 0);
    } finally {
      server.close();
    }
  });
});
