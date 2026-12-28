// Runs panel/main.ts itself on the fake DOM, with a host that a test answers. All data is invented.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { afterEach, describe, mock, test } from 'node:test';
import { cardText } from '../card-copy.js';
import { cardContents } from '../card-view.js';
import { commandText } from '../command-view.js';
import { replyText } from '../reply-view.js';
import type { CommandReplies, CommandReply, DiagnosticsResponse } from '../shared.js';
import { cost, liveSnapshot, repository, savedSnapshot } from './card-fixtures.js';
import { FakeElement, installFakeDocument } from './fake-dom.js';
import { fakeClock } from './fake-clock.js';
import { fakeFrames } from './fake-frames.js';

const module = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`;
const STUBS: Record<string, string> = {
  '@openchamber/sdk': module('export const connectHost = () => globalThis.panelHost;'),
  '@openchamber/sdk/ui': module(`export const applyHostReady = () => {};
    const handle = () => ({ update() {} });
    export const mountBadge = handle; export const mountButton = handle;
    export const mountTabs = (_element, options) => { globalThis.panelTab = options.onChange; return handle(); };`),
};
registerHooks({
  resolve: (specifier, context, next) => context.parentURL?.includes('/panel/main.') && STUBS[specifier]
    ? { url: STUBS[specifier], shortCircuit: true }
    : next(specifier, context),
});

const reply = (text: string, value: Partial<CommandReply> = {}): CommandReply =>
  ({ id: '1', command: 'flush', kind: 'result', failed: false, text, truncated: false, seenAt: '2026-01-02T10:00:00.000Z', ...value });
const replies = (list: CommandReply[], channel: CommandReplies['channel'] = 'ready', sessionId = 'ses_one'): CommandReplies =>
  ({ schemaVersion: 1, sessionId, channel, replies: list });

let frames = 0;
/** The reads of cost and repository: they fail unless a test answers them. */
type Extra = (path: string, sessionId: string) => Promise<{ status: number; body: string }>;
const failing: Extra = () => Promise.resolve({ status: 500, body: '{}' });
let extra: Extra = failing;
/** Answers both with invented values, and records who was asked. */
const answerExtra = (asked: string[] = []): void => {
  extra = (path, sessionId) => {
    asked.push(`${path} ${sessionId}`);
    return Promise.resolve({ status: 200, body: JSON.stringify(path === '/cost' ? cost({ sessionId }) : repository({ sessionId })) });
  };
};
afterEach(() => { mock.restoreAll(); extra = failing; });

/** A number is the status of a read that fails, and a promise is a read that the test ends later. */
type Snapshot = DiagnosticsResponse | number | Promise<DiagnosticsResponse | number>;

/** Wraps the test host, to make it a host that answers less. */
type Host = (host: Record<string, unknown>) => unknown;

const openPanel = async (snapshot: (sessionId: string) => Snapshot = (sessionId) => liveSnapshot({ sessionId }), session: { id: string } | null = { id: 'ses_one' }, wrap: Host = (host) => host) => {
  installFakeDocument();
  const root = new FakeElement('main');
  const listeners = new Map<string, () => void>();
  Object.assign(globalThis.document, { documentElement: new FakeElement('html'), querySelector: () => root, visibilityState: 'visible', addEventListener: (type: string, listener: () => void) => { listeners.set(type, listener); } });
  const timers: Array<{ delay: number; tick: () => void }> = [];
  const clock = fakeClock();
  mock.method(Date, 'now', clock.now);
  const snapshots: string[] = [];
  const opened: string[] = [];
  const drawing = fakeFrames();
  const reads: Array<{ query: Record<string, string>; answer: (status: number, body: unknown) => void }> = [];
  let ready: (context: object) => void = () => undefined;
  let changeSession: (next: { id: string } | null) => void = () => undefined;
  let directory: (next: string) => void = () => undefined;
  let item: (next: unknown) => void = () => undefined;
  const resize: Array<() => void> = [];
  Object.assign(globalThis, {
    window: { requestAnimationFrame: drawing.request, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, setInterval: (tick: () => void, delay: number) => timers.push({ delay, tick }), clearInterval: () => undefined, addEventListener: (type: string, listener: () => void) => { if (type === 'resize') resize.push(listener); } },
    panelHost: {
      onReady: (listener: typeof ready) => { ready = listener; },
      onSession: (listener: typeof changeSession) => { changeSession = listener; },
      onDirectory: (listener: typeof directory) => { directory = listener; return () => undefined; },
      onItem: (listener: typeof item) => { item = listener; return () => undefined; },
      openSurface: (surface: string) => { opened.push(surface); return surface === 'diff' ? Promise.reject(new Error('UNSUPPORTED')) : Promise.resolve(); },
      serviceRequest: ({ path, query }: { path: string; query: Record<string, string> }) => path === '/cost' || path === '/repository' ? extra(path, query.sessionId!) : path === '/replies'
        ? new Promise((resolve) => { reads.push({ query, answer: (status, body) => resolve({ status, body: JSON.stringify(body) }) }); })
        : path === '/snapshot'
          ? Promise.resolve(snapshots.push(query.sessionId!)).then(() => snapshot(query.sessionId!)).then((next) => typeof next === 'number' ? { status: next, body: '{}' } : { status: 200, body: JSON.stringify(next) })
          : Promise.resolve({ status: 500, body: '{}' }),
      dispose: () => undefined,
    },
  });
  Object.assign(globalThis, { panelHost: wrap((globalThis as unknown as { panelHost: Record<string, unknown> }).panelHost) });
  frames += 1;
  await import(`../panel/main.ts?frame=${frames}`);
  const settle = async () => { for (let turn = 0; turn < 4; turn += 1) await new Promise((resolve) => setImmediate(resolve)); };
  ready({ locale: 'en', directory: '/invented/project', session });
  await settle();
  drawing.draw();
  return {
    drawing,
    root, reads, snapshots, opened,
    advance: async (ms: number) => { clock.advance(ms); drawing.draw(); await settle(); },
    /** The next regular read of the snapshot: its interval passes and the 1 second timer ticks. */
    nextRead: async () => { clock.advance(15_000); for (const timer of timers) if (timer.delay === 1_000) timer.tick(); drawing.draw(); await settle(); },
    second: async () => { clock.advance(1_000); for (const timer of timers) if (timer.delay === 1_000) timer.tick(); drawing.draw(); await settle(); },
    theme: async (fontSize: string) => { ready({ locale: 'en', directory: '/invented/project', session, theme: { tokens: { fontSize } } }); await settle(); },
    style: () => (globalThis.document.documentElement as unknown as FakeElement).style,
    text: () => root.text,
    locale: async (locale: string) => { ready({ locale, directory: '/invented/project', session }); await settle(); },
    answer: async (index: number, status: number, body: unknown) => { reads[index]!.answer(status, body); await settle(); },
    poll: async () => { for (const timer of timers) if (timer.delay === 5_000) timer.tick(); drawing.draw(); await settle(); },
    tab: async (id: string) => { (globalThis as unknown as { panelTab: (id: string) => void }).panelTab(id); await settle(); },
    session: async (id: string) => { changeSession({ id }); await settle(); },
    /** A new directory reads the snapshot again and draws the page again. */
    directory: async (next: string) => { directory(next); await settle(); },
    item: async (next: unknown) => { item(next); await settle(); },
    resize: () => { for (const listener of resize) listener(); },
    /** The page comes into view again, which reads everything at once. */
    visible: async () => { listeners.get('visibilitychange')!(); await settle(); },
    settle,
  };
};

describe('command replies in the panel', () => {
  test('shows every reply in full, newest first, with headings without #', async () => {
    const panel = await openPanel();
    assert.deepEqual(panel.reads[0]!.query, { sessionId: 'ses_one' });
    const long = `## Magic Wrapup\n\n${'line\n'.repeat(20)}the last line`;
    await panel.answer(0, 200, replies([reply(long, { id: '2', command: 'wrapup' }), reply('an older reply')]));
    const text = panel.text();
    assert.ok(text.includes('the last line') && text.includes('an older reply') && text.indexOf('/ctx-wrapup') < text.indexOf('an older reply'), text);
    assert.ok(!text.includes('##'), text);
    assert.ok(panel.root.find((element) => element.className === 'mc-reply-heading' && element.textContent === 'Magic Wrapup'));
  });

  test('points /ctx-status at the card above it in one line, and does not repeat the card', async () => {
    const panel = await openPanel();
    await panel.answer(0, 200, replies([reply('', { command: 'status', kind: 'status' })]));
    const block = panel.root.find((element) => element.className === 'mc-reply')!;
    assert.deepEqual(block.findAll((element) => element.className === 'mc-reply-line').map((line) => line.textContent), [replyText('en').cardShows]);
    assert.ok(!block.text.includes('17.2%') && !block.text.includes('38 sections'), block.text);
    assert.ok(panel.root.find((element) => element.className.split(' ').includes('mc-context'))!.text.includes('17.2% · 34K'));
  });

  test('says why there is no reply text without a channel', async () => {
    const panel = await openPanel();
    await panel.answer(0, 200, replies([], 'none'));
    assert.ok(panel.text().includes(replyText('en').noChannel), panel.text());
  });

  test('says that the first read failed, instead of waiting forever', async () => {
    const panel = await openPanel();
    await panel.answer(0, 500, {});
    assert.ok(panel.text().includes(replyText('en').readFailed), panel.text());
  });

  test('says that Magic Context could not be checked', async () => {
    const panel = await openPanel();
    await panel.answer(0, 200, replies([], 'unchecked' as CommandReplies['channel']));
    assert.ok(panel.text().includes(replyText('en').unchecked), panel.text());
    assert.ok(!panel.text().includes(replyText('en').noChannel), panel.text());
  });

  test('keeps a shown reply after a failed read', async () => {
    const panel = await openPanel();
    await panel.answer(0, 200, replies([reply('kept reply')]));
    await panel.poll();
    await panel.answer(1, 500, {});
    assert.ok(panel.text().includes('kept reply'), panel.text());
  });

  test('reads only while the sidebar tab is visible, and one read at a time', async () => {
    const panel = await openPanel();
    await panel.poll();
    assert.equal(panel.reads.length, 1);
    await panel.answer(0, 200, replies([]));
    await panel.tab('diagnostics');
    await panel.poll();
    assert.equal(panel.reads.length, 1);
    await panel.tab('sidebar');
    assert.equal(panel.reads.length, 2);
    await panel.answer(1, 200, replies([]));
    Object.assign(globalThis.document, { visibilityState: 'hidden' });
    await panel.poll();
    assert.equal(panel.reads.length, 2);
  });

  test('does not show a late reply of another session', async () => {
    const panel = await openPanel();
    await panel.session('ses_two');
    await panel.answer(0, 200, replies([reply('late reply of one')]));
    assert.ok(!panel.text().includes('late reply'), panel.text());
    assert.equal(panel.reads[1]!.query.sessionId, 'ses_two');
  });

  test('keeps the reply block in the page while a snapshot refresh draws the rest again', async () => {
    const panel = await openPanel();
    for (const list of [[reply('kept in place')], []]) {
      await panel.poll();
      await panel.answer(panel.reads.length - 1, 200, replies(list));
      const block = panel.root.find((element) => element.className === 'mc-card' && element.text.startsWith(replyText('en').title))!;
      const content = block.parent!;
      const place = content.children.indexOf(block);
      let removed = 0;
      const remove = block.remove.bind(block);
      block.remove = () => { removed += 1; remove(); };
      await panel.session('ses_one');
      await panel.directory(`/invented/other-${list.length}`);
      assert.equal(removed, 0, `${list.length} replies`);
      assert.equal(content.children.indexOf(block), place);
      assert.equal(content.children.filter((element) => element.text.startsWith(replyText('en').title)).length, 1);
    }
  });

  test('draws again only when the replies change, so that a selected text stays', async () => {
    const panel = await openPanel();
    await panel.answer(0, 200, replies([reply('the same reply')]));
    const shown = panel.root.find((element) => element.className === 'mc-reply');
    await panel.poll();
    await panel.answer(1, 200, replies([reply('the same reply')]));
    assert.equal(panel.root.find((element) => element.className === 'mc-reply'), shown);
  });
});

