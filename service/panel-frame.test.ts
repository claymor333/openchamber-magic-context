// Runs panel/main.ts itself on the fake DOM, with a host that a test answers. All data is invented.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { describe, test } from 'node:test';
import { replyText } from '../reply-view.js';
import type { CommandReplies, CommandReply } from '../shared.js';
import { liveSnapshot } from './card-fixtures.js';
import { FakeElement, installFakeDocument } from './fake-dom.js';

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

const openPanel = async () => {
  installFakeDocument();
  const root = new FakeElement('main');
  Object.assign(globalThis.document, { documentElement: new FakeElement('html'), querySelector: () => root, visibilityState: 'visible', addEventListener: () => undefined });
  const timers: Array<{ delay: number; tick: () => void }> = [];
  const reads: Array<{ query: Record<string, string>; answer: (status: number, body: unknown) => void }> = [];
  let ready: (context: object) => void = () => undefined;
  let session: (next: { id: string } | null) => void = () => undefined;
  let directory: (next: string) => void = () => undefined;
  Object.assign(globalThis, {
    window: { setInterval: (tick: () => void, delay: number) => timers.push({ delay, tick }), clearInterval: () => undefined, addEventListener: () => undefined },
    panelHost: {
      onReady: (listener: typeof ready) => { ready = listener; },
      onSession: (listener: typeof session) => { session = listener; },
      onDirectory: (listener: typeof directory) => { directory = listener; return () => undefined; },
      serviceRequest: ({ path, query }: { path: string; query: Record<string, string> }) => path === '/replies'
        ? new Promise((resolve) => { reads.push({ query, answer: (status, body) => resolve({ status, body: JSON.stringify(body) }) }); })
        : Promise.resolve(path === '/snapshot' ? { status: 200, body: JSON.stringify(liveSnapshot({ sessionId: query.sessionId })) } : { status: 500, body: '{}' }),
      dispose: () => undefined,
    },
  });
  frames += 1;
  await import(`../panel/main.ts?frame=${frames}`);
  const settle = async () => { for (let turn = 0; turn < 4; turn += 1) await new Promise((resolve) => setImmediate(resolve)); };
  ready({ locale: 'en', directory: '/invented/project', session: { id: 'ses_one' } });
  await settle();
  return {
    root, reads,
    text: () => root.text,
    answer: async (index: number, status: number, body: unknown) => { reads[index]!.answer(status, body); await settle(); },
    poll: async () => { for (const timer of timers) if (timer.delay === 5_000) timer.tick(); await settle(); },
    tab: async (id: string) => { (globalThis as unknown as { panelTab: (id: string) => void }).panelTab(id); await settle(); },
    session: async (id: string) => { session({ id }); await settle(); },
    /** A new directory reads the snapshot again and draws the page again. */
    directory: async (next: string) => { directory(next); await settle(); },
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

  test('gives the current values for /ctx-status', async () => {
    const panel = await openPanel();
    await panel.answer(0, 200, replies([reply('', { command: 'status', kind: 'status' })]));
    assert.ok(panel.text().includes('Context: 17.2% · 34K'), panel.text());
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
