import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { cardSummary, groupTurns, niceCeil, segments, timelineAxis } from '../dashboard-cache-model.js';
import { cacheEventsSchema, cacheSessionsSchema, parseDto, type CacheEvent } from '../dashboard-shared.js';
import { createStores, insert, removeRoots } from './dashboard-fixtures.js';
import { readCacheEvents, readCacheSessions } from './dashboard-cache.js';

afterEach(async () => { await removeRoots(); });

type Step = { input?: number; read?: number; write?: number; finish?: string; model?: string; provider?: string; time?: number };

const harness = async () => {
  const stores = await createStores();
  let db = stores.open();
  const sequence = new Map<string, number>();
  const session = (id: string, extra: { title?: string; parent?: string; archived?: boolean; subagent?: boolean; updated?: number; limit?: number; transformError?: string; harness?: string; ttl?: string } = {}) => {
    insert(db.openCode, 'session_v2', { id, project_id: 'p', parent_id: extra.parent ?? null, title: extra.title ?? id, directory: '/work', time_updated: extra.updated ?? 1, time_archived: extra.archived ? 1 : null });
    insert(db.context, 'session_meta', { session_id: id, harness: extra.harness ?? 'opencode2', is_subagent: extra.subagent ? 1 : 0, last_usage_context_limit: extra.limit ?? 0, last_transform_error: extra.transformError ?? null, cache_ttl: extra.ttl ?? null });
  };
  /** One assistant step. Returns its message ID. */
  const step = (sessionId: string, values: Step = {}): string => {
    const seq = (sequence.get(sessionId) ?? 0) + 1;
    sequence.set(sessionId, seq);
    const id = `${sessionId}-m${seq}`;
    insert(db.openCode, 'session_message', { id, session_id: sessionId, type: 'assistant', seq, time_created: values.time ?? seq * 1_000, time_updated: values.time ?? seq * 1_000, data: JSON.stringify({
      tokens: { input: values.input ?? 0, output: 1, cache: { read: values.read ?? 0, write: values.write ?? 0 } },
      finish: values.finish ?? 'stop', model: { providerID: values.provider ?? 'anthropic', id: values.model ?? 'model-a' },
      content: [{ type: 'text', text: 'CONVERSATION-MARKER' }],
    }) });
    return id;
  };
  const decide = (sessionId: string, messageId: string, row: { decision?: string; reason?: string; emergency?: number; harness?: string }) =>
    insert(db.context, 'transform_decisions', { session_id: sessionId, harness: row.harness ?? 'opencode2', message_id: messageId, decision: row.decision ?? 'defer', materialize_reason: row.reason ?? null, emergency: row.emergency ?? 0 });
  db.context.exec('ALTER TABLE session_meta ADD COLUMN last_transform_error TEXT; ALTER TABLE session_meta ADD COLUMN cache_ttl TEXT');
  const paths = { magicContextDatabase: stores.context, openCodeDatabase: stores.openCode };
  return {
    session, step, decide, paths,
    insert: (table: 'context' | 'openCode', name: string, row: Record<string, string | number | null>) => insert(db[table], name, row),
    exec: (sql: string) => db.openCode.exec(sql),
    events: async (id: string, limit = 200) => { db.close(); const result = await readCacheEvents(paths, id, limit); db = stores.open(); return result; },
    list: async (subagents = false, only: 'opencode' | 'opencode2' | null = null) => { db.close(); const result = await readCacheSessions(paths, subagents, 200, only); db = stores.open(); return result; },
    close: () => db.close(),
  };
};

const severities = (events: CacheEvent[]) => events.map((event) => event.severity);