const lines = (name: string, count: number): string => Array.from({ length: count }, (_, index) => `${name} ${index + 1}`).join('\n');

/** The parts of each reply in the panel, newest first. */
const folds = (panel: Awaited<ReturnType<typeof openPanel>>) => panel.root.findAll((element) => element.className.split(' ').includes('mc-reply')).map((block) => {
  const part = (name: string) => block.find((element) => element.className === name)!;
  return { block, preview: part('mc-reply-preview'), body: part('mc-reply-body'), toggle: part('mc-reply-toggle') };
});
const state = (panel: Awaited<ReturnType<typeof openPanel>>) => folds(panel).map(({ preview, body, toggle }) =>
  toggle.hidden ? 'whole' : body.hidden && !preview.hidden && toggle.getAttribute('aria-expanded') === 'false' ? 'folded'
    : !body.hidden && preview.hidden && toggle.getAttribute('aria-expanded') === 'true' ? 'open' : 'mixed');

describe('long replies in the panel', () => {
  const three = () => replies([reply(lines('new', 9), { id: '3' }), reply(lines('old', 2), { id: '2' }), reply('one line', { id: '1' })]);

  test('folds the newest reply after six lines and an older one after one, with a button that shows all and hides it again', async () => {
    const panel = await openPanel();
    await panel.answer(0, 200, three());
    assert.deepEqual(state(panel), ['folded', 'folded', 'whole']);
    const [newest, older] = folds(panel);
    assert.ok(!newest!.block.className.includes('mc-reply-older') && older!.block.className.includes('mc-reply-older'));
    assert.equal(newest!.toggle.tagName, 'button');
    assert.equal(newest!.toggle.textContent, replyText('en').showAll);
    newest!.toggle.emit('click');
    assert.deepEqual(state(panel), ['open', 'folded', 'whole']);
    assert.equal(newest!.toggle.textContent, replyText('en').showLess);
    assert.ok(newest!.body.text.includes('new 9'), newest!.body.text);
    newest!.toggle.emit('click');
    assert.deepEqual(state(panel), ['folded', 'folded', 'whole']);
  });

  test('names the command in the label of each "Show all" and "Show less" button', async () => {
    const panel = await openPanel();
    await panel.answer(0, 200, replies([reply(lines('new', 9), { id: '2', command: 'recomp' }), reply(lines('old', 2), { id: '1', command: null })]));
    const labels = () => folds(panel).map(({ toggle }) => toggle.getAttribute('aria-label'));
    const { showAll, showLess } = replyText('en');
    assert.deepEqual(labels(), [`${showAll}: /ctx-recomp`, `${showAll}: Magic Context`]);
    folds(panel)[0]!.toggle.emit('click');
    assert.deepEqual(labels(), [`${showLess}: /ctx-recomp`, `${showAll}: Magic Context`]);
    // The label starts with the words that show, so that a voice command finds the button.
    for (const { toggle } of folds(panel)) assert.ok(toggle.getAttribute('aria-label')!.startsWith(toggle.textContent));
  });

  test('folds a reply whose few lines wrap beyond the limit', async () => {
    const panel = await openPanel();
    await panel.answer(0, 200, replies([reply('one very long line')]));
    assert.deepEqual(state(panel), ['whole']);
    const [only] = folds(panel);
    Object.assign(only!.preview, { scrollHeight: 200, clientHeight: 100 });
    panel.resize();
    assert.deepEqual(state(panel), ['folded']);
  });

  test('keeps a reply open, and the focus on its button, after a refresh', async () => {
    const panel = await openPanel();
    await panel.answer(0, 200, three());
    folds(panel)[0]!.toggle.emit('click');
    folds(panel)[0]!.toggle.focus();
    await panel.directory('/invented/other');
    await panel.poll();
    await panel.answer(1, 200, replies([reply(lines('newer', 9), { id: '4' }), ...three().replies]));
    assert.deepEqual(state(panel), ['folded', 'open', 'folded', 'whole']);
    // The reply that the user reads is now an older one: it stays in sight.
    assert.equal(panel.root.find((element) => element.className === 'mc-older-list')!.hidden, false);
    assert.equal((document.activeElement as unknown as FakeElement), folds(panel)[1]!.toggle);
  });

  test('shows the reply that Open details in Work Status names fully open, once for each press', async () => {
    const panel = await openPanel();
    await panel.tab('diagnostics');
    await panel.item({ kind: 'link', identifier: 'reply-3-100' });
    await panel.poll();
    await panel.answer(0, 200, three());
    assert.deepEqual(state(panel), ['open', 'folded', 'whole']);
    folds(panel)[0]!.toggle.emit('click');
    // The host can give the same item again, as after a theme change.
    await panel.item({ kind: 'link', identifier: 'reply-3-100' });
    assert.deepEqual(state(panel), ['folded', 'folded', 'whole']);
    await panel.item({ kind: 'link', identifier: 'reply-3-101' });
    assert.deepEqual(state(panel), ['open', 'folded', 'whole']);
  });
});

