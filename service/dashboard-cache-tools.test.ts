// The Cache view lists the Claude Code and Codex sessions among the OpenCode ones, as dashboard v0.21.7 does.
import assert from 'node:assert/strict';
import { describe, test, type TestContext } from 'node:test';
import { cacheView } from '../dashboard/controller-cache.js';
import { envelope, openView, settle, type Ask } from './dashboard-view-harness.js';
import type { FakeElement } from './fake-dom.js';

Object.assign(globalThis, { ResizeObserver: class { observe(): void {} } });

const at = (minute: number) => `2026-01-01T12:0${minute}:00.000Z`;

const openCode = { id: 'ses_oc', harness: 'opencode2', title: 'An OpenCode title', subagent: false, lastActivity: at(2), events: 2, busts: 0, ratio: 0.9, neutral: false };
const toolCard = (harness: 'claude_code' | 'codex', id: string, minute: number, extra: object = {}) =>
  ({ harness, id, folder: `folder-${id}`, lastActivity: at(minute), managed: true, events: 3, busts: 1, ratio: 0.5, neutral: false, ...extra });
const TOOLS = [toolCard('claude_code', 'cc-one', 3), toolCard('codex', 'cx-one', 1), toolCard('codex', 'cx-other', 0, { managed: false, folder: '' })];

const step = (id: string, extra: object = {}) => ({ id, time: Date.parse(at(0)), input: 10, read: 1_000, write: 0, hit: 1, severity: 'stable', cause: null,
  turn: id, limit: 200_000, estimated: false, drop: false, provider: null, model: 'model-a', ...extra });

/** No session in either list. */
const empty = (tools: object) => ({ path }: Ask): object => path === '/dashboard/cache/sessions' ? { ...envelope, sessions: [] }
  : { ...envelope, state: 'partial', sessions: [], unmanaged: 0, absent: [], pendingFiles: 0, pendingBytes: 0, truncated: false, ...tools };

const service = (tools: { state?: string } = {}) => ({ path, query }: Ask): object => {
  if (path === '/dashboard/cache/sessions') return { ...envelope, sessions: [openCode] };
  if (path === '/dashboard/cache/events') return { ...envelope, session: query.session, events: [step('oc-1')] };
  if (path === '/dashboard/cache/tools/events') {
    const unmanaged = query.session === 'cx-other';
    return { ...envelope, harness: query.harness, session: query.session,
      events: [step('t-1'), step('t-2', unmanaged ? { drop: true, managed: false } : {})] };
  }
  const found = TOOLS.filter((card) => (!query.harness || card.harness === query.harness) && (query.unmanaged || card.managed));
  return { ...envelope, ...tools, sessions: tools.state === 'missing' ? null : found, unmanaged: 0, absent: [], pendingFiles: 0, pendingBytes: 0, truncated: false };
};

type Opened = Awaited<ReturnType<typeof openView>>;
const cards = (view: Opened) => view.byClass('cache-card');
const inside = (element: FakeElement, name: string) => element.find((node) => node.className.split(' ').includes(name));
const names = (view: Opened) => cards(view).map((card) => inside(card, 'cache-card-name')!.text);
const choose = async (view: Opened, label: string) => {
  view.root().find((node) => node.getAttribute('role') === 'option' && node.textContent === label)!.emit('click');
  await settle();
};
const paths = (asked: Ask[]) => asked.map(({ path }) => path).sort();