describe('cache health of a step', () => {
  // The expected read is the previous read plus what the previous step added: its writes, or its input without writes.
  test('grades retention at the 95 and 80 percent boundaries', async () => {
    const data = await harness();
    data.session('a');
    data.step('a', { write: 1_000, input: 5 });
    data.step('a', { read: 1_000 });            // first read: the previous step had no cache
    data.step('a', { read: 950 });              // 950 / 1000
    data.step('a', { read: 902 });              // 902 / 950 = 0.9494
    data.step('a', { read: 722 });              // 722 / 902 = 0.8004
    data.step('a', { read: 576 });              // 576 / 722 = 0.7977
    data.step('a', { read: 0, input: 600 });
    const { events } = await data.events('a');
    assert.deepEqual(severities(events), ['info', 'stable', 'stable', 'warning', 'warning', 'bust', 'full_bust']);
    assert.equal(events[0]?.cause, 'first_message');
    assert.equal(events[2]?.hit, 0.95);
    assert.equal(events[6]?.hit, 0);
    data.close();
  });

  test('adds the previous writes, or its uncached input when it wrote nothing', async () => {
    const data = await harness();
    data.session('a');
    data.step('a', { read: 1_000, write: 1_000, input: 9_000 });
    data.step('a', { read: 2_000, input: 500 });
    data.step('a', { read: 2_500 });
    const { events } = await data.events('a');
    assert.deepEqual([events[1]?.hit, events[2]?.hit], [1, 1]);
    data.close();
  });

  test('gives no verdict for a session that never read the cache, and no bust at the edge of the window', async () => {
    const data = await harness();
    data.session('none');
    data.step('none', { input: 100 });
    data.step('none', { input: 200 });
    data.session('long');
    for (let index = 0; index < 205; index += 1) data.step('long', { read: index === 5 ? 1 : 1_000 });
    assert.deepEqual(severities((await data.events('none')).events), ['unknown', 'unknown']);
    const { events } = await data.events('long');
    assert.deepEqual([events.length, events[0]?.severity, events[0]?.cause], [200, 'stable', null]);
    data.close();
  });

  test('marks a reclaim from 15,000 tokens fewer and explains it from the recorded decision', async () => {
    const data = await harness();
    data.session('a');
    data.step('a', { read: 100_000 });
    const reclaimed = data.step('a', { read: 85_000 });
    data.step('a', { read: 70_001 });
    data.decide('a', reclaimed, { decision: 'execute' });
    const { events } = await data.events('a');
    assert.deepEqual(events.map((event) => event.drop), [false, true, false]);
    assert.equal(events[1]?.cause, 'execute');
    data.close();
  });
});

