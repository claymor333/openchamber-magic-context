import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdir } from 'node:fs/promises';
import net, { type AddressInfo } from 'node:net';
import path from 'node:path';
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

  // The page shows a failed read as unavailable and keeps what it read before.
  test('answer unavailable when the thread fails, and the service goes on', { timeout: 20_000 }, async () => {
    const paths = await stores();
    const base = await resolveServiceConfig({});
    const config = { ...base, state: 'ready' as const, paths: { ...base.paths, ...paths } };
    const thread = (code: string) => new URL(`data:text/javascript,${encodeURIComponent(code)}`);
    const failing = [
      thread('throw new Error("the thread cannot start")'),
      thread('import { parentPort } from "node:worker_threads"; parentPort.once("message", () => process.exit(1));'),
    ];
    for (const entry of failing) {
      const server = createExtensionService({ port: 1, token: 'secret', config, logProvider: null, cacheReads: createThreadedCacheReads(entry) });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const get = (route: string) => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${route}`, { headers: { authorization: 'Bearer secret' }, signal: AbortSignal.timeout(5_000) });
      try {
        // The second read of each route starts a new thread, which fails as well.
        for (const route of ['/dashboard/cache/sessions', '/dashboard/cache/events?session=a', '/dashboard/cache/sessions']) {
          const response = await get(route);
          assert.equal(response.status, 500);
          assert.deepEqual(await response.json(), { error: 'diagnostics-unavailable' });
        }
        assert.equal((await get('/health')).status, 200);
      } finally {
        server.closeAllConnections();
        server.close();
      }
    }
  });

  // OpenChamber stops a service with SIGTERM. The thread is part of the process, so it ends too.
  test('end with the service when it is told to stop', { timeout: 30_000 }, async () => {
    const data = await createStores();
    const db = data.open();
    insert(db.openCode, 'session_v2', { id: 'a', project_id: 'p', title: 'unlock passphrase: orange-lamp-river', directory: '/work', time_updated: 1 });
    insert(db.openCode, 'session_message', { id: 'm', session_id: 'a', type: 'assistant', seq: 1, time_created: 1, time_updated: 1, data: JSON.stringify({ tokens: { input: 1, cache: { read: 1, write: 0 } } }) });
    db.close();
    // The service finds its stores below HOME, so this one reads nothing outside the temporary folder.
    for (const [file, folder, name] of [[data.context, '.local/share/cortexkit/magic-context', 'context.db'], [data.openCode, '.local/share/opencode', 'opencode.db']]) {
      await mkdir(path.join(data.root, folder!), { recursive: true });
      await copyFile(file!, path.join(data.root, folder!, name!));
    }
    const port = await new Promise<number>((resolve) => {
      const probe = net.createServer().listen(0, '127.0.0.1', () => {
        const { port: free } = probe.address() as AddressInfo;
        probe.close(() => resolve(free));
      });
    });
    const service = spawn(process.execPath, ['--import', 'tsx', ENTRY.pathname], {
      env: { PATH: process.env.PATH, HOME: data.root, TMPDIR: data.root, OPENCHAMBER_SERVICE_PORT: String(port), OPENCHAMBER_SERVICE_TOKEN: 'secret' },
      stdio: 'ignore',
    });
    try {
      const get = async (route: string) => (await fetch(`http://127.0.0.1:${port}${route}`, { headers: { authorization: 'Bearer secret' }, signal: AbortSignal.timeout(5_000) })).json() as Promise<{ state?: string; sessions?: { title: string }[] }>;
      for (let tries = 0; tries < 200; tries += 1) {
        if (await get('/health').then(() => true, () => false)) break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      const listed = await get('/dashboard/cache/sessions');
      assert.equal(listed.state, 'ready');
      assert.equal(listed.sessions?.length, 1);
      assert.doesNotMatch(listed.sessions![0]!.title, /orange-lamp-river/);

      const ended = once(service, 'exit', { signal: AbortSignal.timeout(5_000) });
      service.kill('SIGTERM');
      assert.deepEqual(await ended, [null, 'SIGTERM']);
    } finally {
      service.kill('SIGKILL');
    }
  });
});
