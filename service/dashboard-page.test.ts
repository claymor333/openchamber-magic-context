import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import fs from 'node:fs/promises';
import { supportedLocales } from '../command-view.js';
import { copy } from '../dashboard/copy.js';
import { createResource } from '../dashboard/resource.js';
import { renderCacheCards, renderSession, renderTimeline } from '../dashboard/view-cache.js';
import { renderConfigFile, renderConfigProjects } from '../dashboard/view-config.js';
import { renderDirectives } from '../dashboard/view-directives.js';
import { filterLogs, mergeLogs, readPlace, renderLogEntries, showPlace } from '../dashboard/view-logs.js';
import { renderProjects } from '../dashboard/view-projects.js';
import { FakeElement, installFakeDocument } from './fake-dom.js';

beforeEach(() => installFakeDocument());

const ready = (value: number) => ({ status: 200, body: JSON.stringify({ state: 'ready', value }) });
const parse = (body: string) => JSON.parse(body) as { state: 'ready' | 'missing'; value: number };

describe('dashboard page data', () => {
  test('keeps the last good data and marks it old when a read fails', async () => {
    const replies = [ready(1), { status: 500, body: '' }, { status: 200, body: JSON.stringify({ state: 'missing' }) }, ready(2)];
    const resource = createResource(async () => replies.shift()!, parse);
    await resource.reload();
    assert.deepEqual([resource.data?.value, resource.failure], [1, null]);
    const readAt = resource.readAt;
    await resource.reload();
    assert.deepEqual([resource.data?.value, resource.failure, resource.readAt], [1, 'error', readAt]);
    await resource.reload();
    assert.deepEqual([resource.data?.value, resource.failure], [1, 'missing']);
    await resource.reload();
    assert.deepEqual([resource.data?.value, resource.failure], [2, null]);
  });

  test('shows a first failed read as unavailable, with no data', async () => {
    const resource = createResource(async () => { throw new Error('offline'); }, parse);
    await resource.reload();
    assert.deepEqual([resource.data, resource.failure], [null, 'error']);
  });

  test('drops an answer that was asked before the data was reset', async () => {
    let release: (value: { status: number; body: string }) => void = () => undefined;
    const replies = [new Promise<{ status: number; body: string }>((resolve) => { release = resolve; }), Promise.resolve(ready(2))];
    const resource = createResource(() => replies.shift()!, parse);
    const first = resource.reload();
    resource.reset();
    await resource.reload();
    release(ready(1));
    await first;
    assert.equal(resource.data?.value, 2);
  });
});

describe('dashboard page text', () => {
  test('has every string in all 12 locales, with the same placeholders', () => {
    assert.equal(supportedLocales.length, 12);
    const placeholders = (text: string) => (text.match(/\{[a-z]+\}/gi) ?? []).sort().join();
    for (const locale of supportedLocales) {
      assert.deepEqual(Object.keys(copy[locale]).sort(), Object.keys(copy.en).sort(), locale);
      for (const [key, value] of Object.entries(copy[locale])) {
        assert.ok(value.length > 0, `${locale}.${key}`);
        assert.equal(placeholders(value), placeholders(copy.en[key as keyof typeof copy.en]), `${locale}.${key}`);
      }
    }
  });

  test('inserts directive markup as text', () => {
    const markup = '<img src=x onerror=alert(1)> **not bold**';
    const container = new FakeElement('div');
    renderDirectives(container as unknown as HTMLElement, {
      active: 1, dismissed: 0, candidateTotal: 1, truncated: false,
      memories: [{ id: 1, content: markup, status: 'active', promotedAt: null, sourceCandidateIds: [], createdAt: null, updatedAt: null }],
      candidates: [{ id: 2, content: `candidate ${markup}`, sessionId: 'ses_x', compartmentStart: 1, compartmentEnd: 2, createdAt: null }],
    }, 'all', 'en');
    assert.ok(container.find((element) => element.textContent === markup));
    assert.ok(container.find((element) => element.textContent === `candidate ${markup}`));
    assert.equal(container.find((element) => element.tagName === 'img'), undefined);
  });

  test('never uses an HTML sink', async () => {
    const directory = new URL('../dashboard/', import.meta.url);
    for (const name of await fs.readdir(directory)) {
      if (!name.endsWith('.ts')) continue;
      const source = await fs.readFile(new URL(name, directory), 'utf8');
      assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/, name);
    }
  });
});

