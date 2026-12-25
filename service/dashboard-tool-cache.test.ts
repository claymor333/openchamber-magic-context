import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { toolEventsSchema, toolSessionsSchema } from '../dashboard-records-shared.js';
import { parseDto } from '../dashboard-shared.js';
import { removeRoots, temporaryRoot } from './dashboard-fixtures.js';
import { createToolCache, toolCacheRoutes } from './dashboard-tool-cache.js';
import { createScanner, SCAN_LIMITS } from './tool-scan.js';

afterEach(removeRoots);

const SECRET = 'Zq9fK2mXv7';
const at = (minute: number) => new Date(1_790_000_000_000 + minute * 60_000).toISOString();

const claude = (id: string, minute: number, usage: Record<string, number>, more: Record<string, unknown> = {}) => JSON.stringify({
  type: 'assistant', sessionId: 'claude-one', cwd: '/srv/work/alpha', timestamp: at(minute), ...more,
  message: { id, model: 'claude-x', stop_reason: 'end_turn', content: [{ type: 'text', text: 'PRIVATE words' }], usage, ...(more.message as object ?? {}) },
});
const usage = (read: number, write = 0, input = 10, output = 1) =>
  ({ input_tokens: input, cache_read_input_tokens: read, cache_creation_input_tokens: write, output_tokens: output });

const codexMeta = (id = 'codex-one', cwd = '/srv/work/beta') => JSON.stringify({ timestamp: at(0), type: 'session_meta', payload: { id, cwd, instructions: 'PRIVATE rules' } });
const codex = (minute: number, input: number, cached: number, more: Record<string, unknown> = {}) => JSON.stringify({
  timestamp: at(minute), type: 'event_msg',
  payload: { type: 'token_count', info: { last_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: 5, total_tokens: input + 5 }, ...more } },
});

type Files = Record<string, string[] | string>;
const write = async (root: string, files: Files) => {
  for (const [name, lines] of Object.entries(files)) {
    const file = path.join(root, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, typeof lines === 'string' ? lines : `${lines.join('\n')}\n`);
  }
};

const setup = async (claudeFiles: Files = {}, codexFiles: Files = {}, limits = SCAN_LIMITS) => {
  const home = await temporaryRoot();
  const roots = { claude_code: path.join(home, 'claude'), codex: path.join(home, 'codex') };
  await Promise.all(Object.values(roots).map((root) => fs.mkdir(root)));
  await write(roots.claude_code, claudeFiles);
  await write(roots.codex, codexFiles);
  const magicContextDatabase = path.join(home, 'context.db');
  const database = new DatabaseSync(magicContextDatabase);
  database.exec('CREATE TABLE session_meta (session_id TEXT, harness TEXT, last_usage_context_limit INTEGER)');
  database.close();
  return { home, roots, magicContextDatabase, cache: createToolCache({ roots, magicContextDatabase, limits }) };
};

const all = { unmanaged: true };