describe('cache bust causes', () => {
  test('come from the decision, and say when nothing was recorded', async () => {
    const data = await harness();
    data.session('a');
    data.step('a', { read: 1_000 });
    const busts = Array.from({ length: 6 }, () => [data.step('a', { read: 100 }), data.step('a', { read: 1_000 })][0]!);
    data.decide('a', busts[0]!, { decision: 'error', reason: 'ignored' });
    data.decide('a', busts[1]!, { decision: 'execute', reason: 'system_hash', emergency: 1 });
    data.decide('a', busts[2]!, { decision: 'execute', reason: 'ttl_idle' });
    data.decide('a', busts[3]!, { reason: 'a_reason_added_later' });
    data.decide('a', busts[4]!, { decision: 'execute' });
    const { events } = await data.events('a');
    assert.deepEqual(events.filter((event) => event.severity === 'bust').map((event) => event.cause),
      ['transform_failed', 'pressure_refold', 'ttl_idle', 'unattributed', 'execute', 'unattributed']);
    data.close();
  });

  // Every Rust-mode pass writes a row, also a pass that served the bytes the provider already had.
  // Dashboard v0.21.7 names a cause only from a pass that changed the prompt.
  test('take no cause from a recorded pass that did not change the prompt', async () => {
    const data = await harness();
    data.session('a');
    data.step('a', { read: 1_000 });
    const rows = [
      { decision: 'passthrough', reason: 'pending_rewrite' },
      { decision: 'defer' },
      { reason: 'lkg_frozen_release:lkg_restart_head_changed;first_changed=none' },
      { reason: 'lkg_frozen_release:lkg_restart_head_changed;first_changed=3' },
      { reason: 'lkg_frozen_release:lkg_restart_rebuild' },
      { reason: 'tag_identity_repair' },
      { reason: 'latest_turn_thinking_removed' },
      { decision: 'execute', reason: 'a_reason_added_later' },
      { emergency: 1 },
    ];
    for (const row of rows) {
      data.decide('a', data.step('a', { read: 100 }), row);
      data.step('a', { read: 1_000 });
    }
    const { events } = await data.events('a');
    assert.deepEqual(events.filter((event) => event.severity === 'bust').map((event) => event.cause), [
      'unattributed', 'unattributed', 'unattributed',
      'lkg_frozen_release:lkg_restart_head_changed;first_changed=3', 'lkg_frozen_release:lkg_restart_rebuild',
      'tag_identity_repair', 'latest_turn_thinking_removed', 'a_reason_added_later', 'pressure_refold']);
    data.close();
  });

  test('leave a warning and a reclaim without a cause when the pass only replayed', async () => {
    const data = await harness();
    data.session('a');
    data.step('a', { read: 100_000 });
    data.decide('a', data.step('a', { read: 90_000 }), { decision: 'passthrough', reason: 'pending_rewrite' });
    data.step('a', { read: 90_000 });
    data.decide('a', data.step('a', { read: 74_000 }), { decision: 'defer' });
    const { events } = await data.events('a');
    assert.deepEqual(events.map((event) => [event.severity, event.drop, event.cause]),
      [['info', false, 'first_message'], ['warning', false, null], ['stable', false, null], ['warning', true, null]]);
    data.close();
  });

  test('blame a failed transform only when the session recorded an error, and leave a warning without a cause', async () => {
    const data = await harness();
    data.session('a', { transformError: 'SECRET-ERROR-TEXT' });
    data.step('a', { read: 1_000 });
    data.step('a', { read: 900 });
    data.step('a', { read: 100 });
    const result = await data.events('a');
    assert.deepEqual(result.events.map((event) => event.cause), ['first_message', null, 'transform_failed']);
    assert.doesNotMatch(JSON.stringify(result), /SECRET-ERROR-TEXT|CONVERSATION-MARKER/);
    data.close();
  });

  test('take the decision of the other OpenCode store only when this one has none', async () => {
    const data = await harness();
    data.session('old', { harness: 'opencode' });
    data.step('old', { read: 1_000 });
    const shared = data.step('old', { read: 100 });
    data.decide('old', shared, { reason: 'model_change', harness: 'opencode' });
    assert.equal((await data.events('old')).events[1]?.cause, 'model_change');
    const other = data.step('old', { read: 1_000 });
    data.decide('old', other, { reason: 'ttl_idle', harness: 'opencode2' });
    assert.deepEqual((await data.events('old')).events.map((event) => event.cause), ['first_message', 'unattributed', null]);
    data.close();
  });
});