describe('Claude Code and Codex in the Cache view', () => {
  test('mixes them with the OpenCode sessions, newest activity first, and selects the newest of all', async () => {
    const view = await openView(cacheView, service());
    assert.deepEqual(names(view), ['folder-cc-one', 'An OpenCode title', 'folder-cx-one']);
    assert.deepEqual(cards(view).map((card) => inside(card, 'pill')!).map((pill) => [pill.textContent, pill.getAttribute('title'), pill.className.split(' ')[1]]),
      [['CC', 'Claude Code', 'blue'], ['OC2', 'OpenCode 2', 'amber'], ['Codex', 'Codex', 'green']]);
    assert.equal(cards(view)[0]!.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(view.asked().filter(({ path }) => path.endsWith('events')),
      [{ path: '/dashboard/cache/tools/events', query: { harness: 'claude_code', session: 'cc-one', limit: '200' } }]);
    assert.equal(view.byClass('cache-chart-name')[0]!.textContent, 'folder-cc-one');
  });

  test('reads an OpenCode session from its own route when its card is chosen', async () => {
    const view = await openView(cacheView, service());
    view.asked();
    await view.click('cache-session-opencode2:ses_oc');
    assert.deepEqual(view.asked(), [{ path: '/dashboard/cache/events', query: { session: 'ses_oc', limit: '200' } }]);
  });

  test('names the tools in the Harness menu, and reads only what the choice can list', async () => {
    const view = await openView(cacheView, service());
    assert.deepEqual(view.root().findAll((node) => node.getAttribute('role') === 'option').map((node) => node.textContent).slice(5),
      ['Harness: All', 'OpenCode', 'OpenCode 2', 'Claude Code', 'Codex']);
    view.asked();
    await choose(view, 'Codex');
    const codex = view.asked();
    assert.deepEqual(paths(codex), ['/dashboard/cache/tools', '/dashboard/cache/tools/events']);
    assert.equal(codex.find(({ path }) => path === '/dashboard/cache/tools')!.query.harness, 'codex');
    assert.deepEqual(names(view), ['folder-cx-one']);
    await choose(view, 'OpenCode');
    const only = view.asked();
    assert.deepEqual(paths(only), ['/dashboard/cache/events', '/dashboard/cache/sessions']);
    assert.equal(only.find(({ path }) => path === '/dashboard/cache/sessions')!.query.harness, 'opencode');
    assert.deepEqual(names(view), ['An OpenCode title']);
  });

  test('lists unmanaged sessions of the tools only with Show unmanaged, marks them, and claims no reclaim in them', async () => {
    const view = await openView(cacheView, service());
    assert.equal(view.asked().find(({ path }) => path === '/dashboard/cache/tools')!.query.unmanaged, undefined);
    await view.click('cache-unmanaged');
    assert.equal(view.asked().find(({ path }) => path === '/dashboard/cache/tools')!.query.unmanaged, '1');
    // Without a folder, the card is named by its session.
    assert.deepEqual(names(view), ['folder-cc-one', 'An OpenCode title', 'folder-cx-one', 'cx-other']);
    assert.deepEqual(cards(view).map((card) => inside(card, 'cache-card-unmanaged')?.textContent ?? null), [null, null, null, 'unmanaged']);
    await view.click('cache-session-codex:cx-other');
    assert.equal(view.byClass('ctx-drop-line')[0]!.getAttribute('aria-label'), 'Prompt tokens dropped — jump to step');
  });

  // The dashboard filters only sessions of other tools by whether Magic Context manages them.
  test('keeps the sessions of OpenCode and OpenCode 2 in the list with Show unmanaged off and on', async () => {
    const older = { ...openCode, id: 'ses_v1', harness: 'opencode', title: 'An OpenCode 1 title', lastActivity: at(4) };
    const view = await openView(cacheView, (ask) => ask.path === '/dashboard/cache/sessions' ? { ...envelope, sessions: [older, openCode] } : service()(ask));
    const managed = ['An OpenCode 1 title', 'folder-cc-one', 'An OpenCode title', 'folder-cx-one'];
    assert.deepEqual(names(view), managed);
    await view.click('cache-unmanaged');
    assert.deepEqual(names(view), [...managed, 'cx-other']);
    await view.click('cache-unmanaged');
    assert.deepEqual(names(view), managed);
  });

  test('reads both lists on the timer', async () => {
    const view = await openView(cacheView, service());
    view.asked();
    await view.view.poll!();
    await settle();
    assert.deepEqual(paths(view.asked()).filter((path) => !path.endsWith('events')), ['/dashboard/cache/sessions', '/dashboard/cache/tools']);
  });

  test('takes absent session folders as no sessions, not as a failed read', async () => {
    const view = await openView(cacheView, service({ state: 'missing' }));
    assert.deepEqual(names(view), ['An OpenCode title']);
    assert.deepEqual(view.view.resources().map((resource) => resource.failure), [null, null, null]);
  });

  test('keeps the Show unmanaged choice for the next load of the page, as dashboard v0.21.7 does', async () => {
    const kept = new Map<string, unknown>();
    const asksUnmanaged = (view: Opened) => view.asked().filter(({ path }) => path === '/dashboard/cache/tools').map(({ query }) => query.unmanaged ?? '');
    const pressed = (view: Opened) => view.byFocus('cache-unmanaged')!.getAttribute('aria-pressed');
    const first = await openView(cacheView, service(), kept);
    await first.click('cache-unmanaged');
    const next = await openView(cacheView, service(), kept);
    assert.deepEqual([asksUnmanaged(next), pressed(next)], [['1'], 'true']);
    await next.click('cache-unmanaged');
    const last = await openView(cacheView, service(), kept);
    assert.deepEqual([asksUnmanaged(last), pressed(last), kept.size], [[''], 'false', 0]);
  });

  test('reads and switches as before where OpenChamber keeps nothing', async () => {
    const view = await openView(cacheView, service(), null);
    assert.deepEqual(names(view), ['folder-cc-one', 'An OpenCode title', 'folder-cx-one']);
    await view.click('cache-unmanaged');
    assert.equal(names(view).length, 4);
  });

  test('tells the sessions of two tools with the same ID apart, as dashboard v0.21.7 does', async () => {
    const twins = [toolCard('claude_code', 'twin', 3), toolCard('codex', 'twin', 1)];
    const view = await openView(cacheView, (ask) => ask.path === '/dashboard/cache/tools'
      ? { ...envelope, sessions: twins.filter((card) => !ask.query.harness || card.harness === ask.query.harness), unmanaged: 0, absent: [], pendingFiles: 0, pendingBytes: 0, truncated: false }
      : service()(ask));
    const pressed = () => cards(view).map((card) => card.getAttribute('aria-pressed'));
    const steps = () => view.asked().filter(({ path }) => path.endsWith('events')).map(({ query }) => query.harness);
    assert.deepEqual([pressed(), steps()], [['true', 'false', 'false'], ['claude_code']]);
    await view.click('cache-session-codex:twin');
    assert.deepEqual([pressed(), steps()], [['false', 'false', 'true'], ['codex']]);
    await choose(view, 'Claude Code');
    assert.deepEqual([pressed(), steps()], [['true'], ['claude_code']]);
  });

  /** The lists as they change: `listed` names the tool cards, `empty` the sessions without steps. */
  const changing = () => {
    const now = { listed: TOOLS, empty: new Set<string>(), pendingFiles: 0, failed: false };
    return { now, answer: (ask: Ask): object | null => {
      if (ask.path === '/dashboard/cache/sessions') return now.failed ? null : { ...envelope, sessions: [openCode] };
      if (ask.path === '/dashboard/cache/tools') {
        return { ...envelope, sessions: now.listed.filter((card) => card.managed), unmanaged: 0, absent: [], pendingFiles: now.pendingFiles, pendingBytes: 0, truncated: false };
      }
      const body = service()(ask) as { events: unknown[] };
      return now.empty.has(ask.query.session!) ? { ...body, events: [] } : body;
    } };
  };
  const selectedName = (view: Opened) => view.byClass('cache-chart-name')[0]?.textContent ?? null;
  /** What Refresh does. */
  const reread = async (view: Opened) => {
    await Promise.all(view.view.resources().map((resource) => resource.reload()));
    await settle();
  };
  const without = (id: string) => TOOLS.filter((card) => card.id !== id);

  test('selects the newest session when the selected one is gone, on the timer too', async (context) => {
    const { now, answer } = changing();
    const view = await openView(cacheView, answer);
    assert.equal(selectedName(view), 'folder-cc-one');
    now.listed = without('cc-one');
    now.empty.add('cc-one');
    // A session that left the list is read again 10 seconds after its last read.
    const real = Date.now.bind(Date);
    context.mock.method(Date, 'now', () => real() + 11_000);
    await view.view.poll!();
    await settle();
    assert.equal(selectedName(view), 'An OpenCode title');
    assert.deepEqual(cards(view).map((card) => card.getAttribute('aria-pressed')), ['true', 'false']);
    assert.equal(view.byClass('empty-state').length, 0);
  });

  test('keeps a selected session that newer ones pushed out of the list', async () => {
    const { now, answer } = changing();
    const view = await openView(cacheView, answer);
    now.listed = without('cc-one');
    await reread(view);
    assert.equal(selectedName(view), 'folder-cc-one');
  });

  test('keeps the selection while files are unread or a list read failed', async () => {
    const { now, answer } = changing();
    const view = await openView(cacheView, answer);
    now.listed = without('cc-one');
    now.empty.add('cc-one');
    now.pendingFiles = 1;
    await reread(view);
    assert.equal(selectedName(view), null);
    assert.deepEqual(cards(view).map((card) => card.getAttribute('aria-pressed')), ['false', 'false']);
    now.pendingFiles = 0;
    now.failed = true;
    await reread(view);
    assert.deepEqual(cards(view).map((card) => card.getAttribute('aria-pressed')), ['false', 'false']);
    now.failed = false;
    await reread(view);
    assert.equal(selectedName(view), 'An OpenCode title');
  });

  test('says that files are still unread, and does not claim that there are no events', async () => {
    const view = await openView(cacheView, empty({ pendingFiles: 2 }));
    assert.deepEqual(view.byClass('cache-scan-note').map((note) => note.textContent), ['Still reading session files. Some sessions can be missing.']);
    assert.equal(view.byClass('empty-state').length, 0);
  });

  test('says with another line that a scan limit leaves older files out', async () => {
    const view = await openView(cacheView, empty({ truncated: true }));
    assert.deepEqual(view.byClass('cache-scan-note').map((note) => note.textContent), ['A scan limit leaves some older session files out.']);
    assert.equal(view.byClass('empty-state').length, 1);
  });

  test('says where cache data is read from when there is none', async () => {
    const view = await openView(cacheView, ({ path }) => path === '/dashboard/cache/sessions' ? { ...envelope, sessions: [] }
      : { ...envelope, sessions: [], unmanaged: 0, absent: [], pendingFiles: 0, pendingBytes: 0, truncated: false });
    assert.equal(view.byClass('empty-state-small')[0]!.textContent, 'Cache data is read from OpenCode, Claude Code, and Codex sessions');
  });

  const LIST = '/dashboard/cache/tools';
  /** A storage that answers its read only when the test says so. */
  const slowStorage = () => {
    let answer!: (value: unknown) => void;
    const pending = new Promise((resolve) => { answer = resolve; });
    return { kept: new (class extends Map<string, unknown> { override get() { return pending; } })(), answer };
  };
  /** Opens the view on that storage and lets one second pass. `lists` names the choice of each tool list. */
  const openSlow = async (context: TestContext, kept: Map<string, unknown>) => {
    context.mock.timers.enable({ apis: ['setTimeout'] });
    const lists: string[] = [];
    const opening = openView(cacheView, (ask) => {
      if (ask.path === LIST) lists.push(ask.query.unmanaged ?? '');
      return service()(ask);
    }, kept);
    await settle();
    context.mock.timers.tick(999);
    await settle();
    assert.deepEqual(lists, [], 'before the second is over');
    context.mock.timers.tick(1);
    await settle();
    assert.deepEqual(lists, [''], 'after one second, with the choice off');
    return { view: await opening, lists };
  };
  const pressed = (view: Opened) => view.byFocus('cache-unmanaged')!.getAttribute('aria-pressed');

  test('waits 1 second at most for the kept Show unmanaged choice, and then shows the timeline', async (context) => {
    const { view } = await openSlow(context, slowStorage().kept);
    assert.deepEqual([selectedName(view), view.byClass('ctx-bar').length, pressed(view)], ['folder-cc-one', 2, 'false']);
  });

  test('takes a kept choice that comes later, when the user made none, and reads the list again', async (context) => {
    const { kept, answer } = slowStorage();
    const { view, lists } = await openSlow(context, kept);
    answer(true);
    await settle();
    assert.deepEqual([lists, pressed(view), names(view).length, selectedName(view)], [['', '1'], 'true', 4, 'folder-cc-one']);
  });

  test('keeps the choice of the user when the kept one comes later', async (context) => {
    const { kept, answer } = slowStorage();
    const { view, lists } = await openSlow(context, kept);
    await view.click('cache-unmanaged');
    await view.click('cache-unmanaged');
    answer(true);
    await settle();
    assert.deepEqual([lists, pressed(view), names(view).length], [['', '1', ''], 'false', 3]);
  });

  test('reads the list for a late kept choice on return, when the view was left', async (context) => {
    const { kept, answer } = slowStorage();
    const { view, lists } = await openSlow(context, kept);
    view.view.leave?.();
    answer(true);
    await settle();
    assert.deepEqual(lists, [''], 'nothing is sent for a view that is not on screen');
    await reread(view);
    assert.deepEqual([lists, pressed(view), names(view).length], [['', '1'], 'true', 4]);
  });

  /** A selected Claude Code session, whose steps the next read answers with `steps`. Codex keeps its sessions. */
  const afterRead = async (state: 'missing' | 'unsupported' | null) => {
    let changed = false;
    const view = await openView(cacheView, (ask) => {
      if (!changed) return service()(ask);
      if (ask.path === '/dashboard/cache/tools') {
        return { ...envelope, sessions: TOOLS.filter((card) => card.harness === 'codex' && card.managed), unmanaged: 0, absent: ['claude_code'], pendingFiles: 0, pendingBytes: 0, truncated: false };
      }
      if (ask.path !== '/dashboard/cache/tools/events' || ask.query.harness !== 'claude_code') return service()(ask);
      return state && { ...envelope, state, harness: ask.query.harness, session: ask.query.session, events: [] };
    });
    changed = true;
    await reread(view);
    return view;
  };
  const failures = (view: Opened) => view.view.resources().map((resource) => resource.failure);

  test('selects the newest session when the session folder of the selected one is removed', async () => {
    const view = await afterRead('missing');
    assert.deepEqual([selectedName(view), failures(view), view.byClass('empty-state').length], ['An OpenCode title', [null, null, null], 0]);
  });

  test('keeps the selected session and its old steps when the read of its steps fails otherwise', async () => {
    for (const [state, failure] of [['unsupported', 'unsupported'], [null, 'error']] as const) {
      const view = await afterRead(state);
      assert.deepEqual([selectedName(view), view.byClass('ctx-bar').length, failures(view)], ['folder-cc-one', 2, [null, null, failure]]);
    }
  });

  test('sends the next storage write only after the one before it ended, and keeps the last choice', async () => {
    const started: string[] = [];
    const open: Array<(error?: Error) => void> = [];
    let stored = false;
    const write = (name: string, value: boolean) => new Promise<void>((resolve, reject) => {
      started.push(name);
      open.push((error) => {
        if (error) return reject(error);
        stored = value;
        resolve();
      });
    });
    const kept = new (class extends Map<string, unknown> {
      override set() { return write('set', true) as never; }
      override delete() { return write('delete', false) as never; }
    })();
    const end = async (error?: Error) => { open.shift()!(error); await settle(); };
    const view = await openView(cacheView, service(), kept);
    for (let turn = 0; turn < 3; turn += 1) await view.click('cache-unmanaged');
    assert.deepEqual(started, ['set'], 'the later writes wait for the first');
    await end(new Error('HOST_ERROR'));
    assert.deepEqual(started, ['set', 'delete'], 'a failed write does not stop the next');
    await end();
    await end();
    assert.deepEqual([started, stored, pressed(view)], [['set', 'delete', 'set'], true, 'true']);
  });
});