describe('dashboard projects view', () => {
  const card = (name: string, extra: Record<string, unknown> = {}) => ({
    identity: `git:${name}`, name, path: `/work/${name}`, harnesses: ['opencode2'], sessions: 1, memories: 2, workspace: null, lastActivity: null, ...extra,
  });
  const data = { truncated: false, cards: [card('Alpha', { workspace: 'Team <b>' }), card('beta', { memories: null, sessions: 3 })] };
  const shown = (query: string) => {
    const container = new FakeElement('div');
    renderProjects(container as unknown as HTMLElement, data, query, 'en');
    return container;
  };

  test('searches name, path, identity and workspace without regard to case', () => {
    const names = (query: string) => shown(query).findAll((element) => element.tagName === 'h3').map((element) => element.textContent);
    assert.deepEqual(names(''), ['Alpha', 'beta']);
    assert.deepEqual(names('ALPHA'), ['Alpha']);
    assert.deepEqual(names('/work/be'), ['beta']);
    assert.deepEqual(names('git:beta'), ['beta']);
    assert.deepEqual(names('team'), ['Alpha']);
    assert.match(shown('nothing').text, /No project matches/);
  });

  test('shows an unknown memory count as unknown, not as zero, and keeps markup as text', () => {
    const view = shown('');
    assert.match(view.text, /Memories: —/);
    assert.match(view.text, /Sessions: 3/);
    assert.ok(view.find((element) => element.textContent === 'Team <b>'));
    assert.match(view.text, /2 of 2 projects/);
  });
});

describe('dashboard cache view', () => {
  const event = (id: string, extra: Record<string, unknown> = {}) => ({
    id, time: 1_000, input: 100, read: 900, write: 0, hit: 0.9, severity: 'stable' as const, cause: null, turn: id, limit: 10_000, estimated: false, drop: false, provider: 'anthropic', model: 'model-a', ...extra,
  });
  const events = [
    event('m1', { turn: 't1', severity: 'info', cause: 'first_message' }),
    event('m2', { turn: 't1', severity: 'bust', cause: 'a_reason_added_later', read: 100 }),
    event('m3', { drop: true }),
  ];
  const handlers = { select: () => undefined, toggle: () => undefined, show: () => undefined };
  const fake = (element: HTMLElement) => element as unknown as FakeElement;

  test('marks the selected card and says when nothing was read from the cache', () => {
    let chosen = '';
    const card = (id: string, extra: Record<string, unknown> = {}) => ({ id, harness: 'opencode2' as const, managed: true, title: `<i>${id}</i>`, subagent: false, lastActivity: null, events: 2, busts: 1, ratio: 0.5, neutral: false, ...extra });
    const view = fake(renderCacheCards([card('ses_a'), card('ses_b', { ratio: null, busts: 0 })], 'ses_a', 'en', (id) => { chosen = id; }));
    const [first, second] = view.findAll((element) => element.tagName === 'button');
    assert.deepEqual([first?.getAttribute('aria-pressed'), second?.getAttribute('aria-pressed')], ['true', 'false']);
    assert.match(first!.text, /<i>ses_a<\/i>.*50\.0%.*Events: 2.*Busts: 1/);
    assert.match(second!.text, /—.*no cache reads/);
    second!.emit('click');
    assert.equal(chosen, 'ses_b');
  });

  test('groups steps into turns that open, with causes in the page language or as recorded', () => {
    const closed = fake(renderSession('Title', events, { selected: 's', expanded: new Set(), step: '' }, 'de', handlers));
    const turn = closed.find((element) => element.getAttribute('aria-expanded') !== null)!;
    assert.equal(turn.getAttribute('aria-expanded'), 'false');
    assert.equal(closed.findAll((element) => element.getAttribute('data-step') !== null).length, 0);
    // The turn takes its tone and cause from the worst step.
    assert.ok(closed.find((element) => element.textContent === 'Ursache: a_reason_added_later'));
    const open = fake(renderSession('Title', events, { selected: 's', expanded: new Set(['t1']), step: 'm1' }, 'de', handlers));
    assert.deepEqual(open.findAll((element) => element.getAttribute('data-step') !== null).map((element) => element.getAttribute('data-step')), ['m2', 'm1']);
    assert.ok(open.find((element) => element.textContent === 'Ursache: Erste Nachricht (neue Sitzung)'));
  });

  test('draws one bar per step, with one tab stop', () => {
    let shown = '';
    const view = fake(renderTimeline(events, '', 'en', (step) => { shown = step.id; }));
    const bars = view.findAll((element) => element.tagName === 'button');
    assert.deepEqual(bars.map((bar) => bar.getAttribute('tabindex')), ['-1', '-1', '0']);
    assert.match(bars[2]!.getAttribute('aria-label')!, /Context reclaimed/);
    bars[1]!.emit('click');
    assert.equal(shown, 'm2');
  });
});