describe('session file scan', () => {
  const collect = (root: string, limits = SCAN_LIMITS) => createScanner(root, {
    start: () => [] as string[],
    line: (state: string[], line: Buffer, index: number) => { state[index] = line.toString(); },
  }, limits);
  const scan = async (scanner: any, budget = SCAN_LIMITS.requestBytes) => scanner.scan({ left: budget });
  const read = (result: any) => Object.fromEntries(result.files.map((file: any) => [path.basename(file.path), file.state.filter(Boolean)]));

  test('refuses linked files, linked folders and other file types', async () => {
    const home = await temporaryRoot();
    const root = path.join(home, 'root');
    await write(home, { 'outside/secret.jsonl': ['outside'], 'root/a/real.jsonl': ['inside'], 'root/a/notes.txt': ['text'] });
    await fs.symlink(path.join(home, 'outside/secret.jsonl'), path.join(root, 'a/linked.jsonl'));
    await fs.symlink(path.join(home, 'outside'), path.join(root, 'linked-folder'));
    const result = await scan(collect(root));
    assert.deepEqual(read(result), { 'real.jsonl': ['inside'] });
    assert.equal(result.skippedLinks, 2);
  });

  test('leaves a pipe alone', { timeout: 10_000 }, async () => {
    const root = await temporaryRoot();
    await write(root, { 'real.jsonl': ['inside'] });
    execFileSync('mkfifo', [path.join(root, 'pipe.jsonl')]);
    const result = await scan(collect(root));
    assert.deepEqual([read(result), result.complete], [{ 'real.jsonl': ['inside'] }, true]);
  });

  test('walks a folder whose name ends in .jsonl', async () => {
    const root = await temporaryRoot();
    await write(root, { 'folder.jsonl/inner.jsonl': ['inside'] });
    const result = await scan(collect(root));
    assert.deepEqual([read(result), result.unreadable], [{ 'inner.jsonl': ['inside'] }, 0]);
  });

  test('reads nothing of a file that is replaced between the check and the open', { timeout: 10_000 }, async (context) => {
    const home = await temporaryRoot();
    const root = path.join(home, 'root');
    await write(home, { 'outside': ['outside'], 'other': ['other'], 'root/file.jsonl': ['checked'], 'root/link.jsonl': ['checked'],
      'root/pipe.jsonl': ['checked'] });
    const swaps: Record<string, (target: string) => Promise<unknown>> = {
      'file.jsonl': (target) => fs.rename(path.join(home, 'other'), target),
      'link.jsonl': async (target) => { await fs.rm(target); await fs.symlink(path.join(home, 'outside'), target); },
      'pipe.jsonl': async (target) => { await fs.rm(target); execFileSync('mkfifo', [target]); },
    };
    const open = fs.open;
    context.mock.method(fs, 'open', async (file: string, flags: number) => {
      await swaps[path.basename(file)]?.(file);
      return open(file, flags);
    });
    const result = await scan(collect(root));
    assert.deepEqual(result.files, []);
    // The link is refused by the open itself. The other file and the pipe are refused after it.
    assert.equal(result.unreadable, 1);
  });

  test('accepts a root that is itself reached through a link', async () => {
    const home = await temporaryRoot();
    await write(home, { 'real/a.jsonl': ['one'] });
    await fs.symlink(path.join(home, 'real'), path.join(home, 'root'));
    assert.deepEqual(read(await scan(collect(path.join(home, 'root')))), { 'a.jsonl': ['one'] });
  });

  test('tells an absent folder from an empty one', async () => {
    const home = await temporaryRoot();
    assert.equal((await scan(collect(path.join(home, 'none')))).absent, true);
    assert.deepEqual([(await scan(collect(home))).absent, (await scan(collect(home))).complete], [false, true]);
  });

  test('keeps the newest files within the file and depth limits', async () => {
    const root = await temporaryRoot();
    await write(root, { 'a.jsonl': ['a'], 'b.jsonl': ['b'], 'c.jsonl': ['c'], '1/2/deep.jsonl': ['deep'] });
    for (const [index, name] of ['a', 'b', 'c'].entries()) await fs.utimes(path.join(root, `${name}.jsonl`), index + 1, index + 1);
    const result = await scan(collect(root, { ...SCAN_LIMITS, files: 2, depth: 1 }));
    assert.deepEqual([Object.keys(read(result)).sort(), result.truncated], [['b.jsonl', 'c.jsonl'], true]);
  });

  test('skips a line over the limit and keeps the line numbers', async () => {
    const root = await temporaryRoot();
    await write(root, { 'a.jsonl': ['first', 'x'.repeat(700_000), 'third'] });
    const result = await scan(collect(root, { ...SCAN_LIMITS, lineBytes: 1000 }));
    const { state } = result.files[0];
    assert.deepEqual([Object.keys(state), state[0], state[2]], [['0', '2'], 'first', 'third']);
  });

  test('stops at the request budget, stays partial and continues from there', async () => {
    const root = await temporaryRoot();
    const lines = Array.from({ length: 3000 }, (_, index) => `${index}`.padEnd(400, '.'));
    await write(root, { 'a.jsonl': lines });
    const scanner = collect(root);
    const first = await scan(scanner, 500_000);
    assert.equal(first.complete, false);
    const seen = first.files[0].state.length;
    assert.ok(seen > 0 && seen < 3000 && first.pendingBytes > 0);
    let result = first;
    for (let turn = 0; turn < 5 && !result.complete; turn += 1) result = await scan(scanner, 500_000);
    assert.deepEqual([result.complete, result.files[0].state.length, result.files[0].state[seen].startsWith(`${seen}`)], [true, 3000, true]);
  });

  test('reads only what was added, and starts again after a rewrite', async () => {
    const root = await temporaryRoot();
    const file = path.join(root, 'a.jsonl');
    await write(root, { 'a.jsonl': 'one\ntwo\nthr' });
    const scanner = collect(root);
    assert.deepEqual(read(await scan(scanner)), { 'a.jsonl': ['one', 'two', 'thr'] });
    await fs.appendFile(file, 'ee\nfour\n');
    const budget = { left: SCAN_LIMITS.requestBytes };
    assert.deepEqual(read(await scanner.scan(budget)), { 'a.jsonl': ['one', 'two', 'three', 'four'] });
    assert.ok(SCAN_LIMITS.requestBytes - budget.left < 14, 'the first two lines were read again');
    await fs.writeFile(file, 'new\nlines\nthat\nare\nlonger than before\n');
    assert.deepEqual(read(await scan(scanner)), { 'a.jsonl': ['new', 'lines', 'that', 'are', 'longer than before'] });
    await fs.rm(file);
    assert.deepEqual((await scan(scanner)).files, []);
  });

  test('lets other work run while it reads', async () => {
    const root = await temporaryRoot();
    await write(root, { 'a.jsonl': Array.from({ length: 4000 }, () => 'y'.repeat(2000)) });
    let ticks = 0;
    const scanner = createScanner(root, {
      start: () => 0,
      line: () => { const until = performance.now() + 0.05; while (performance.now() < until); },
    }, SCAN_LIMITS);
    const timer = setInterval(() => { ticks += 1; }, 5);
    await scanner.scan({ left: SCAN_LIMITS.requestBytes });
    clearInterval(timer);
    assert.ok(ticks >= 5, `${ticks} ticks`);
  });
});