describe('cache losses that Magic Context recorded no change for', () => {
  const MINUTE = 60_000;
  type Data = Awaited<ReturnType<typeof harness>>;
  /** A warm cache of 100,000 tokens, then after `gap` a request of the same size that reads nothing. */
  const loss = (data: Data, id: string, gap: number, values: { ttl?: string; provider?: string } = {}) => {
    data.session(id, values.ttl === undefined ? {} : { ttl: values.ttl });
    data.step(id, { read: 100_000, write: 1_000, input: 2, time: MINUTE, provider: values.provider });
    data.step(id, { write: 101_000, input: 2, time: MINUTE + gap, provider: values.provider });
  };
  const last = async (data: Data, id: string) => {
    const event = (await data.events(id)).events.at(-1)!;
    return [event.cause, event.idle ?? null];
  };

  test('name the expired cache when the session sat idle longer than the lifetime Magic Context recorded', async () => {
    const data = await harness();
    const cases = [['5m', 6 * MINUTE], ['300000', 5 * MINUTE + 1], ['90s', 2 * MINUTE], [' 1h ', 135 * MINUTE], ['5m', 5 * MINUTE]] as const;
    cases.forEach(([ttl, gap], index) => loss(data, `s${index}`, gap, { ttl }));
    const found = [];
    for (const index of cases.keys()) found.push(await last(data, `s${index}`));
    // A gap of exactly the lifetime is neither: the cache may or may not be there.
    assert.deepEqual(found, [['cache_expired', 6], ['cache_expired', 5], ['cache_expired', 2], ['cache_expired', 135], ['unattributed', null]]);
    data.close();
  });

  test('use the documented 5 to 60 minutes of anthropic without a recorded duration, and no lifetime for others', async () => {
    const data = await harness();
    loss(data, 'between', 30 * MINUTE);
    loss(data, 'expired', 61 * MINUTE);
    loss(data, 'never', 61 * MINUTE, { ttl: 'never' });
    loss(data, 'other', 600 * MINUTE, { provider: 'openai' });
    loss(data, 'soon', MINUTE, { ttl: 'never' });
    assert.deepEqual([await last(data, 'between'), await last(data, 'expired'), await last(data, 'never'), await last(data, 'other'), await last(data, 'soon')],
      [['unattributed', null], ['cache_expired', 61], ['cache_expired', 61], ['unattributed', null], ['provider_miss', null]]);
    data.close();
  });

  // v0.21.7 has no rule for a change of the model: the two requests are compared, and the later provider decides the lifetime.
  test('compare the requests on both sides of a change of the provider, by the lifetime of the later one', async () => {
    const data = await harness();
    const change = (id: string, from: string, to: string, gap: number): void => {
      data.session(id);
      data.step(id, { read: 100_000, write: 1_000, input: 2, provider: from, model: `${from}-model`, time: MINUTE });
      // Nothing is read after the change. Anthropic reports the prompt as written, others as uncached input.
      data.step(id, { ...(to === 'anthropic' ? { write: 101_000, input: 2 } : { input: 101_002 }), provider: to, model: `${to}-model`, time: MINUTE + gap });
    };
    change('to-other', 'anthropic', 'openai', MINUTE);
    change('to-anthropic', 'openai', 'anthropic', MINUTE);
    change('other-late', 'anthropic', 'openai', 600 * MINUTE);
    change('anthropic-late', 'openai', 'anthropic', 61 * MINUTE);
    change('recorded', 'openai', 'anthropic', MINUTE);
    data.decide('recorded', 'recorded-m2', { decision: 'execute', reason: 'model_change' });
    const found = [];
    for (const id of ['to-other', 'to-anthropic', 'other-late', 'anthropic-late', 'recorded']) found.push(await last(data, id));
    assert.deepEqual(found, [['unattributed', null], ['provider_miss', null], ['unattributed', null], ['cache_expired', 61], ['model_change', null]]);
    data.close();
  });

  test('name a provider miss only for a short read of a prompt that did not get smaller', async () => {
    const data = await harness();
    loss(data, 'miss', 5 * MINUTE - 1, { ttl: '5m' });
    // The prompt is 101,002 tokens and the allowance 64, so 100,937 no longer counts as the same prompt.
    data.session('shrunk');
    data.step('shrunk', { read: 100_000, write: 1_000, input: 2 });
    data.step('shrunk', { write: 100_935, input: 2 });
    // With cache writes, uncached input counts as comparable to a read, so nothing was lost here.
    data.session('writes');
    data.step('writes', { read: 100_000, write: 1_000, input: 2 });
    data.step('writes', { input: 101_000 });
    // Without any cache write, only the cached read counts.
    data.session('implicit', { ttl: '5m' });
    data.step('implicit', { read: 100_000, input: 2_000, provider: 'openai' });
    data.step('implicit', { read: 1_000, input: 101_000, provider: 'openai' });
    assert.deepEqual([await last(data, 'miss'), await last(data, 'shrunk'), await last(data, 'writes'), await last(data, 'implicit')],
      [['provider_miss', null], ['unattributed', null], ['unattributed', null], ['provider_miss', null]]);
    data.close();
  });

  test('keep a cause that Magic Context recorded, and name none for a warning', async () => {
    const data = await harness();
    loss(data, 'folded', 61 * MINUTE);
    data.decide('folded', 'folded-m2', { decision: 'execute', reason: 'ttl_idle' });
    data.session('failed', { transformError: 'x' });
    data.step('failed', { read: 100_000, write: 1_000, time: MINUTE });
    data.step('failed', { write: 101_000, time: 62 * MINUTE });
    data.session('warned');
    data.step('warned', { read: 100_000, time: MINUTE });
    data.step('warned', { read: 90_000, input: 10_000, time: 62 * MINUTE });
    assert.deepEqual([await last(data, 'folded'), await last(data, 'failed'), await last(data, 'warned')],
      [['ttl_idle', null], ['transform_failed', null], [null, null]]);
    data.close();
  });
});

