// The Cache view shows what the Magic Context dashboard v0.20.0 shows: its rows, rules, labels and formats.
import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { cardsFitting, formatDateTime, formatTokensShort } from '../dashboard/cache-format.js';
import { eventsDue, pollInterval } from '../dashboard/cache-poll.js';
import { causeText, renderCacheCards, renderCacheToolbar, renderChart, renderTurns } from '../dashboard/view-cache.js';
import { copy } from '../dashboard/copy.js';
import type { CacheCard, CacheEvent } from '../dashboard-shared.js';
import { FakeElement, installFakeDocument } from './fake-dom.js';

beforeEach(() => installFakeDocument());

const fake = (element: HTMLElement) => element as unknown as FakeElement;
const at = new Date(2026, 11, 25, 17, 20).getTime();

const event = (id: string, extra: Partial<CacheEvent> = {}): CacheEvent => ({
  id, time: at, input: 2, read: 255_961, write: 1_345, hit: 1, severity: 'stable', cause: null, turn: id, limit: 872_000, estimated: false, drop: false,
  provider: 'anthropic', model: 'model-a', ...extra,
});
const card = (id: string, extra: Partial<CacheCard> = {}): CacheCard => ({
  id, harness: 'opencode2', title: `<i>${id}</i>`, subagent: false, lastActivity: null, events: 139, busts: 13, ratio: 0.915, neutral: false, ...extra,
});

const byClass = (element: FakeElement, name: string) => element.findAll((node) => node.className.split(' ').includes(name));
const texts = (element: FakeElement, name: string) => byClass(element, name).map((node) => node.text);
const nothing = () => undefined;
const toolbarHandlers = { limit: nothing, harness: nothing, unmanaged: nothing, subagents: nothing, pause: nothing };
const toolbarState = { limit: 200, harness: '' as const, unmanaged: false, subagents: false, paused: false };

describe('cache view causes', () => {
  test('words the causes of dashboard v0.21.7', () => {
    assert.deepEqual(['tag_identity_repair', 'latest_turn_thinking_removed'].map((cause) => causeText(cause, copy.en)),
      ['Tag identity repair', 'Rejected thinking removed']);
    assert.equal(causeText('provider_miss', copy.en), 'Provider cache miss (no change recorded by Magic Context)');
  });

  test('says how long the session was idle, in minutes below two hours', () => {
    assert.deepEqual([11, 119, 120, 135].map((idle) => causeText('cache_expired', copy.en, idle)), [
      'Cache expired after 11 min idle', 'Cache expired after 119 min idle', 'Cache expired after 2 h idle', 'Cache expired after 2 h 15 min idle']);
  });

  test('sets a provider-side loss apart from what Magic Context did, and explains it', () => {
    const events = [
      event('m1', { severity: 'full_bust', read: 0, cause: 'provider_miss' }),
      event('m2', { severity: 'bust', cause: 'cache_expired', idle: 135 }),
      event('m3', { severity: 'bust', cause: 'ttl_idle' }),
    ];
    const lines = byClass(fake(renderTurns(events, { expanded: new Set<string>(), step: '' }, 'en', nothing)), 'cache-turn-cause');
    const miss = "The previous request read the cache moments earlier, within its lifetime. This request's prompt did not shrink and Magic Context recorded no change to it, yet the provider did not reuse its cache.";
    const expired = "The time since the previous request is longer than the cache lifetime, so the provider dropped the cache. Magic Context recorded no change to this request's prompt.";
    assert.deepEqual(lines.map((line) => [line.textContent, line.className.split(' ')[1], line.getAttribute('title')]), [
      ['Cause: Idle cache refresh', 'amber', null],
      ['Cause: Cache expired after 2 h 15 min idle', 'secondary', expired],
      ['Cause: Provider cache miss (no change recorded by Magic Context)', 'secondary', miss],
    ]);
    const bars = byClass(fake(renderChart({ id: 's', title: 's', harness: 'opencode2' }, events, '', 'en', nothing)), 'ctx-bar');
    assert.match(bars[1]!.getAttribute('title')!, new RegExp(`\nCause: Cache expired after 2 h 15 min idle\n${expired.replaceAll('.', '\\.')}\n\\(click`));
  });
});