describe('Claude Code cache data', () => {
  const files = { 'proj/claude-one.jsonl': [
    JSON.stringify({ type: 'user', sessionId: 'claude-one', message: { content: `PRIVATE ${SECRET}` } }),
    claude('m1', 1, usage(0, 30_000)),
    claude('m2', 2, usage(100, 0)),
    claude('m2', 3, usage(30_000, 500)),
    claude('side', 4, usage(5), { isSidechain: true }),
    claude('zero', 4, usage(0, 0, 0, 0)),
    claude('m3', 5, usage(30_500, 100), { message: { stop_reason: 'tool_use' } }),
    claude('m4', 6, usage(1000, 100)),
    claude('m5', 7, usage(0, 0, 10_000)),
    'not json "usage"',
  ] };

  test('grades each request like the dashboard, without causes or text', async () => {
    const { cache } = await setup(files);
    const result = await cache.events('claude_code', 'claude-one', 200);
    assert.ok(parseDto(toolEventsSchema, JSON.stringify(result)));
    assert.equal(result.state, 'ready');
    assert.deepEqual(result.events.map((event: any) => [event.id, event.severity, event.cause, event.turn, event.drop]), [
      ['m1', 'info', 'first_message', 'm1', false],
      ['m2', 'stable', null, 'm2', false],
      ['m3', 'stable', null, 'm3', false],
      ['m4', 'bust', null, 'm3', true],
      ['m5', 'full_bust', null, 'm5', false],
    ]);
    const second = result.events[1];
    assert.deepEqual([second.read, second.write, second.input, second.provider, second.model], [30_000, 500, 10, 'anthropic', 'claude-x']);
    assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  });

  test('keeps apart requests whose IDs look the same once credentials are hidden', async () => {
    const long = 'm'.repeat(300);
    const { cache } = await setup({ 'proj/claude-one.jsonl': [
      claude('password=aaaaaa1', 1, usage(0, 30_000)),
      claude('password=bbbbbb2', 2, usage(30_000, 500)),
      claude(`${long}a`, 3, usage(30_500)),
      claude(`${long}b`, 4, usage(30_500)),
      claude(`${long}b`, 5, usage(30_500)),
    ] });
    const { events } = await cache.events('claude_code', 'claude-one', 200);
    assert.equal(events.length, 4);
    const ids = events.map((event: any) => event.id);
    assert.equal(new Set(ids).size, 4, ids.join(' '));
    assert.equal(new Set(events.map((event: any) => event.turn)).size, 4);
    assert.doesNotMatch(JSON.stringify(events), /aaaaaa1|bbbbbb2|mmmm/);
  });

  test('hides a credential that lies where a name is cut', async () => {
    const text = `${'x'.repeat(245)} ghp_${'Ab12'.repeat(9)}`;
    const { cache } = await setup(
      { 'proj/claude-one.jsonl': [claude('m1', 1, usage(0, 30_000), { cwd: `/srv/${text}`, message: { model: text, stop_reason: text } })] },
      { '2026/rollout-a.jsonl': [codexMeta('codex-one', `/srv/${text}`), codex(1, 1000, 0, { model: text })] },
    );
    const answers = JSON.stringify([await cache.sessions(all), await cache.events('claude_code', 'claude-one', 200),
      await cache.events('codex', 'codex-one', 200)]);
    assert.doesNotMatch(answers, /ghp_/);
  });

  test('leaves out a name that is too long to check', async () => {
    const { cache } = await setup({ 'proj/claude-one.jsonl': [claude('m1', 1, usage(0, 30_000), { message: { model: 'x'.repeat(5_000) } })] });
    assert.equal((await cache.events('claude_code', 'claude-one', 200)).events[0]!.model, null);
  });

  test('keeps the newest requests of the window and does not call a later one first', async () => {
    const { cache } = await setup(files);
    const { events } = await cache.events('claude_code', 'claude-one', 2);
    assert.deepEqual(events.map((event: any) => [event.id, event.severity]), [['m4', 'stable'], ['m5', 'full_bust']]);
  });

  test('lists the session with its folder name and card figures', async () => {
    const { cache } = await setup(files);
    const result = await cache.sessions(all);
    assert.ok(parseDto(toolSessionsSchema, JSON.stringify(result)));
    assert.deepEqual(result.sessions.map((entry: any) => [entry.harness, entry.id, entry.folder, entry.events, entry.busts, entry.managed, entry.lastActivity]),
      [['claude_code', 'claude-one', 'alpha', 5, 2, false, at(7)]]);
    assert.equal(JSON.stringify(result).includes('/srv'), false);
    assert.deepEqual(result.absent, []);
  });
});