describe('turns and context limit', () => {
  // Dashboard v0.20.0 reads neither a parent message nor a finish reason from OpenCode 2, so it
  // lists every request in its own row. The page shows the same rows.
  test('give every OpenCode 2 step its own turn', async () => {
    const data = await harness();
    data.session('a', { limit: 872_000 });
    for (const finish of ['tool-calls', 'tool-calls', 'stop']) data.step('a', { read: 10, finish });
    const { events } = await data.events('a');
    assert.deepEqual(events.map((event) => event.turn), ['a-m1', 'a-m2', 'a-m3']);
    assert.deepEqual([events[0]?.limit, events[0]?.estimated, events[0]?.model], [872_000, false, 'model-a']);
    assert.deepEqual(groupTurns(events).map((turn) => turn.events.length), [1, 1, 1]);
    data.close();
  });

  test('use the OpenCode 1 parent message as the turn, or else the tool calls', async () => {
    const data = await harness();
    data.exec('CREATE TABLE session (id TEXT, project_id TEXT, parent_id TEXT, title TEXT, directory TEXT, time_updated INTEGER, time_archived INTEGER)');
    data.exec('CREATE TABLE message (id TEXT, session_id TEXT, time_created INTEGER, data TEXT)');
    const request = (session: string, id: string, time: number, extra: Record<string, unknown>) =>
      data.insert('openCode', 'message', { id, session_id: session, time_created: time, data: JSON.stringify({ role: 'assistant', finish: 'stop', tokens: { total: 5, input: 5, cache: { read: 0, write: 0 } }, ...extra }) });
    data.insert('openCode', 'session', { id: 'v1', time_updated: 1 });
    for (const [index, parentID] of ['u1', 'u1', 'u2'].entries()) request('v1', `m${index}`, index + 1, { parentID });
    data.insert('openCode', 'session', { id: 'v0', time_updated: 1 });
    for (const [index, finish] of ['tool-calls', 'stop', 'toolUse', 'stop'].entries()) request('v0', `n${index}`, index + 1, { finish });
    assert.deepEqual((await data.events('v1')).events.map((event) => event.turn), ['u1', 'u1', 'u2']);
    assert.deepEqual((await data.events('v0')).events.map((event) => event.turn), ['n0', 'n0', 'n2', 'n2']);
    data.close();
  });

  test('stand the largest prompt in for an unrecorded limit and say that it is estimated', async () => {
    const data = await harness();
    data.session('a');
    data.step('a', { input: 10, read: 20, write: 30 });
    data.step('a', { read: 500 });
    const { events } = await data.events('a');
    assert.deepEqual(events.map((event) => [event.limit, event.estimated]), [[500, true], [500, true]]);
    assert.ok(parseDto(cacheEventsSchema, JSON.stringify(await data.events('a'))));
    data.close();
  });
});