describe('dashboard config view', () => {
  const fake = (element: HTMLElement) => element as unknown as FakeElement;

  test('lists settings under their headings, with hidden and default values marked', () => {
    const row = (key: string, extra: Record<string, unknown>) => ({ key, group: 'memory' as const, show: 'value' as const, value: null, about: null, ...extra });
    const view = fake(renderConfigFile({
      state: 'ready', path: '/home/x/.config/cortexkit/magic-context.jsonc', truncated: false,
      rows: [row('embedding.model', { value: '<b>m</b>' }), row('embedding.api_key', { show: 'set' }), row('memory.enabled', { show: 'default', value: 'true', group: 'memory' })],
    }, 'en'));
    assert.ok(view.find((element) => element.textContent === 'Memory & search'));
    assert.ok(view.find((element) => element.textContent === '<b>m</b>'));
    assert.match(view.text, /embedding\.api_key set, hidden/);
    assert.match(view.text, /memory\.enabled true default/);
    assert.equal(view.find((element) => element.textContent === 'General'), undefined);
    assert.match(fake(renderConfigFile({ state: 'refused', path: '', rows: [], truncated: false }, 'en')).text, /symbolic link/);
  });

  test('opens a project and says how many have a file', () => {
    let chosen = '';
    const view = fake(renderConfigProjects({ projects: [{ id: 'abc', name: 'one', path: '/p/one', state: 'cannot_parse' }], projectCount: 5, truncated: false }, '', 'en', (id) => { chosen = id; }));
    assert.match(view.text, /1 of 5/);
    assert.match(view.text, /cannot be parsed/);
    view.find((element) => element.tagName === 'button')!.emit('click');
    assert.equal(chosen, 'abc');
  });
});