describe('Codex cache data', () => {
  const files = { '2026/01/02/rollout-a.jsonl': [
    codexMeta(),
    JSON.stringify({ type: 'response_item', payload: { text: 'PRIVATE' } }),
    codex(1, 1000, 0, { model_context_window: 200_000, model: 'gpt-x' }),
    codex(2, 1000, 990),
    codex(3, 1000, 850),
    codex(4, 1000, 100),
    codex(5, 1000, 0),
  ] };

  test('takes cached input out of the input and grades against the request itself', async () => {
    const { cache } = await setup({}, files);
    const { events } = await cache.events('codex', 'codex-one', 200);
    assert.deepEqual(events.map((event: any) => [event.id, event.input, event.read, event.severity]), [
      ['codex-one-tc-2', 1000, 0, 'info'], ['codex-one-tc-3', 10, 990, 'stable'], ['codex-one-tc-4', 150, 850, 'warning'],
      ['codex-one-tc-5', 900, 100, 'bust'], ['codex-one-tc-6', 1000, 0, 'full_bust'],
    ]);
    assert.deepEqual([events[0].limit, events[0].estimated, events[1].limit, events[1].estimated, events[1].write], [200_000, false, 1000, true, 0]);
    assert.ok(events.every((event: any) => event.turn === event.id && event.provider === null));
  });

  test('uses the file name without a session header', async () => {
    const { cache } = await setup({}, { 'rollout-b.jsonl': [codex(1, 10, 0)] });
    const { sessions } = await cache.sessions(all);
    assert.deepEqual([sessions[0].id, sessions[0].folder], ['rollout-b', '']);
    assert.equal((await cache.events('codex', 'rollout-b', 200)).events[0].id, 'rollout-b-tc-0');
  });
});