describe('Open details and the scroll position', () => {
  /** What was scrolled into view: the ID of each reply, and where it was put. */
  const scrolled = () => (document as unknown as { scrolled: Array<{ element: FakeElement; options: { block?: string } }> }).scrolled
    .map(({ element, options }) => `${element.getAttribute('data-reply')}:${options.block}`);
  const two = () => replies([reply(lines('new', 9), { id: '3' }), reply('one line', { id: '2' })]);

  test('brings the named reply into view, once, also in a panel that already shows it', async () => {
    const panel = await openPanel();
    await panel.answer(0, 200, two());
    assert.deepEqual(scrolled(), []);
    await panel.item({ kind: 'link', identifier: 'reply-3-100' });
    assert.deepEqual(scrolled(), ['3:start']);
    // A refresh, a new reply and the same item again do not scroll.
    await panel.directory('/invented/other');
    await panel.poll();
    await panel.answer(panel.reads.length - 1, 200, replies([reply('newer', { id: '4' }), ...two().replies]));
    await panel.item({ kind: 'link', identifier: 'reply-3-100' });
    assert.deepEqual(scrolled(), ['3:start']);
  });

  test('brings the named reply into view when the panel reads it only after the item', async () => {
    const panel = await openPanel();
    await panel.item({ kind: 'link', identifier: 'reply-3-100' });
    assert.deepEqual(scrolled(), []);
    await panel.answer(0, 200, two());
    assert.deepEqual(scrolled(), ['3:start']);
  });

  test('does not scroll to a named reply of a session that was left', async () => {
    const panel = await openPanel();
    await panel.item({ kind: 'link', identifier: 'reply-3-100' });
    await panel.session('ses_two');
    // The read of the session that was left ends first, and the read of the new one follows it.
    await panel.answer(0, 200, two());
    await panel.answer(1, 200, replies([reply('other', { id: '3' })], 'ready', 'ses_two'));
    assert.ok(panel.text().includes('other'), panel.text());
    assert.deepEqual(scrolled(), []);
  });
});

