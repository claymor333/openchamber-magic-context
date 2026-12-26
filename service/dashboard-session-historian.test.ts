import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { detail, openSession, row } from './dashboard-session-harness.js';
import { settle } from './dashboard-view-harness.js';

const run = (id: number, over: object = {}) => ({
  id, parent: null, subagent: 'historian', task: null, provider: 'anthropic', model: 'haiku', startedAt: '2026-03-02T09:05:00.000',
  endedAt: '2026-03-02T09:05:12.340', status: 'completed', input: 12_400, output: 950, cacheRead: 2000, cacheWrite: 10, error: null, ...over,
});
const meta = {
  counter: 4, contextPercentage: 41.25, inputTokens: 82_000, newWorkTokens: 1200, totalInputTokens: 500_000, cacheTtl: '-1',
  nudgeTokens: 30_000, nudgeBand: 'far', lastResponseTime: null, isSubagent: false, compartmentInProgress: true, memoryBlocks: 9,
  systemPromptHash: '0123456789abcdefghij',
};
const tokens = {
  totalInput: 10_000, systemPrompt: 2000, compartments: 1500, facts: 0, memories: 500, conversation: 6000,
  compartmentCount: 3, factCount: 2, memoryCount: 9,
};
const withDetail = (over: object) => openSession({ '/dashboard/sessions/detail': () => detail(over) });

describe('dashboard session historian and meta', () => {
  test('keeps the sideways position of the table when the session is read again', async () => {
    let runs = [run(1)];
    const view = await openSession({ '/dashboard/sessions/detail': () => detail({ historian: runs }) });
    await view.click('part:historian');
    view.byClass('mcp-scroll')[0]!.scrollLeft = 150;
    runs = [run(2), run(1)];
    await Promise.all(view.view.resources().map((resource) => resource.reload()));
    await settle();
    assert.equal(view.byClass('historian-table').length, 1);
    assert.equal(view.byClass('mcp-scroll')[0]!.scrollLeft, 150);
  });

  test('shows the parts in the order of the dashboard and reads nothing more for them', async () => {
    const view = await withDetail({ historian: [run(1), run(2)] });
    assert.deepEqual(view.byClass('tab-pill').map((tab) => tab.textContent),
      ['Compartments (2)', 'Messages (7)', 'Facts (0)', 'Notes (2)', 'Historian (2)', 'Meta']);
    view.asked();
    await view.click('part:historian');
    await view.click('part:meta');
    assert.deepEqual(view.asked(), []);
  });

  test('lists the Historian runs with model, status, duration, tokens, and error', async () => {
    const view = await withDetail({ historian: [
      run(3, { parent: 2, subagent: 'historian_editor', task: 'fallback', status: 'timed_out', endedAt: null, model: null }),
      run(2, { task: 'fallback-session', status: 'empty', error: '<b>stop</b> reason' }),
    ] });
    await view.click('part:historian');
    const text = view.text();
    assert.match(text, /Started Subagent Provider \/ Model Status Duration Tokens Error/);
    assert.match(text, /Mar 2 09:05 ↳ historian_editor fallback anthropic \/ — Timed out — 12\.4k in · 950 out —/);
    assert.match(text, /historian fallback anthropic \/ haiku Empty output 12\.3 s 12\.4k in · 950 out !/);
    assert.doesNotMatch(text, /stop/);
    assert.equal(view.byClass('historian-tokens')[0]!.getAttribute('title'), 'Input: 12,400 · Output: 950 · Cache read: 2,000 · Cache write: 10');
    await view.click('run-error:2');
    assert.deepEqual(view.byClass('historian-error-text').map((element) => element.textContent), ['<b>stop</b> reason']);
    await view.click('run-error:2');
    assert.equal(view.byClass('historian-error-text').length, 0);
  });

  test('shows the meta table, the overhead, and the context token breakdown', async () => {
    const view = await withDetail({
      meta, tokens,
      overhead: [{ subagent: 'historian', invocations: 2, input: 24_800, output: 1900, cacheRead: 4000, cacheWrite: 20 }],
    });
    await view.click('part:meta');
    const text = view.text();
    for (const line of ['Session ID ses_one', 'Counter 4', 'Context % 41.3%', 'Input tokens 82,000', 'New work tokens 1,200', 'Total input tokens 500,000',
      'Cache TTL Never', 'Nudge tokens 30,000', 'Historian runs 1', 'Subagent No', 'Compartment WIP Yes', 'Memory blocks 9', 'System hash 0123456789abcde…']) {
      assert.ok(text.includes(line), `${line} in ${text}`);
    }
    assert.match(text, /Magic Context overhead historian input: 24,800 · output: 1,900 · 2 calls/);
    assert.match(text, /Context Token Breakdown 20% 15% 60% System Prompt 2,000 \(20\.0%\) Compartments \(3\) 1,500 \(15\.0%\)/);
    assert.match(text, /Facts \(2\) 0 \(0\.0%\) Memories \(9\) 500 \(5\.0%\) Conversation 6,000 \(60\.0%\) Total Input Tokens 10,000/);
    assert.deepEqual(view.byClass('mcp-segment').map((segment) => segment.style.width), ['20%', '15%', '5%', '60%']);
  });

  test('says when there is no run or token data, and when a part cannot be read', async () => {
    const none = await withDetail({});
    await none.click('part:historian');
    assert.match(none.text(), /No historian invocations recorded/);
    await none.click('part:meta');
    assert.match(none.text(), /No token data available/);
    assert.doesNotMatch(none.text(), /Session ID|overhead/);

    const unreadable = await withDetail({ historian: null, overhead: null, unavailable: ['historian', 'meta', 'tokens'] });
    assert.equal(unreadable.byClass('tab-pill')[4]!.textContent, 'Historian (—)');
    await unreadable.click('part:historian');
    assert.match(unreadable.text(), /Unavailable: this page cannot read the form/);
    assert.doesNotMatch(unreadable.text(), /No historian invocations/);
    await unreadable.click('part:meta');
    assert.doesNotMatch(unreadable.text(), /No token data/);
    assert.equal(unreadable.text().match(/Unavailable:/g)!.length, 2);
  });

  test('forgets an open error when the session is left', async () => {
    const view = await withDetail({ historian: [run(2, { error: 'boom' })] });
    await view.click('part:historian');
    await view.click('run-error:2');
    await view.click('session-back');
    await view.click(`session:${row.id}`);
    await view.click('part:historian');
    assert.equal(view.byClass('historian-error-text').length, 0);
  });
});
