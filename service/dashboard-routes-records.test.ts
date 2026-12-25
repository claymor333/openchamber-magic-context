import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, test } from 'node:test';
import { createThreadedCacheReads } from './cache-thread.js';
import { resolveServiceConfig } from './config.js';
import { createStores, insert, removeRoots, temporaryRoot } from './dashboard-fixtures.js';
import { createExtensionService } from './server.js';

const ENTRY = new URL('./main.ts', import.meta.url);
const PROJECT = 'git:abcdef1234567';

const ANSWERED = [
  '/dashboard/sessions',
  `/dashboard/sessions?harness=opencode2&project=${PROJECT}&search=a&subagents=1&offset=50`,
  '/dashboard/sessions/detail?session=a',
  '/dashboard/sessions/compartments?session=a&offset=100',
  '/dashboard/sessions/facts?session=a',
  '/dashboard/sessions/notes?session=a&smart=1',
  '/dashboard/sessions/messages?session=a&before=m',
  `/dashboard/memories?project=${PROJECT}&status=live&category=CONSTRAINTS&search=x&offset=200`,
  '/dashboard/memories/stats?workspace=1',
  '/dashboard/memories/projects',
  `/dashboard/memories/mural?project=${PROJECT}`,
  `/dashboard/dreamer?project=${PROJECT}`,
  '/dashboard/dreamer/runs',
  '/dashboard/dreamer/changes?run=1',
  '/dashboard/primers',
  '/dashboard/workspaces',
  '/dashboard/cache/tools?harness=codex&window=200',
  '/dashboard/cache/tools/events?harness=claude_code&session=a&limit=200',
];

const REFUSED = [
  '/dashboard/sessions?harness=pi',
  '/dashboard/sessions?project=/home/x',
  '/dashboard/sessions?subagents=0',
  '/dashboard/sessions?offset=-1',
  '/dashboard/sessions?path=/etc/passwd',
  '/dashboard/sessions/detail',
  '/dashboard/sessions/detail?session=a&session=b',
  '/dashboard/sessions/compartments?session=../a',
  '/dashboard/sessions/messages',
  '/dashboard/sessions/messages?session=a&limit=1000',
  '/dashboard/memories?status=deleted',
  '/dashboard/memories/mural',
  '/dashboard/dreamer/changes?run=0',
  '/dashboard/primers?project=x',
  '/dashboard/workspaces?all=1',
  '/dashboard/cache/tools?harness=pi',
  '/dashboard/cache/tools/events?session=a',
];

let base = '';
let close: () => void = () => undefined;
let home: string | undefined;

before(async () => {
  home = process.env.HOME;
  // The Claude Code and Codex readers look under the home folder. A test must not scan the real one.
  process.env.HOME = await temporaryRoot();
  const data = await createStores();
  const db = data.open();
  insert(db.openCode, 'session_v2', { id: 'a', project_id: 'p', title: 'a', directory: '/work', time_updated: 1 });
  insert(db.context, 'session_projects', { session_id: 'a', harness: 'opencode2', project_path: PROJECT });
  db.close();
  const defaults = await resolveServiceConfig({});
  const config = { state: 'ready' as const, paths: { ...defaults.paths, magicContextDatabase: data.context, openCodeDatabase: data.openCode } };
  const server = createExtensionService({ port: 1, token: 'secret', config, logProvider: null, cacheReads: createThreadedCacheReads(ENTRY) });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});

after(async () => {
  close();
  process.env.HOME = home;
  await removeRoots();
});

const get = (route: string) => fetch(`${base}${route}`, { headers: { authorization: 'Bearer secret' }, signal: AbortSignal.timeout(20_000) });

describe('routes of the dashboard readers', () => {
  // The queries are synchronous. On the thread of the service they would hold up a Sidebar request.
  test('answer each reader without a query on the thread that serves requests', async (t) => {
    const prepare = t.mock.method(DatabaseSync.prototype, 'prepare');
    for (const route of ANSWERED) {
      const response = await get(route);
      assert.equal(response.status, 200, route);
      const body = await response.json() as { schemaVersion?: number; state?: string };
      assert.equal(body.schemaVersion, 1, route);
      assert.notEqual(body.state, 'error', route);
    }
    assert.equal(prepare.mock.callCount(), 0);
  });

  test('read the session of the fixture', async () => {
    const list = await (await get('/dashboard/sessions')).json() as { sessions: Array<{ id: string }> };
    assert.deepEqual(list.sessions.map((session) => session.id), ['a']);
  });

  test('refuse an unknown, repeated, missing or malformed parameter', async () => {
    for (const route of REFUSED) assert.equal((await get(route)).status, 400, route);
  });
});