describe('older replies in the panel', () => {
  const five = (newest = '5') => replies([reply('newest reply', { id: newest }), reply('reply four', { id: '4' }), reply('reply three', { id: '3' }), reply('reply two', { id: '2' }), reply('reply one', { id: '1' })]);
  type Panel = Awaited<ReturnType<typeof openPanel>>;
  const part = (panel: Panel, name: string) => panel.root.find((element) => element.className === name);
  /** The button and whether the older replies are shown, as the page and a screen reader have them. */
  const older = (panel: Panel) => {
    const button = part(panel, 'mc-older-toggle');
    const list = part(panel, 'mc-older-list');
    if (!button || !list) return null;
    assert.equal(button.tagName, 'button');
    assert.equal(list.hidden, button.getAttribute('aria-expanded') === 'false');
    return { label: button.textContent, open: !list.hidden, replies: list.findAll((element) => element.getAttribute('data-reply') !== null).map((element) => element.getAttribute('data-reply')) };
  };

  test('shows the newest reply, and the older ones behind one button that shows their number', async () => {
    const panel = await openPanel();
    await panel.answer(0, 200, five());
    assert.deepEqual(older(panel), { label: '4 older replies', open: false, replies: ['4', '3', '2', '1'] });
    assert.equal(panel.root.findAll((element) => element.getAttribute('data-reply') === '5').length, 1);
    part(panel, 'mc-older-toggle')!.emit('click');
    assert.equal(older(panel)!.open, true);
    part(panel, 'mc-older-toggle')!.emit('click');
    assert.equal(older(panel)!.open, false);
  });

  test('has no button for one reply, and names one older reply in the singular', async () => {
    const panel = await openPanel();
    await panel.answer(0, 200, replies([reply('only', { id: '1' })]));
    assert.equal(older(panel), null);
    await panel.poll();
    await panel.answer(1, 200, replies([reply('second', { id: '2' }), reply('only', { id: '1' })]));
    assert.equal(older(panel)!.label, '1 older reply');
  });

  test('keeps the older replies open, and the focus on the button, after a refresh, only in that session', async () => {
    const panel = await openPanel();
    await panel.answer(0, 200, five());
    part(panel, 'mc-older-toggle')!.emit('click');
    part(panel, 'mc-older-toggle')!.focus();
    await panel.poll();
    await panel.answer(1, 200, replies([reply('newer', { id: '6' }), ...five().replies]));
    assert.deepEqual(older(panel), { label: '5 older replies', open: true, replies: ['5', '4', '3', '2', '1'] });
    assert.equal((document.activeElement as unknown as FakeElement), part(panel, 'mc-older-toggle'));
    await panel.session('ses_two');
    await panel.answer(2, 200, replies(five().replies, 'ready', 'ses_two'));
    assert.equal(older(panel)!.open, false);
  });

  test('opens the older replies for an "Open details" item that names one of them', async () => {
    for (const before of [true, false]) {
      const panel = await openPanel();
      if (before) await panel.answer(0, 200, five());
      await panel.item({ kind: 'link', identifier: 'reply-3-100' });
      if (!before) await panel.answer(0, 200, five());
      assert.equal(older(panel)!.open, true, `replies read first: ${before}`);
      assert.deepEqual((document as unknown as { scrolled: Array<{ element: FakeElement }> }).scrolled.map(({ element }) => element.getAttribute('data-reply')), ['3']);
      // The user can close them again, and a refresh leaves them closed.
      part(panel, 'mc-older-toggle')!.emit('click');
      await panel.poll();
      await panel.answer(panel.reads.length - 1, 200, five('7'));
      assert.equal(older(panel)!.open, false);
    }
  });

  test('keeps them closed for an item that names the newest reply', async () => {
    const panel = await openPanel();
    await panel.answer(0, 200, five());
    await panel.item({ kind: 'link', identifier: 'reply-5-100' });
    assert.equal(older(panel)!.open, false);
  });

  test('opens the older replies when the open newest reply becomes one of them, and only at that moment', async () => {
    const long = (name: string, id: string) => reply(lines(name, 9), { id });
    const list = (...ids: string[]) => replies(ids.map((id) => long(`reply ${id}`, id)));
    const panel = await openPanel();
    const read = async (next: CommandReplies) => { await panel.poll(); await panel.answer(panel.reads.length - 1, 200, next); };
    await panel.answer(0, 200, list('2', '1'));
    // A newest reply that is folded moves away quietly.
    await read(list('3', '2', '1'));
    assert.equal(older(panel)!.open, false);
    folds(panel)[0]!.toggle.emit('click');
    await read(list('4', '3', '2', '1'));
    assert.equal(older(panel)!.open, true);
    // The user closes them, and no later reply opens them for the same one.
    part(panel, 'mc-older-toggle')!.emit('click');
    await read(list('5', '4', '3', '2', '1'));
    assert.equal(older(panel)!.open, false);
    // Opened and folded again: the user is not reading it.
    folds(panel)[0]!.toggle.emit('click');
    folds(panel)[0]!.toggle.emit('click');
    await read(list('6', '5', '4', '3', '2'));
    assert.equal(older(panel)!.open, false);
  });

  test('cuts an older reply whose line wraps once the list is open and the page can measure it', async () => {
    const panel = await openPanel();
    await panel.answer(0, 200, replies([reply('newest', { id: '2' }), reply('one very long line', { id: '1' })]));
    const [, wrapped] = folds(panel);
    assert.equal(wrapped!.toggle.hidden, true);
    Object.assign(wrapped!.preview, { scrollHeight: 40, clientHeight: 20 });
    part(panel, 'mc-older-toggle')!.emit('click');
    assert.equal(wrapped!.toggle.hidden, false);
  });
});

