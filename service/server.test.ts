import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createExtensionService } from './server.js';
import { MagicContextLogTailProvider } from './log-tail.js';
import { defaultDataPaths } from './config.js';
import { dialog, fakeMagicContext, temporaryStorage } from './reply-fixtures.js';

const servers: http.Server[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
});

const freePort = async (): Promise<number> => {
  const probe = http.createServer();
  await new Promise<void>((resolve, reject) => {
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => resolve());
  });
  const address = probe.address();
  if (!address || typeof address === 'string') throw new Error('No ephemeral port');
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return address.port;
};

const listen = async (server: http.Server, port: number): Promise<void> => {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });
};

describe('extension service route boundary', () => {
  test('requires the host service bearer token and exposes only fixed read-only routes', async () => {
    const port = await freePort();
    const token = 'service-secret-token';
    const server = createExtensionService({
      port,
      token,
      config: { paths: defaultDataPaths(os.tmpdir(), os.tmpdir()), state: 'invalid' },
    });
    servers.push(server);
    await listen(server, port);
    const base = `http://127.0.0.1:${port}`;

    const unauthorized = await fetch(`${base}/health`);
    assert.equal(unauthorized.status, 401);
    assert.equal((await unauthorized.json() as { error: string }).error, 'unauthorized');

    const headers = { Authorization: `Bearer ${token}` };
    const health = await fetch(`${base}/health`, { headers });
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { ok: true });
    assert.equal(health.headers.get('access-control-allow-origin'), null);

    const arbitraryRpc = await fetch(`${base}/rpc/flush`, { headers });
    assert.equal(arbitraryRpc.status, 404);
    const arbitraryQuery = await fetch(`${base}/snapshot?rpcMethod=flush`, { headers });
    assert.equal(arbitraryQuery.status, 400);
    const arbitraryPath = await fetch(`${base}/snapshot?directory=${encodeURIComponent('https://example.test')}`, { headers });
    assert.equal(arbitraryPath.status, 400);
    const invalidSession = await fetch(`${base}/snapshot?sessionId=${encodeURIComponent('not a session')}`, { headers });
    assert.equal(invalidSession.status, 400);

    const snapshotResponse = await fetch(`${base}/snapshot`, { headers });
    assert.equal(snapshotResponse.status, 200);
    const snapshot = await snapshotResponse.json() as { schemaVersion: number; sources: { magicContextDatabase: { state: string } }; database: unknown };
    assert.equal(snapshot.schemaVersion, 2);
    assert.equal(snapshot.sources.magicContextDatabase.state, 'error');
    assert.deepEqual(snapshot.database, {
      magicContext: { counts: null, context: null },
      openCode: { lastInputTokens: null, cacheEvents: [] },
    });
    assert.equal(JSON.stringify(snapshot).includes(token), false);

    const events = await fetch(`${base}/events?cursor=AAAAAAAAAAAAAAAAAAAAAAAA`, { headers });
    assert.equal(events.status, 200);
    const eventPage = await events.json() as { schemaVersion: number; source: { state: string }; gaps: string[] };
    assert.equal(eventPage.schemaVersion, 1);
    assert.equal(eventPage.source.state, 'error');
    assert.deepEqual(eventPage.gaps, ['source-unavailable']);
  });

  test('serves the replies of one session, and finds its folder itself', async (context) => {
    const storage = await temporaryStorage();
    context.after(storage.remove);
    const magicContext = await fakeMagicContext(storage.storageDir, '/invented/project');
    context.after(() => magicContext.end());
    magicContext.state.queue = [dialog(1, 'Flush', 'No pending operations to flush.')];
    const { DatabaseSync } = await import('node:sqlite');
    const openCodeDatabase = path.join(storage.root, 'opencode.db');
    const database = new DatabaseSync(openCodeDatabase);
    database.exec("CREATE TABLE session_v2 (id TEXT, directory TEXT, time_updated INTEGER); INSERT INTO session_v2 VALUES ('ses_one', '/invented/project', 1)");
    database.close();

    const port = await freePort();
    const paths = { ...defaultDataPaths(storage.root, storage.root), magicContextStorageDir: storage.storageDir, openCodeDatabase };
    const server = createExtensionService({ port, token: 'service-secret-token', config: { paths, state: 'default' } });
    servers.push(server);
    await listen(server, port);
    const get = (query: string, authorized = true) => fetch(`http://127.0.0.1:${port}/replies${query}`, authorized ? { headers: { Authorization: 'Bearer service-secret-token' } } : {});

    assert.equal((await get('?sessionId=ses_one', false)).status, 401);
    for (const query of ['', '?sessionId=not%20a%20session', '?sessionId=ses_one&sessionId=ses_two', '?sessionId=ses_one&directory=%2Finvented%2Fproject',
      '?sessionId=ses_one&port=1', '?sessionId=ses_one&method=flush']) {
      assert.equal((await get(query)).status, 400, query);
    }
    const body = await (await get('?sessionId=ses_one')).json() as { channel: string; replies: Array<{ text: string }> };
    assert.equal(body.channel, 'ready');
    assert.deepEqual(body.replies.map((reply) => reply.text), ['No pending operations to flush.']);
    // A session that OpenCode does not know has no folder, so no instance to ask.
    assert.deepEqual(await (await get('?sessionId=ses_other')).json(), { schemaVersion: 1, sessionId: 'ses_other', channel: 'none', replies: [] });
  });

  test('serves cost and repository for one valid session only, from the folder of the session row', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mc-card-routes-'));
    const openCodeDatabase = path.join(root, 'opencode.db');
    const { DatabaseSync } = await import('node:sqlite');
    const database = new DatabaseSync(openCodeDatabase);
    database.exec('CREATE TABLE session_v2 (id TEXT, parent_id TEXT, cost REAL, directory TEXT, time_updated INTEGER)');
    database.prepare('INSERT INTO session_v2 VALUES (?, ?, ?, ?, 1)').run('ses_one', null, 0.5, root);
    database.prepare('INSERT INTO session_v2 VALUES (?, ?, ?, ?, 1)').run('ses_child', 'ses_one', 0.25, root);
    database.close();

    const port = await freePort();
    const paths = { ...defaultDataPaths(root, root), openCodeDatabase };
    const server = createExtensionService({ port, token: 'service-secret-token', config: { paths, state: 'default' } });
    servers.push(server);
    await listen(server, port);
    const get = (route: string, authorized = true) => fetch(`http://127.0.0.1:${port}${route}`, authorized ? { headers: { Authorization: 'Bearer service-secret-token' } } : {});

    for (const route of ['/cost', '/repository']) {
      assert.equal((await get(`${route}?sessionId=ses_one`, false)).status, 401);
      for (const query of ['', '?sessionId=not%20a%20session', '?sessionId=ses_one&sessionId=ses_two', '?sessionId=ses_one&directory=%2Ftmp', '?sessionId=ses_one&command=push']) {
        assert.equal((await get(`${route}${query}`)).status, 400, route + query);
      }
    }
    assert.deepEqual(await (await get('/cost?sessionId=ses_one')).json(),
      { schemaVersion: 1, sessionId: 'ses_one', state: 'ready', total: 0.75, own: 0.5, subagents: 0.25, subagentCount: 1 });
    // The folder of the session is no repository here.
    assert.deepEqual(await (await get('/repository?sessionId=ses_one')).json(),
      { schemaVersion: 1, sessionId: 'ses_one', repository: false, failed: false, project: null, branch: null, ahead: null, behind: null, operation: null, changes: null });
    await fs.rm(root, { recursive: true, force: true });
  });

  test('says that the replies could not be looked up with an invalid configuration', async () => {
    const port = await freePort();
    const server = createExtensionService({ port, token: 'service-secret-token', config: { paths: defaultDataPaths(os.tmpdir(), os.tmpdir()), state: 'invalid' } });
    servers.push(server);
    await listen(server, port);
    const response = await fetch(`http://127.0.0.1:${port}/replies?sessionId=ses_one`, { headers: { Authorization: 'Bearer service-secret-token' } });
    assert.deepEqual(await response.json(), { schemaVersion: 1, sessionId: 'ses_one', channel: 'unchecked', replies: [] });
  });

  test('serves command outcomes only for one valid session with the service token', async () => {
    const port = await freePort();
    const token = 'service-secret-token';
    const server = createExtensionService({
      port, token, config: { paths: defaultDataPaths(os.tmpdir(), os.tmpdir()), state: 'invalid' },
    });
    servers.push(server);
    await listen(server, port);
    const route = `http://127.0.0.1:${port}/commands`;
    const headers = { Authorization: `Bearer ${token}` };

    assert.equal((await fetch(`${route}?sessionId=ses_one`)).status, 401);
    for (const query of ['', '?sessionId=not%20a%20session', '?sessionId=ses_one&table=memories', '?sessionId=ses_one&sessionId=ses_two']) {
      assert.equal((await fetch(`${route}${query}`, { headers })).status, 400, query);
    }
    const response = await fetch(`${route}?sessionId=ses_one`, { headers });
    assert.equal(response.status, 200);
    assert.equal((await response.json() as { database: string }).database, 'error');

    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'magic-context-requests-'));
    const logFile = path.join(root, 'magic-context.log');
    await fs.writeFile(logFile, '[2026-12-25T08:00:00.000Z] [rpc] recomp requested for session ses_one\n');
    const secondPort = await freePort();
    const second = createExtensionService({
      port: secondPort, token, config: { paths: defaultDataPaths(root, root), state: 'default' },
      logProvider: new MagicContextLogTailProvider(logFile),
    });
    servers.push(second);
    await listen(second, secondPort);
    const withLog = await (await fetch(`http://127.0.0.1:${secondPort}/commands?sessionId=ses_one`, { headers })).json() as { requests: unknown };
    assert.deepEqual(withLog.requests, { recomp: '2026-12-25T08:00:00.000Z', wrapup: null, embed: null });
    await fs.rm(root, { recursive: true, force: true });
  });
});