describe('cache view formats', () => {
  test('writes times as month, day and 24-hour clock', () => {
    assert.equal(formatDateTime(at, 'en'), 'Dec 25 17:20');
    assert.equal(formatDateTime(new Date(2026, 0, 5, 9, 4).getTime(), 'en'), 'Jan 5 09:04');
    assert.match(formatDateTime(at, 'de'), /17:20/);
  });

  test('writes token counts short', () => {
    assert.deepEqual([0, 999, 1_000, 256_600, 872_000, 1_000_000, 1_500_000, 12_000_000].map(formatTokensShort),
      ['0', '999', '1k', '257k', '872k', '1M', '1.5M', '12M']);
  });

  test('fits as many cards as the dashboard does, and all of them on a narrow page', () => {
    assert.deepEqual([1_700, 1_684, 1_683, 940, 600, 2_500].map(cardsFitting), [9, 9, 8, 5, 3, 10]);
    assert.equal(cardsFitting(360), 10);
    assert.equal(cardsFitting(0), 10);
  });
});

// The dashboard's lib/live-poll.ts, and its rule to read events only after a session moved.
describe('cache view live refresh', () => {
  test('reads each second with the focus and each ten seconds without it', () => {
    assert.deepEqual([pollInterval(true), pollInterval(false)], [1_000, 10_000]);
  });

  test('reads the steps again only after the selected session moved', () => {
    const now = { loading: false, hasData: true, activity: 'b 200 t1', seen: 'b 200 t1', sinceRead: 0 };
    assert.equal(eventsDue(now), false);
    assert.equal(eventsDue({ ...now, activity: 'b 200 t2' }), true);
    assert.equal(eventsDue({ ...now, hasData: false }), true);
    // A running read must not count as the newer one.
    assert.equal(eventsDue({ ...now, activity: 'b 200 t2', loading: true }), false);
    // A selected session that left the list cannot say whether it moved.
    assert.equal(eventsDue({ ...now, activity: '' }), false);
    assert.equal(eventsDue({ ...now, activity: '', sinceRead: 10_000 }), true);
  });
});

describe('cache view toolbar', () => {
  test('has the dashboard controls in its order, with the harnesses that it can read', () => {
    const view = fake(renderCacheToolbar(toolbarState, 'en', toolbarHandlers));
    assert.equal(view.find((node) => node.tagName === 'h1')?.textContent, 'Cache Diagnostics');
    const [recent, harness] = byClass(view, 'fsel');
    // The dashboard draws its own picker: a button that shows the choice, and a list under it.
    assert.equal(byClass(recent!, 'fsel-trigger')[0]!.text, 'Recent: 200 ▾');
    assert.equal(byClass(harness!, 'fsel-trigger')[0]!.text, 'Harness: All ▾');
    assert.deepEqual(byClass(recent!, 'fsel-option').map((option) => option.textContent), ['Recent: 200', 'Recent: 400', 'Recent: 600', 'Recent: 800', 'Recent: 1000']);
    assert.deepEqual(byClass(harness!, 'fsel-option').map((option) => option.textContent), ['Harness: All', 'OpenCode', 'OpenCode 2', 'Claude Code', 'Codex']);
    assert.deepEqual(byClass(view, 'toggle-chip').map((node) => node.text), ['Show unmanaged', 'Show subagents']);
    assert.equal(byClass(view, 'toolbar-btn')[0]!.text, 'Pause');
    assert.match(view.text, /Live/);
    assert.match(fake(renderCacheToolbar({ ...toolbarState, paused: true }, 'en', toolbarHandlers)).text, /Paused.*Resume/);
  });

  test('opens a picker from its button and closes it with Escape or a choice', () => {
    const view = fake(renderCacheToolbar(toolbarState, 'en', toolbarHandlers));
    const picker = byClass(view, 'fsel')[0]!;
    const trigger = byClass(picker, 'fsel-trigger')[0]!;
    const list = byClass(picker, 'fsel-dropdown')[0]!;
    assert.deepEqual([list.hidden, trigger.getAttribute('aria-expanded')], [true, 'false']);
    trigger.emit('click');
    assert.deepEqual([list.hidden, trigger.getAttribute('aria-expanded')], [false, 'true']);
    picker.emit('keydown', { key: 'Escape', preventDefault: () => undefined });
    assert.deepEqual([list.hidden, trigger.getAttribute('aria-expanded')], [true, 'false']);
    trigger.emit('click');
    byClass(picker, 'fsel-option')[1]!.emit('click');
    assert.equal(list.hidden, true);
  });

  test('reports each change', () => {
    const seen: unknown[] = [];
    const view = fake(renderCacheToolbar(toolbarState, 'en', {
      limit: (value) => seen.push(value), harness: (value) => seen.push(value), unmanaged: () => seen.push('unmanaged'),
      subagents: () => seen.push('subagents'), pause: () => seen.push('pause'),
    }));
    const [recent, harness] = byClass(view, 'fsel');
    byClass(recent!, 'fsel-option')[2]!.emit('click');
    byClass(harness!, 'fsel-option')[2]!.emit('click');
    for (const node of [...byClass(view, 'toggle-chip'), ...byClass(view, 'toolbar-btn')]) node.emit('click');
    assert.deepEqual(seen, [600, 'opencode2', 'unmanaged', 'subagents', 'pause']);
  });
});