describe('Claude Code and Codex in the list', () => {
  const both = () => setup(
    { 'p/one.jsonl': [claude('m1', 1, usage(5))] },
    { 'r.jsonl': [codexMeta(), codex(2, 10, 0)] },
  );

  test('hides sessions that Magic Context does not manage', async () => {
    const { cache, home } = await both();
    const hidden = await cache.sessions({});
    assert.deepEqual([hidden.sessions, hidden.unmanaged], [[], 2]);
    const store = new DatabaseSync(path.join(home, 'store.db'));
    store.exec("CREATE TABLE mc_cache_state (session_id TEXT); INSERT INTO mc_cache_state VALUES ('codex-one\u241Flane')");
    store.close();
    const shown = await cache.sessions({});
    assert.deepEqual([shown.sessions.map((entry: any) => [entry.id, entry.managed]), shown.unmanaged], [[['codex-one', true]], 1]);
  });

  // v0.21.7 credits Magic Context with a smaller prompt only in a session that it holds state for.
  test('marks every request of a session that Magic Context does not manage', async () => {
    const { cache, home } = await both();
    const managed = async () => (await Promise.all([cache.events('claude_code', 'claude-one', 200), cache.events('codex', 'codex-one', 200)]))
      .map((result) => result.events.map((event: any) => event.managed ?? true));
    assert.deepEqual(await managed(), [[false], [false]]);
    const store = new DatabaseSync(path.join(home, 'store.db'));
    store.exec("CREATE TABLE mc_cache_state (session_id TEXT); INSERT INTO mc_cache_state VALUES ('codex-one')");
    store.close();
    assert.deepEqual(await managed(), [[false], [true]]);
    assert.ok(parseDto(toolEventsSchema, JSON.stringify(await cache.events('claude_code', 'claude-one', 200))));
  });

  test('orders by last activity and filters by tool', async () => {
    const { cache } = await both();
    assert.deepEqual((await cache.sessions(all)).sessions.map((entry: any) => entry.harness), ['codex', 'claude_code']);
    assert.deepEqual((await cache.sessions({ ...all, harness: 'claude_code' })).sessions.map((entry: any) => entry.id), ['claude-one']);
  });

  test('shows an absent folder as absent, and no folder at all as missing', async () => {
    const { roots, magicContextDatabase } = await both();
    await fs.rm(roots.codex, { recursive: true });
    const result = await createToolCache({ roots, magicContextDatabase }).sessions(all);
    assert.deepEqual([result.state, result.absent], ['ready', ['codex']]);
    await fs.rm(roots.claude_code, { recursive: true });
    const none = await createToolCache({ roots, magicContextDatabase }).sessions(all);
    assert.deepEqual([none.state, none.sessions, none.absent], ['missing', null, ['claude_code', 'codex']]);
  });

  test('is partial until every file is read', async () => {
    const lines = [codexMeta(), ...Array.from({ length: 2000 }, (_, index) => codex(index, 10, 5))];
    const { cache } = await setup({}, { 'r.jsonl': lines }, { ...SCAN_LIMITS, requestBytes: 100_000 });
    let result = await cache.sessions(all);
    assert.deepEqual([result.state, result.pendingFiles > 0, result.pendingBytes > 0], ['partial', true, true]);
    for (let turn = 0; turn < 20 && result.state === 'partial'; turn += 1) result = await cache.sessions(all);
    assert.deepEqual([result.state, result.pendingFiles, result.sessions[0].events], ['ready', 0, 200]);
  });

  // As the directory listing of v0.21.7: the page asks each second, and the folders are walked at most every 5 seconds.
  test('looks at the session folders again only after 5 seconds', async () => {
    const { cache, roots } = await both();
    const clock = (ms: number) => () => new Date(1_790_100_000_000 + ms);
    const listed = async (ms: number) => (await cache.sessions(all, clock(ms))).sessions.map((entry: any) => entry.id).sort();
    assert.deepEqual(await listed(0), ['claude-one', 'codex-one']);
    await write(roots.codex, { 's.jsonl': [codexMeta('codex-two'), codex(3, 10, 0)] });
    assert.deepEqual(await listed(4_999), ['claude-one', 'codex-one']);
    assert.equal((await cache.events('codex', 'codex-two', 200, clock(4_999))).events.length, 0);
    assert.deepEqual(await listed(5_000), ['claude-one', 'codex-one', 'codex-two']);
    // A clock that was set back does not keep the old answer.
    await write(roots.codex, { 't.jsonl': [codexMeta('codex-three'), codex(4, 10, 0)] });
    assert.equal((await listed(0)).length, 4);
  });

  test('gives each tool its own part of the byte limit', async () => {
    const lines = Array.from({ length: 2000 }, (_, index) => claude(`m-${index}`, index, usage(5)));
    const { cache } = await setup({ 'big.jsonl': lines }, { 'r.jsonl': [codexMeta(), codex(1, 10, 0)] }, { ...SCAN_LIMITS, requestBytes: 100_000 });
    const result = await cache.sessions(all);
    assert.deepEqual([result.sessions.map((entry: any) => entry.id).includes('codex-one'), result.pendingFiles], [true, 1]);
  });

  test('walks the folders at most every 5 seconds also while files are unread', async () => {
    const lines = [codexMeta(), ...Array.from({ length: 2000 }, (_, index) => codex(index, 10, 5))];
    const { cache, roots } = await setup({}, { 'r.jsonl': lines }, { ...SCAN_LIMITS, requestBytes: 100_000 });
    const clock = (ms: number) => () => new Date(1_790_100_000_000 + ms);
    const read = async (ms: number) => {
      const result = await cache.sessions(all, clock(ms));
      return [result.sessions.map((entry: any) => entry.id).sort(), result.pendingFiles];
    };
    assert.deepEqual(await read(0), [['codex-one'], 1]);
    await write(roots.codex, { 's.jsonl': [codexMeta('codex-two'), codex(3, 10, 0)] });
    // The unread file is read further from the list of the last walk.
    assert.deepEqual(await read(1_000), [['codex-one'], 0]);
    assert.deepEqual(await read(4_999), [['codex-one'], 0]);
    assert.deepEqual(await read(5_000), [['codex-one', 'codex-two'], 0]);
  });

  test('says when a scan limit leaves session files out', async () => {
    const two = { 'a.jsonl': [codexMeta('codex-a'), codex(1, 10, 0)], 'b.jsonl': [codexMeta('codex-b'), codex(2, 10, 0)] };
    const whole = await setup({}, two);
    assert.equal((await whole.cache.sessions(all)).truncated, false);
    const cut = await setup({}, two, { ...SCAN_LIMITS, files: 1 });
    const result = await cut.cache.sessions(all);
    assert.deepEqual([result.truncated, result.pendingFiles, result.sessions.length], [true, 0, 1]);
    assert.ok(parseDto(toolSessionsSchema, JSON.stringify(result))!.truncated);
  });

  test('uses the recorded context limit of the tool', async () => {
    const { cache, magicContextDatabase } = await both();
    const database = new DatabaseSync(magicContextDatabase);
    database.exec("INSERT INTO session_meta VALUES ('claude-one', 'claude_code', 180000), ('claude-one', 'opencode', 5)");
    database.close();
    const [event] = (await cache.events('claude_code', 'claude-one', 200)).events;
    assert.deepEqual([event.limit, event.estimated], [180_000, false]);
  });

  test('takes only fixed, checked parameters', () => {
    assert.deepEqual(Object.keys(toolCacheRoutes), ['/dashboard/cache/tools', '/dashboard/cache/tools/events']);
    const list = toolCacheRoutes['/dashboard/cache/tools'].params;
    assert.deepEqual(Object.keys(list), ['harness', 'unmanaged', 'window']);
    const events = toolCacheRoutes['/dashboard/cache/tools/events'];
    assert.deepEqual([Object.keys(events.params), events.required], [['harness', 'session', 'limit'], ['harness', 'session']]);
    assert.equal(events.params.harness('pi'), false);
    assert.equal(events.params.session('../x'), false);
    assert.equal(events.params.limit('999999'), false);
  });
});