describe('the context row of the panel', () => {
  // Magic Context measured 34,400 tokens against 192,000 and saved both; live, it can send another limit.
  const measured = { inputTokens: 34_400, usagePercent: 100 * 34_400 / 192_000 };
  const saved = { ...measured, contextLimit: 192_000 };
  const row = async (snapshot: DiagnosticsResponse) => {
    const panel = await openPanel((sessionId) => ({ ...snapshot, sessionId }));
    const found = panel.root.find((element) => element.className === 'mc-row' && element.children[0]!.textContent === 'Context')!;
    return found.children[1]!.textContent;
  };

  test('shows the limit that the percentage was measured against, not another one that is sent live', async () => {
    assert.equal(await row(liveSnapshot({ usage: { ...measured, contextLimit: 200_000 }, context: saved })), '17.9% · 34.4K / 192K');
    assert.equal(await row(liveSnapshot({ usage: { ...measured, contextLimit: 192_000 }, context: saved })), '17.9% · 34.4K / 192K');
    // The database can be behind, and the limit that is sent live agrees.
    assert.equal(await row(liveSnapshot({ context: saved })), '17.2% · 34.4K / 200K');
  });

  test('shows no limit when none agrees with the percentage and the tokens', async () => {
    assert.equal(await row(liveSnapshot({ usage: { ...measured, contextLimit: 200_000 }, context: null })), '17.9% · 34.4K');
    assert.equal(await row(liveSnapshot({ usage: { ...measured, contextLimit: 200_000 }, context: { ...saved, contextLimit: 100_000 } })), '17.9% · 34.4K');
    assert.equal(await row(savedSnapshot({ context: { ...measured, contextLimit: 200_000 } })), '17.9% · 34.4K');
    // Before the first answer nothing was measured.
    assert.equal(await row(liveSnapshot({ usage: { inputTokens: 0, usagePercent: 0, contextLimit: 200_000 }, context: null })), '0.0% · 0');
  });

  test('shows the saved limit with the saved percentage', async () => {
    assert.equal(await row(savedSnapshot({ context: saved })), '17.9% · 34.4K / 192K');
  });
});

describe('a failed read of the panel', () => {
  const banner = (panel: Awaited<ReturnType<typeof openPanel>>) => panel.root.find((element) => element.className === 'mc-panel-note mc-status-error');

  test('is forgotten with its session and with its directory', async () => {
    for (const change of ['session', 'directory'] as const) {
      let reads = 0;
      // The first read fails, and the next one has not ended yet.
      const panel = await openPanel(() => (reads += 1) === 1 ? 500 : new Promise(() => undefined));
      assert.ok(banner(panel), panel.text());
      await (change === 'session' ? panel.session('ses_two') : panel.directory('/invented/other'));
      assert.equal(banner(panel), undefined, change);
    }
  });
});

describe('old values in the panel', () => {
  const old = cardText('en').old;
  const card = (panel: Awaited<ReturnType<typeof openPanel>>) => panel.root.find((element) => element.className.split(' ').includes('mc-context'))!;
  // The test host fails the command results, which would ask for a read of its own.
  const withCommands: Host = (host) => {
    const request = host.serviceRequest as (read: { path: string; query: Record<string, string> }) => unknown;
    return { ...host, serviceRequest: (read: { path: string; query: Record<string, string> }) => read.path === '/commands'
      ? Promise.resolve({ status: 200, body: JSON.stringify({ schemaVersion: 1, sessionId: read.query.sessionId, database: 'ready', recomp: { latest: null }, history: { latest: null }, dream: { latest: null }, queuedDrops: 0, embedding: { embedded: 0, sections: 0 }, requests: null }) })
      : request(read) };
  };
  const open = async (first: Snapshot) => {
    const source = { next: first };
    const panel = await openPanel(() => source.next, undefined, withCommands);
    return { panel, source };
  };

  test('reads once more 2 s after a first read that failed', async () => {
    const { panel, source } = await open(500);
    source.next = liveSnapshot();
    await panel.advance(1_999);
    assert.equal(panel.snapshots.length, 1);
    await panel.advance(1);
    assert.equal(panel.snapshots.length, 2);
    assert.ok(card(panel).text.includes('17.2%'), card(panel).text);
  });

  test('reads once more 2 s after the first read fails that follows a long time without drawing', async () => {
    const { panel, source } = await open(liveSnapshot());
    panel.drawing.hide();
    for (let second = 0; second < 60; second += 1) await panel.second();
    assert.equal(panel.snapshots.length, 1);
    source.next = 500;
    panel.drawing.show();
    await panel.advance(0);
    assert.equal(panel.snapshots.length, 2);
    assert.ok(card(panel).text.startsWith(old), card(panel).text);
    source.next = liveSnapshot();
    await panel.advance(2_000);
    assert.equal(panel.snapshots.length, 3);
    assert.ok(!card(panel).text.includes(old), card(panel).text);
  });

  test('says it when a normal read does not answer', async () => {
    const { panel, source } = await open(liveSnapshot());
    source.next = new Promise(() => undefined);
    await panel.nextRead();
    assert.equal(panel.snapshots.length, 2);
    // 15 s of interval, 2 s of delay and 3 s for the answer are the limit.
    await panel.advance(4_999);
    assert.ok(!card(panel).text.includes(old), card(panel).text);
    await panel.advance(1);
    assert.ok(card(panel).text.startsWith(old), card(panel).text);
  });
});