describe('cache session list', () => {
  test('lists live primary sessions with cache events, newest step first, with the card figures', async () => {
    const data = await harness();
    data.session('quiet', { updated: 50_000 });
    data.session('busy', { updated: 10, title: 'uses api_key=sk-ant-not-a-real-key-000000000000' });
    data.step('busy', { read: 900, input: 100, time: 90_000 });
    data.step('busy', { read: 100, input: 100 , time: 91_000 });
    data.session('older', { updated: 20_000 });
    data.step('older', { read: 80, input: 20 });
    data.session('empty', { updated: 99_000 });
    data.session('archived', { updated: 99_000, archived: true });
    data.step('archived', { read: 1 });
    data.session('child', { updated: 99_000, parent: 'busy' });
    data.step('child', { read: 1 });
    data.session('helper', { updated: 98_000, subagent: true });
    data.step('helper', { input: 1 });
    const result = await data.list();
    assert.deepEqual(result.sessions.map((session) => session.id), ['busy', 'older']);
    const [busy, older] = result.sessions;
    assert.deepEqual([busy?.events, busy?.busts, busy?.ratio, busy?.neutral], [2, 1, 1_000 / 1_200, false]);
    assert.doesNotMatch(busy!.title, /sk-ant/);
    assert.deepEqual([older?.ratio, older?.neutral], [0.8, true]);
    assert.ok(parseDto(cacheSessionsSchema, JSON.stringify(result)));
    assert.deepEqual((await data.list(true)).sessions.map((session) => [session.id, session.subagent]),
      [['child', true], ['helper', true], ['busy', false], ['older', false]]);
    data.close();
  });

  test('lists one OpenCode generation when asked, and names the harness of each card', async () => {
    const data = await harness();
    data.exec('CREATE TABLE session (id TEXT, project_id TEXT, parent_id TEXT, title TEXT, directory TEXT, time_updated INTEGER, time_archived INTEGER)');
    data.exec('CREATE TABLE message (id TEXT, session_id TEXT, time_created INTEGER, data TEXT)');
    data.insert('openCode', 'session', { id: 'v1', title: 'one', time_updated: 10 });
    data.insert('openCode', 'message', { id: 'm1', session_id: 'v1', time_created: 1, data: JSON.stringify({ role: 'assistant', tokens: { total: 5, input: 5, cache: { read: 0, write: 0 } } }) });
    data.session('two', { updated: 20 });
    data.step('two', { read: 10 });
    const shown = async (only: 'opencode' | 'opencode2' | null) => (await data.list(false, only)).sessions.map((session) => [session.id, session.harness]);
    assert.deepEqual(await shown(null), [['two', 'opencode2'], ['v1', 'opencode']]);
    assert.deepEqual(await shown('opencode'), [['v1', 'opencode']]);
    assert.deepEqual(await shown('opencode2'), [['two', 'opencode2']]);
    data.close();
  });

  // The page asks each second while it has the focus, so an unchanged session must cost no read of its steps.
  test('reads a session\'s card again only when the session moved or the window changed', async () => {
    const data = await harness();
    data.session('a');
    data.step('a', { read: 100, input: 100, time: 1_000 });
    const ratio = async () => (await data.list()).sessions[0]?.ratio;
    const rewrite = (read: number) => data.exec(`UPDATE session_message SET data = json_set(data, '$.tokens.cache.read', ${read})`);
    assert.equal(await ratio(), 0.5);
    rewrite(300);
    assert.equal(await ratio(), 0.5);
    assert.equal((await readCacheSessions(data.paths, false, 400)).sessions[0]?.ratio, 0.75);
    data.exec('UPDATE session_message SET time_updated = 2000');
    assert.equal(await ratio(), 0.75);
    data.close();
  });

  test('parses a message again only after it changed, and follows new and removed ones', async () => {
    const data = await harness();
    data.session('a');
    const first = data.step('a', { read: 100, time: 1_000 });
    const second = data.step('a', { read: 200, time: 2_000 });
    const reads = async () => (await data.events('a')).events.map((event) => event.read);
    assert.deepEqual(await reads(), [100, 200]);
    // OpenCode sets time_updated with each change of a message. A row without a new one is not parsed again.
    data.exec("UPDATE session_message SET data = json_set(data, '$.tokens.cache.read', 999)");
    assert.deepEqual(await reads(), [100, 200]);
    data.exec(`UPDATE session_message SET time_updated = 2001 WHERE id = '${second}'`);
    assert.deepEqual(await reads(), [100, 999]);
    data.step('a', { read: 300, time: 3_000 });
    assert.deepEqual(await reads(), [100, 999, 300]);
    data.exec(`DELETE FROM session_message WHERE id = '${first}'`);
    assert.deepEqual(await reads(), [999, 300]);
    data.close();
  });

  // A message gets its token counts after it starts, and only then is it a model request.
  test('counts a kept message once it has tokens, and fills the window past messages without them', async () => {
    const data = await harness();
    data.session('a');
    for (let index = 1; index <= 3; index += 1) data.step('a', { read: index, time: index * 1_000 });
    for (let index = 4; index <= 303; index += 1) {
      data.insert('openCode', 'session_message', { id: `empty-${index}`, session_id: 'a', type: 'assistant', seq: index, time_created: index * 1_000, time_updated: index * 1_000, data: '{}' });
    }
    const reads = async () => (await data.events('a')).events.map((event) => event.read);
    assert.deepEqual(await reads(), [1, 2, 3]);
    data.exec(`UPDATE session_message SET data = '{"tokens":{"input":1,"cache":{"read":7}}}', time_updated = 400000 WHERE id = 'empty-303'`);
    assert.deepEqual(await reads(), [1, 2, 3, 7]);
    data.close();
  });

  // Finding the newest message of every session costs most of a list read, and the page asks each second.
  test('looks at listed sessions and new messages each time, and at all sessions each ten seconds', async () => {
    const data = await harness();
    for (let index = 0; index < 12; index += 1) {
      data.session(`s${index}`, { updated: index + 1 });
      data.step(`s${index}`, { read: 1, time: index + 1 });
    }
    const start = Date.parse('2026-12-25T12:00:00Z');
    const top = async (seconds: number) => (await readCacheSessions(data.paths, false, 200, null, () => new Date(start + seconds * 1_000))).sessions.map((session) => session.id);
    const touch = (session: string, updated: number) => data.exec(`UPDATE session_message SET time_updated = ${updated} WHERE session_id = '${session}'`);
    assert.deepEqual((await top(0)).slice(0, 2), ['s11', 's10']);
    // A listed session is followed at once, also when an old message of it changes.
    touch('s5', 100);
    assert.equal((await top(1))[0], 's5');
    // So is a session with a new message.
    data.insert('openCode', 'session_message', { id: 'new', session_id: 's0', type: 'assistant', seq: 2, time_created: start + 1_500, time_updated: start + 1_500, data: '{}' });
    assert.equal((await top(2))[0], 's0');
    // An old message of a session that is not listed: found by the next read of all sessions.
    touch('s1', start + 3_000);
    assert.equal((await top(3)).includes('s1'), false);
    assert.equal((await top(10))[0], 's1');
    data.close();
  });

  test('shows ten sessions', async () => {
    const data = await harness();
    for (let index = 0; index < 12; index += 1) {
      data.session(`s${index}`, { updated: index });
      data.step(`s${index}`, { read: 1, time: index });
    }
    assert.equal((await data.list()).sessions.length, 10);
    data.close();
  });

  test('reports missing tables as unavailable or partial', async () => {
    const data = await harness();
    data.session('a');
    data.step('a', { read: 1_000 });
    data.step('a', { read: 100 });
    data.close();
    const stores = await createStores();
    const bare = await readCacheEvents({ magicContextDatabase: stores.context, openCodeDatabase: stores.context }, 'a', 200);
    assert.equal(bare.state, 'unsupported');
    const db = stores.open();
    db.context.exec('DROP TABLE transform_decisions');
    db.close();
    assert.equal((await readCacheEvents({ magicContextDatabase: stores.context, openCodeDatabase: data.paths.openCodeDatabase }, 'a', 200)).state, 'partial');
  });
});