describe('cache session cards', () => {
  // The dashboard filters only Claude Code, Codex and Broca sessions by whether Magic Context manages them.
  test('list OpenCode sessions whether Show unmanaged is on or off', () => {
    for (const unmanaged of [false, true]) {
      const toolbar = fake(renderCacheToolbar({ ...toolbarState, unmanaged }, 'en', toolbarHandlers));
      assert.equal(toolbar.find((node) => node.getAttribute('data-focus') === 'cache-unmanaged')?.getAttribute('aria-pressed'), String(unmanaged));
    }
    assert.equal(byClass(fake(renderCacheCards([card('ses_a'), card('ses_b', { harness: 'opencode' })], { id: 'ses_a', harness: 'opencode2' }, 'en', nothing)), 'cache-card').length, 2);
  });

  test('show the badge before the ID, and events and busts on one line', () => {
    let chosen = '';
    const view = fake(renderCacheCards([card('ses_a'), card('ses_b', { harness: 'opencode', ratio: null, busts: 1, events: 1 })], { id: 'ses_a', harness: 'opencode2' }, 'en', (id) => { chosen = id; }));
    assert.equal(view.find((node) => node.className === 'section-eyebrow')?.textContent, 'Recent sessions');
    const [first, second] = byClass(view, 'cache-card');
    assert.equal(first!.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(byClass(first!, 'cache-card-meta')[0]!.children.map((node) => node.textContent), ['OC2', 'ses_a']);
    assert.equal(byClass(first!, 'cache-card-figure')[0]!.textContent, '91.5%');
    assert.equal(byClass(first!, 'cache-card-foot')[0]!.text, '139 events 13 busts');
    assert.equal(byClass(second!, 'cache-card-foot')[0]!.text, '1 event no cache reads 1 bust');
    assert.equal(byClass(second!, 'pill')[0]!.textContent, 'OC');
    assert.equal(byClass(first!, 'cache-card-name')[0]!.textContent, '<i>ses_a</i>');
    second!.emit('click');
    assert.equal(chosen, 'ses_b');
  });
});

describe('cache hit timeline', () => {
  const session = { id: 'ses_a', title: 'Title', harness: 'opencode2' as const };
  const events = [
    event('m1', { read: 0, input: 42_000, write: 0, severity: 'info', cause: 'first_message' }),
    event('m2', { read: 40_000, input: 0, write: 290_000, severity: 'bust', cause: 'unattributed' }),
    event('m3', { read: 222_518, input: 2, write: 2_119, drop: true, cause: 'execute' }),
  ];
  const draw = (list = events, step = '') => fake(renderChart(session, list, step, 'en', nothing));

  test('has a token axis that covers the prompts, and names the window above it', () => {
    const view = draw();
    assert.deepEqual(byClass(view, 'ctx-axis')[0]!.children.map((node) => node.textContent), ['400k', '200k', '0']);
    assert.equal(byClass(view, 'ctx-segment-caption')[0]!.text, '872k window ↑');
    assert.equal(byClass(view, 'ctx-gridline').length, 3);
    assert.equal(byClass(view, 'ctx-window-line').length, 0);
    assert.equal(byClass(draw([event('m1', { read: 700_000 })]), 'ctx-window-line').length, 1);
  });

  test('has the header of the dashboard: badge, title, ID, model, steps and context', () => {
    const view = draw();
    assert.equal(view.find((node) => node.className === 'section-eyebrow')?.textContent, 'Cache hit timeline');
    assert.equal(byClass(view, 'cache-chart-title')[0]!.text, 'OC2 Title ses_a');
    assert.equal(byClass(view, 'cache-chart-sub')[0]!.text, 'anthropic · model-a');
    assert.equal(byClass(view, 'cache-chart-steps')[0]!.text, '3 steps');
    assert.equal(byClass(view, 'context-fill')[0]!.text, 'Context 225k of 872k 26%');
    assert.deepEqual(texts(view, 'ctx-legend-item'), ['Cached', 'Uncached', 'Bust', 'Context reduced']);
  });

  test('marks busts and reclaimed context, and says both in the tooltip', () => {
    const view = draw();
    const bars = byClass(view, 'ctx-bar');
    assert.equal(byClass(view, 'ctx-bust-mark').length, 1);
    assert.equal(byClass(view, 'ctx-drop-line').length, 1);
    assert.ok(bars[1]!.className.includes('bust'));
    assert.equal(bars[2]!.getAttribute('title'), [
      'Dec 25 17:20', 'STABLE', 'Prompt: 224,639 / 872,000 (25.8% of window)', 'Cached: 222,518 (99% of prompt)', 'Uncached: 2,121', 'Cache writes: 2,119',
      '⬇ MC reclaimed context — Execute pass (reclaimed tool output)', '(click → jump to step in list)',
    ].join('\n'));
    assert.equal(bars[0]!.getAttribute('title')!.split('\n')[1], 'COLD START');
  });

  test('keeps one tab stop, moved by the arrow keys, and shows the clicked step', () => {
    let shown = '';
    const view = fake(renderChart(session, events, 'm1', 'en', (step) => { shown = step.id; }));
    const bars = byClass(view, 'ctx-bar');
    assert.deepEqual(bars.map((bar) => bar.getAttribute('tabindex')), ['0', '-1', '-1']);
    assert.ok(bars[0]!.className.includes('selected'));
    bars[1]!.emit('click');
    assert.equal(shown, 'm2');
  });
});

// The page keeps a gutter for its scrollbar (`scrollbar-gutter: stable` of the SDK style). `innerWidth`
// counts the gutter, and nothing is painted there.
describe('cache view reclaim tooltip', () => {
  test('stays in the width that the page can show, at both ends of the timeline', () => {
    const real = (globalThis as { window?: unknown }).window;
    Object.assign(globalThis, { window: { innerWidth: 780 } });
    Object.assign(fake(document.body), { clientWidth: 774 });
    const view = fake(renderChart({ id: 'ses_a', title: 'Title', harness: 'opencode2' }, [event('m1'), event('m2', { drop: true })], '', 'en', nothing));
    const line = byClass(view, 'ctx-drop-line')[0]!;
    const tip = byClass(view, 'ctx-drop-tip')[0]!;
    Object.assign(tip, { offsetWidth: 280, offsetHeight: 80 });
    const hoverAt = (left: number) => {
      Object.assign(line, { getBoundingClientRect: () => ({ left, top: 400, width: 14 }) });
      line.emit('mouseenter');
      return tip.style.left;
    };
    // The card is centred on `left`, so its right edge is 140 px further.
    assert.deepEqual([hoverAt(750), hoverAt(400), hoverAt(0)], ['630px', '407px', '144px']);
    Object.assign(globalThis, { window: real });
  });
});

// lib/cache-format.ts of dashboard v0.21.7, cacheDropText and cacheDropLine.
describe('cache view prompt drops', () => {
  const session = { id: 'ses_a', title: 'Title', harness: 'opencode2' as const };
  const drawn = (extra: Partial<CacheEvent>) => {
    const view = fake(renderChart(session, [event('m1'), event('m2', { drop: true, ...extra })], '', 'en', nothing));
    return {
      tip: byClass(view, 'ctx-drop-tip')[0]!.children.map((node) => node.textContent),
      label: byClass(view, 'ctx-drop-line')[0]!.getAttribute('aria-label'),
      bar: byClass(view, 'ctx-bar')[1]!.getAttribute('title')!.split('\n'),
    };
  };

  test('credits Magic Context with the reclaim in a session that it manages', () => {
    const { tip, label, bar } = drawn({ cause: 'ttl_idle' });
    assert.deepEqual(tip, ['⬇ Magic Context reclaimed context', 'Dec 25 17:20', 'Cause: Idle cache refresh', 'click → jump to step']);
    assert.equal(label, 'Magic Context reclaimed context — jump to step');
    assert.ok(bar.includes('⬇ MC reclaimed context — Idle cache refresh'));
    assert.equal(bar.some((line) => line.startsWith('Cause:')), false);
    assert.equal(drawn({}).tip[2], 'Cause not recorded');
  });

  test('claims no reclaim in a session that Magic Context does not manage', () => {
    const { tip, label, bar } = drawn({ managed: false });
    assert.deepEqual(tip, ['⬇ Prompt tokens dropped', 'Dec 25 17:20', 'Magic Context does not manage this session.', 'click → jump to step']);
    assert.equal(label, 'Prompt tokens dropped — jump to step');
    assert.ok(bar.includes('⬇ Prompt tokens dropped — Magic Context does not manage this session.'));
  });
});

describe('turns table', () => {
  const state = { expanded: new Set<string>(), step: '' };
  const draw = (events: CacheEvent[], extra: Partial<typeof state> = {}, locale: 'en' | 'de' = 'en') => fake(renderTurns(events, { ...state, ...extra }, locale, nothing));

  test('has one row per turn, newest first, with right-aligned figures', () => {
    const view = draw([event('m1', { write: 1_425, read: 245_300, input: 2 }), event('m2')]);
    assert.equal(view.find((node) => node.className === 'section-eyebrow')?.textContent, 'Turns');
    assert.deepEqual(byClass(view, 'cache-turns-head')[0]!.children.map((node) => [node.textContent, node.className]),
      [['Time', ''], ['Status', ''], ['Cache hit', 'num'], ['Prompt', 'num'], ['Cached', 'num'], ['New', 'num'], ['Steps', 'cache-cell-steps-head']]);
    const rows = byClass(view, 'cache-turn-main');
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[0]!.children.map((node) => node.text), ['Dec 25 17:20', 'Stable', '100.0%', '257,308', '255,961', '1,345', '']);
    assert.equal(rows[0]!.tagName, 'div');
  });

  test('opens a turn with several steps, and colours a bust and its cause', () => {
    const events = [
      event('m1', { turn: 't1', severity: 'bust', hit: 0.4, cause: 'a_reason_added_later' }),
      event('m2', { turn: 't1', write: 100 }),
      event('m3', { severity: 'full_bust', hit: 0, read: 0, cause: 'transform_failed' }),
    ];
    const closed = draw(events);
    const turn = closed.find((node) => node.getAttribute('aria-expanded') !== null)!;
    assert.equal(turn.getAttribute('aria-expanded'), 'false');
    assert.match(turn.text, /Bust.*2 steps/);
    assert.equal(byClass(closed, 'cache-step-row').length, 0);
    assert.deepEqual(byClass(closed, 'cache-turn').map((node) => node.className), ['cache-turn tone-red', 'cache-turn tone-red']);
    assert.deepEqual(byClass(closed, 'cache-turn-cause').map((node) => [node.textContent, node.className.includes('red')]),
      [['Cause: Magic Context transform failed open', true], ['Cause: a_reason_added_later', false]]);
    assert.deepEqual(byClass(closed, 'pill').map((node) => [node.textContent, node.className]), [['Full bust', 'pill red'], ['Bust', 'pill red']]);
    const open = draw(events, { expanded: new Set(['t1']), step: 'm1' }, 'de');
    assert.deepEqual(byClass(open, 'cache-step-row').map((node) => [node.getAttribute('data-step'), node.className.includes('selected')]), [['m2', false], ['m1', true]]);
  });

  test('says that no cache events were found', () => {
    assert.match(draw([]).text, /No cache events found Cache data is read from OpenCode, Claude Code, and Codex sessions/);
  });
});