describe('the card at the top of the panel', () => {
  type Panel = Awaited<ReturnType<typeof openPanel>>;
  const content = (panel: Panel) => panel.root.find((element) => element.className === 'mc-content')!;
  const card = (panel: Panel) => panel.root.find((element) => element.className.split(' ').includes('mc-context'));
  /** The text of the card that Work Status makes of the same values. */
  const expected = (snapshot: DiagnosticsResponse | null, failed = false) => cardContents('ses_one', snapshot, failed, 'en', true, undefined, undefined, true).map((element) => (element as unknown as FakeElement).text).join(' ');
  const long = () => replies([reply(lines('new', 9), { id: '3' }), reply('one line', { id: '2' })]);
  const scrolls = () => (document as unknown as { scrolled: Array<{ element: FakeElement }> }).scrolled.map(({ element }) => element.getAttribute('data-reply'));

  test('shows what the card of Work Status shows, above the command replies, with and without a reply', async () => {
    for (const snapshot of [liveSnapshot(), savedSnapshot()]) {
      const panel = await openPanel(() => snapshot);
      for (const list of [replies([]), long()]) {
        await panel.poll();
        await panel.answer(panel.reads.length - 1, 200, list);
        assert.equal(content(panel).children[0], card(panel));
        assert.equal(card(panel)!.text, expected(snapshot));
        assert.ok(content(panel).text.indexOf(cardText('en').compactsAt.split(' ')[0]!) < content(panel).text.indexOf(replyText('en').title));
      }
      await panel.tab('diagnostics');
      assert.equal(card(panel), undefined);
    }
  });

  test('has its styles in the page', async () => {
    await openPanel();
    assert.match((document.head as unknown as FakeElement).find((element) => element.tagName === 'style')?.textContent ?? '', /\.mc-context \.mc-track \{/);
  });

  test('keeps the values after a failed read and marks them as old', async () => {
    let fail = false;
    const panel = await openPanel(() => fail ? 500 : liveSnapshot());
    fail = true;
    await panel.visible();
    await panel.advance(2_000);
    assert.ok(card(panel)!.text.startsWith(cardText('en').old), card(panel)!.text);
    assert.equal(card(panel)!.text, expected(liveSnapshot(), true));
  });

  test('says that it is loading, that nothing could be read, or that there is no response, and shows nothing without a session', async () => {
    let end: (next: number) => void = () => undefined;
    const panel = await openPanel(() => new Promise((resolve) => { end = resolve; }));
    assert.equal(card(panel)!.text, cardText('en').loading);
    end(500);
    await panel.settle();
    assert.equal(card(panel)!.text, cardText('en').unavailable);
    const fresh = await openPanel(() => liveSnapshot({ usage: { inputTokens: 0, usagePercent: 0 } }));
    assert.ok(card(fresh)!.text.includes(cardText('en').noResponse), card(fresh)!.text);
    const none = await openPanel(undefined, null);
    assert.equal(card(none), undefined);
  });

  test('does not draw the late values of a session that was left', async () => {
    const ends: Array<(next: DiagnosticsResponse) => void> = [];
    const panel = await openPanel(() => new Promise((resolve) => { ends.push(resolve); }));
    await panel.session('ses_two');
    ends[0]!(liveSnapshot({ sessionId: 'ses_one' }));
    await panel.settle();
    assert.equal(card(panel)!.text, cardText('en').loading);
  });

  test('stays in the page on a refresh, and is built again only when a value changes, so that a selected text stays', async () => {
    let snapshot = liveSnapshot();
    const panel = await openPanel(() => snapshot);
    const box = card(panel)!;
    let removed = 0;
    const remove = box.remove.bind(box);
    box.remove = () => { removed += 1; remove(); };
    const [first] = box.children;
    await panel.visible();
    assert.equal(box.children[0], first);
    snapshot = liveSnapshot({ usage: { inputTokens: 50_000, usagePercent: 25 } });
    await panel.visible();
    assert.equal(card(panel), box);
    assert.equal(removed, 0);
    assert.notEqual(box.children[0], first);
    assert.equal(box.text, expected(snapshot));
  });

  test('keeps the lines that did not change, so that a text selected in one of them stays', async () => {
    let tokens = 34_400;
    const live = () => liveSnapshot({ usage: { inputTokens: tokens, usagePercent: tokens / 2_000 } });
    const panel = await openPanel(() => live());
    const before = [...card(panel)!.children];
    tokens = 50_000;
    await panel.visible();
    const after = card(panel)!.children;
    assert.equal(card(panel)!.text, expected(live()));
    const kept = after.filter((element) => before.includes(element)).map((element) => element.className);
    // The context line and the legend show the tokens; the other lines do not.
    assert.equal(after.length - kept.length, 2, kept.join());
  });

  test('brings the reply that Open details names into view again once the card above it has its values', async () => {
    for (const result of [liveSnapshot(), 500]) {
      let end: (next: DiagnosticsResponse | number) => void = () => undefined;
      const panel = await openPanel(() => new Promise((resolve) => { end = resolve; }));
      await panel.item({ kind: 'link', identifier: 'reply-3-100' });
      await panel.answer(0, 200, long());
      assert.deepEqual(scrolls(), ['3']);
      end(result);
      await panel.settle();
      assert.deepEqual(scrolls(), ['3', '3']);
      // Later draws leave the scroll position alone.
      await panel.poll();
      await panel.answer(1, 200, replies([reply('newer', { id: '4' }), ...long().replies]));
      assert.deepEqual(scrolls(), ['3', '3']);
    }
  });
});

describe('the rows under the card', () => {
  const labels = (panel: Awaited<ReturnType<typeof openPanel>>, className: string) =>
    panel.root.findAll((element) => element.className === className).map((element) => element.textContent);
  const rows = (panel: Awaited<ReturnType<typeof openPanel>>) => panel.root.findAll((element) => element.className === 'mc-row-label').map((element) => element.textContent);
  const doubled = ['Compartments', 'Historian', 'Stored memories', 'Queued operations', 'Session notes', 'Threshold'];
  // A card shows a token count in fewer digits than its row, and shows no limit, no idle Dreamer, and no memory blocks.
  const kept = ['Context', 'Last input tokens', 'Cache read', 'Cache write', 'System', 'Conversation', 'Memories', 'Tool calls', 'Tool definitions', 'Activity', 'Updated', 'Cache TTL'];

  test('leaves out the rows that the card shows with the same value, and keeps the others', async () => {
    const panel = await openPanel();
    for (const label of doubled) assert.ok(!rows(panel).includes(label), label);
    for (const label of kept) assert.ok(rows(panel).includes(label), label);
    assert.ok(!labels(panel, 'mc-section-title').includes('Historian'));
    assert.ok(!labels(panel, 'mc-section-title').includes('Status'));
    const card = panel.root.find((element) => element.className.split(' ').includes('mc-context'))!.text;
    for (const value of ['38 sections', '0 queued', '12 memories', '4 notes', 'Historian idle', 'Compacts at 65%']) assert.ok(card.includes(value), value);
  });

  test('keeps the threshold row when compaction is off, because the card then shows no threshold', async () => {
    const panel = await openPanel((sessionId) => liveSnapshot({ sessionId, cache: { compactionEnabled: false } }));
    assert.ok(panel.text().includes(cardText('en').compactionOff), panel.text());
    assert.ok(rows(panel).includes('Threshold'), panel.text());
  });

  test('keeps those rows without a session, where there is no card', async () => {
    const panel = await openPanel(undefined, null);
    for (const label of doubled) assert.ok(rows(panel).includes(label), label);
  });
});

describe('names in the panel', () => {
  type Panel = Awaited<ReturnType<typeof openPanel>>;
  // Every name with its value: the lines and the legend of the card, and the rows of the sections.
  const named = (panel: Panel) => [['mc-item', 'mc-name', 'mc-figure'], ['mc-key', 'mc-key-name', 'mc-key-value'], ['mc-row', 'mc-row-label', 'mc-row-value']]
    .flatMap(([box, name, value]) => panel.root.findAll((element) => element.className.split(' ').includes(box!)).flatMap((element) => {
      const found = [name, value].map((className) => element.find((child) => child.className.split(' ').includes(className!))?.text);
      return found[0] === undefined ? [] : [{ box: box!, name: found[0], value: found[1]! }];
    }));
  const section = (panel: Panel, title: string) => panel.root.find((element) => element.children[0]?.className === 'mc-section-title' && element.children[0]!.textContent === title)!;
  const rowsOf = (panel: Panel, title: string) => section(panel, title).findAll((element) => element.className === 'mc-row').map((row) => [row.children[0]!.textContent, row.children[1]!.textContent]);

  test('says that the memories of the Memory section are those in the context', async () => {
    const panel = await openPanel();
    assert.deepEqual(rowsOf(panel, 'Memory'), [['Injected into context', '6']]);
  });

  test('names the state of the Dreamer apart from the time of its last run on the card', async () => {
    const panel = await openPanel();
    assert.deepEqual(rowsOf(panel, 'Dreamer')[0], ['Activity', 'Idle']);
  });

  test('names the stored sections of history apart from the history tokens in the context', async () => {
    const panel = await openPanel();
    const line = named(panel).find((entry) => entry.value.includes('38 sections'))!;
    assert.equal(line.name, 'Stored history');
    assert.ok(named(panel).some((entry) => entry.box === 'mc-key' && entry.name === 'History'));
  });

  for (const session of [{ id: 'ses_one' }, null]) {
    test(`gives one name to one value only, in every locale, ${session ? 'with' : 'without'} a session`, async () => {
      const panel = await openPanel(undefined, session);
      for (const locale of ['en', 'es', 'fr', 'de', 'ja', 'ko', 'pl', 'pt-BR', 'tr', 'uk', 'zh-CN', 'zh-TW']) {
        await panel.locale(locale);
        const values = new Map<string, Set<string>>();
        // A card writes a count shorter than a row does, and a percentage as the language does: the number of the
        // percentage is what both write alike.
        const compared = (value: string) => value.includes('%') ? value.split(' · ')[0]!.replace(/[%\s\u00a0\u202f]/g, '').replace(',', '.') : value;
        for (const { name, value } of named(panel)) values.set(name, (values.get(name) ?? new Set()).add(compared(value)));
        const twice = [...values].filter(([, found]) => found.size > 1).map(([name, found]) => `${name}: ${[...found].join(' | ')}`);
        assert.deepEqual(twice, [], locale);
      }
    });
  }
});

// For a chat of another machine, OpenChamber 2.11.1 draws that machine's panel behind a bridge. It answers the
// context, the session, the folder, items and the panel's own service; it refuses opening a surface, a prompt,
// a popover, and everything else that acts on the window.
describe('the panel behind the bridge of another machine', () => {
  const BRIDGED = ['onReady', 'onSession', 'onDirectory', 'onItem', 'serviceRequest', 'dispose'];

  test('shows the card, the replies and the rows, and asks for nothing that the bridge refuses', async () => {
    const refused: string[] = [];
    const bridge: Host = (host) => new Proxy(host, {
      get: (target, name) => BRIDGED.includes(String(name)) ? target[String(name)] : () => {
        refused.push(String(name));
        return Promise.reject(new Error('An extension of another machine cannot do this here yet.'));
      },
    });
    const panel = await openPanel(undefined, undefined, bridge);
    await panel.answer(0, 200, replies([reply(lines('new', 9), { id: '3' }), reply('', { id: '2', command: 'status', kind: 'status' })]));
    folds(panel)[0]!.toggle.emit('click');
    panel.root.find((element) => element.className === 'mc-older-toggle')!.emit('click');
    await panel.tab('diagnostics');
    await panel.tab('sidebar');
    await panel.directory('/invented/other');
    await panel.visible();
    await panel.session('ses_two');
    assert.ok(panel.root.find((element) => element.className.split(' ').includes('mc-context'))!.text.includes('17.2% · 34K'), panel.text());
    assert.deepEqual(refused, []);
  });
});

describe('the text size in the panel', () => {
  test('follows the host text size', async () => {
    const panel = await openPanel();
    await panel.theme('21px');
    assert.equal(panel.style()['--mc-row'], '19.5px');
  });
});

describe('old values in the panel', () => {
  const old = cardText('en').old;
  const notices = [old, 'Could not read diagnostics', 'Showing the last successful diagnostics snapshot.'];
  const failing = async () => {
    const state = { fail: false };
    const panel = await openPanel((sessionId) => state.fail ? 500 : liveSnapshot({ sessionId }));
    const shown = () => notices.filter((notice) => panel.text().includes(notice));
    state.fail = true;
    await panel.nextRead();
    return { panel, state, shown };
  };

  test('says nothing after one failed read, and reads once more', async () => {
    const { panel, state, shown } = await failing();
    assert.deepEqual(shown(), []);
    state.fail = false;
    const before = panel.snapshots.length;
    await panel.advance(2_000);
    assert.equal(panel.snapshots.length, before + 1);
    assert.deepEqual(shown(), []);
  });

  test('says it when the second read fails too, and reads no more often than before', async () => {
    const { panel, shown } = await failing();
    await panel.advance(2_000);
    assert.ok(shown().includes(old), panel.text());
    assert.ok(shown().includes('Could not read diagnostics'), panel.text());
    const before = panel.snapshots.length;
    for (let second = 0; second < 14; second += 1) await panel.second();
    assert.equal(panel.snapshots.length, before);
  });

  test('shows the failure on the Diagnostics tab at once', async () => {
    const { panel } = await failing();
    await panel.tab('diagnostics');
    assert.ok(panel.text().includes('Could not read diagnostics'), panel.text());
  });
});

describe('a panel that is not drawn', () => {
  test('reads nothing for a minute, and reads at once when it is drawn again', async () => {
    const panel = await openPanel((sessionId) => liveSnapshot({ sessionId }));
    await panel.answer(0, 200, { schemaVersion: 1, sessionId: 'ses_one', channel: 'ready', replies: [] });
    panel.drawing.hide();
    const before = [panel.snapshots.length, panel.reads.length];
    for (let second = 0; second < 60; second += 1) { await panel.second(); if (second % 5 === 4) await panel.poll(); }
    assert.deepEqual([panel.snapshots.length, panel.reads.length], before);
    panel.drawing.show();
    await panel.advance(0);
    assert.deepEqual([panel.snapshots.length, panel.reads.length], before.map((count) => count + 1));
  });

  test('reads at once after a short time out of sight too', async () => {
    const panel = await openPanel((sessionId) => liveSnapshot({ sessionId }));
    panel.drawing.hide();
    const before = panel.snapshots.length;
    await panel.second();
    await panel.second();
    panel.drawing.show();
    await panel.advance(0);
    assert.equal(panel.snapshots.length, before + 1);
  });
});

describe('cost and repository in the panel', () => {
  test('are in the card, and are read only for the Sidebar tab', async () => {
    const asked: string[] = [];
    answerExtra(asked);
    const panel = await openPanel();
    const card = () => panel.root.find((element) => element.className.split(' ').includes('mc-context'))!.text;
    assert.ok(card().includes('invented') && card().includes('main ↑46') && card().includes('$246.5376'), card());
    assert.deepEqual(asked, ['/cost ses_one', '/repository ses_one']);
    await panel.tab('diagnostics');
    await panel.nextRead();
    assert.equal(asked.length, 2);
    await panel.tab('sidebar');
    assert.equal(asked.length, 4);
    await panel.session('ses_two');
    assert.deepEqual(asked.slice(4), ['/cost ses_two', '/repository ses_two']);
  });

  test('open the Git panel, and say so when the host refuses the changes', async () => {
    answerExtra();
    const panel = await openPanel();
    const press = async (surface: string) => {
      panel.root.find((element) => element.getAttribute('data-surface') === surface)!.emit('click');
      await panel.settle();
    };
    await press('git');
    assert.ok(!panel.text().includes(commandText('en').openFailed), panel.text());
    await press('diff');
    assert.deepEqual(panel.opened, ['git', 'diff']);
    assert.ok(panel.text().includes(commandText('en').openFailed), panel.text());
    await panel.session('ses_two');
    assert.ok(!panel.text().includes(commandText('en').openFailed), panel.text());
  });
});