describe('timeline model', () => {
  const event = (values: Partial<CacheEvent>): CacheEvent => ({ id: 'm', time: 0, input: 0, read: 0, write: 0, hit: 0, severity: 'stable', cause: null, turn: 't', limit: 0, estimated: false, drop: false, provider: null, model: null, ...values });

  test('judges a card only when something was read from the cache', () => {
    assert.deepEqual(cardSummary([event({ input: 100, severity: 'unknown' })]), { events: 1, busts: 0, ratio: null, neutral: true });
    assert.deepEqual(cardSummary([event({ read: 50, input: 50 }), event({ turn: 'u', severity: 'full_bust', input: 100 })]), { events: 2, busts: 1, ratio: 0.25, neutral: false });
  });

  test('scales the axis to the prompts and to the window only when they come close to it', () => {
    assert.deepEqual([niceCeil(0), niceCeil(101), niceCeil(219_000)], [1, 150, 250_000]);
    assert.deepEqual(timelineAxis([event({ read: 100_000 })], 872_000), { max: 150_000, windowInRange: false });
    assert.deepEqual(timelineAxis([event({ read: 700_000 })], 872_000), { max: 872_000, windowInRange: true });
    assert.deepEqual(segments([event({ limit: 10 }), event({ limit: 10 }), event({ limit: 20 })]).map((segment) => [segment.limit, segment.events.length]), [[10, 2], [20, 1]]);
  });
});