describe('dashboard logs view', () => {
  const entry = (id: number, extra: Record<string, unknown> = {}) => ({ id, at: '2026-12-25T10:00:00.000Z', level: null, component: 'general', session: null, text: `entry ${id}`, truncated: false, ...extra });
  const logs = (entries: ReturnType<typeof entry>[], extra: Record<string, unknown> = {}) => ({
    schemaVersion: 1 as const, observedAt: '2026-12-25T10:00:00.000Z', state: 'ready' as const, path: '/tmp/mc.log', cursor: '1-2-3', reset: false, skipped: false, entries, ...extra,
  });

  test('adds new entries, replaces the grown one, and starts over when told', () => {
    const merged = mergeLogs(logs([entry(1), entry(2)], { reset: true, skipped: true }), logs([entry(2, { text: 'grown' }), entry(3)]));
    assert.deepEqual(merged.entries.map((item) => item.text), ['entry 1', 'grown', 'entry 3']);
    assert.equal(merged.skipped, true);
    assert.deepEqual(mergeLogs(merged, logs([entry(9)], { reset: true })).entries.map((item) => item.id), [9]);
    assert.deepEqual(mergeLogs(merged, logs([])).entries.length, 3);
    const many = mergeLogs(logs(Array.from({ length: 500 }, (_, index) => entry(index))), logs([entry(500)]));
    assert.deepEqual([many.entries.length, many.entries[0]!.id], [500, 1]);
  });

  // A list of entries 40 high each unless said otherwise, whose top edge sits at 100 on the screen.
  const logList = () => {
    const list = {
      scrollTop: 0,
      children: [] as Array<{ id: number; getAttribute: (name: string) => string | null; getBoundingClientRect: () => { top: number; bottom: number } }>,
      getBoundingClientRect: () => ({ top: 100, bottom: 300 }),
    };
    const draw = (ids: number[], heights: Record<number, number> = {}) => {
      let above = 0;
      list.children = ids.map((id) => {
        const start = above;
        const height = heights[id] ?? 40;
        above += height;
        return {
          id,
          getAttribute: (name) => name === 'data-entry' ? String(id) : null,
          getBoundingClientRect: () => ({ top: 100 + start - list.scrollTop, bottom: 100 + start + height - list.scrollTop }),
        };
      });
    };
    const onScreen = (id: number) => list.children.find((child) => child.id === id)!.getBoundingClientRect().top - 100;
    return { element: list as unknown as HTMLElement, list, draw, onScreen };
  };

  test('keeps the entry being read in place when entries above it go or come', () => {
    const { element, list, draw, onScreen } = logList();
    draw([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    list.scrollTop = 210; // Entry 60 is at the top, 10 above the edge.
    const place = readPlace(element)!;
    assert.equal(onScreen(60), -10);
    // The cap drops the oldest entries while new ones arrive.
    draw([40, 50, 60, 70, 80, 90, 100, 110, 120, 130]);
    showPlace(element, place);
    assert.equal(onScreen(60), -10);
    // A read that reaches back adds older entries above, one of them tall.
    draw([5, 40, 50, 60, 70, 80], { 5: 500 });
    showPlace(element, place);
    assert.equal(onScreen(60), -10);
    // The list was off screen and starts at the top again.
    list.scrollTop = 0;
    showPlace(element, place);
    assert.equal(onScreen(60), -10);
  });

  test('shows the nearest entry that is left when the one being read is gone', () => {
    const { element, list, draw, onScreen } = logList();
    draw([10, 20, 30, 40, 50], { 20: 400 });
    list.scrollTop = 340; // Deep inside the tall entry 20.
    const place = readPlace(element)!;
    draw([30, 40, 50, 60, 70, 80, 90, 100, 110, 120]);
    showPlace(element, place);
    assert.equal(onScreen(30), 0);
    // Only older entries are left, for example when a filter hides the newer ones.
    draw([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    showPlace(element, place);
    assert.equal(onScreen(9), 0);
  });

  test('marks each drawn entry, so that it can be found again', () => {
    const drawn = renderLogEntries([entry(7), entry(8)], 'en').map((element) => element as unknown as FakeElement);
    assert.deepEqual(drawn.map((element) => element.getAttribute('data-entry')), ['7', '8']);
  });

  test('filters by text, session, and component, and shows log text as text', () => {
    const entries = [entry(1, { session: 'ses_a', component: 'historian', text: '<img src=x> Historian ran' }), entry(2, { session: 'ses_b' })];
    assert.deepEqual(filterLogs(entries, { search: 'HISTORIAN', session: '', component: '' }).map((item) => item.id), [1]);
    assert.deepEqual(filterLogs(entries, { search: '', session: 'ses_b', component: '' }).map((item) => item.id), [2]);
    assert.deepEqual(filterLogs(entries, { search: '', session: 'ses_b', component: 'historian' }), []);
    const view = renderLogEntries(entries, 'en').map((element) => element as unknown as FakeElement);
    assert.ok(view[0]!.find((element) => element.textContent === '<img src=x> Historian ran'));
    assert.equal(view[0]!.find((element) => element.tagName === 'img'), undefined);
  });
});

describe('dashboard page manifest', () => {
  test('declares a phone page without a new permission or a higher minimum version', async () => {
    const manifest = JSON.parse(await fs.readFile(new URL('../package.json', import.meta.url), 'utf8')).openchamber;
    assert.deepEqual(manifest.contributes.page, { entry: 'dashboard/index.html', title: 'Magic Context', mobile: true });
    assert.deepEqual(manifest.contributes.capabilities, ['notify']);
    assert.equal(manifest.engines.openchamber, '>=2.10.2');
    await fs.access(new URL('../dashboard/index.html', import.meta.url));
  });
});
