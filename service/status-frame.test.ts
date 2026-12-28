// Runs status/main.ts itself on the fake DOM, with a host that a test answers.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { describe, test } from 'node:test';
import { cardText } from '../card-copy.js';
import { commandText, type Locale } from '../command-view.js';
import { liveSnapshot } from './card-fixtures.js';
import { FakeElement, installFakeDocument } from './fake-dom.js';

const module = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`;
const STUBS: Record<string, string> = {
  '@openchamber/sdk': module('export const connectHost = () => globalThis.statusHost;'),
  '@openchamber/sdk/ui': module('export const applyHostReady = () => {};'),
};
registerHooks({
  resolve: (specifier, context, next) => context.parentURL?.includes('/status/main.') && STUBS[specifier]
    ? { url: STUBS[specifier], shortCircuit: true }
    : next(specifier, context),
});

let frames = 0;

type Read = { path: string; query: Record<string, string>; answer: (status: number, body: unknown) => void };

const openFrame = async () => {
  installFakeDocument();
  const root = Object.assign(new FakeElement('main'), { getBoundingClientRect: () => ({ height: 100 }) });
  Object.assign(globalThis.document, { documentElement: new FakeElement('html'), querySelector: () => root, visibilityState: 'visible' });
  const window = new Map<string, () => void>();
  const timers: Array<{ delay: number; tick: () => void }> = [];
  // Reads of the card wait until a test answers them; the command results always fail.
  const reads: Read[] = [];
  const opens: Array<{ surface: string; resolve: () => void; reject: (error: Error) => void }> = [];
  let ready: (context: object) => void = () => undefined;
  let session: (next: { id: string } | null) => void = () => undefined;
  Object.assign(globalThis, {
    window: { setInterval: (tick: () => void, delay: number) => timers.push({ delay, tick }), clearInterval: () => undefined, addEventListener: (type: string, listener: () => void) => window.set(type, listener) },
    statusHost: {
      onReady: (listener: typeof ready) => { ready = listener; },
      onSession: (listener: typeof session) => { session = listener; },
      openSurface: (surface: string) => new Promise<void>((resolve, reject) => { opens.push({ surface, resolve, reject }); }),
      onDirectory: () => () => undefined,
      serviceRequest: ({ path, query }: { path: string; query: Record<string, string> }) => path === '/snapshot'
        ? new Promise((resolve) => { reads.push({ path, query, answer: (status, body) => resolve({ status, body: JSON.stringify(body) }) }); })
        : Promise.resolve({ status: 500, body: '{}' }),
      setHeight: async () => undefined,
      setStatusSummary: async () => undefined,
      // As the SDK does: a disposed client rejects what still waits.
      dispose: () => { for (const open of opens) open.reject(new Error('Host client was disposed.')); },
    },
  });
  frames += 1;
  await import(`../status/main.ts?frame=${frames}`);
  const settle = async () => { for (let turn = 0; turn < 3; turn += 1) await new Promise((resolve) => setImmediate(resolve)); };
  ready({ locale: 'en', directory: '/invented/project', session: { id: 'ses_one' } });
  await settle();
  return {
    opens,
    reads,
    settle,
    root,
    answer: async (index: number, status: number, body: unknown) => { reads[index]!.answer(status, body); await settle(); },
    /** The timer of the card. */
    tick: async () => { for (const timer of timers) if (timer.delay === 10_000) timer.tick(); await settle(); },
    text: () => root.text,
    press: async () => { root.find((element) => element.className === 'mc-open')!.emit('click'); await settle(); },
    session: async (id: string) => { session({ id }); await settle(); },
    pagehide: async () => { window.get('pagehide')!(); await settle(); },
  };
};

const failed = commandText('en').openFailed;

describe('Open details in Work Status', () => {
  test('says so when the panel cannot open, until it does', async () => {
    const frame = await openFrame();
    await frame.press();
    assert.equal(frame.opens[0]!.surface, 'plugin:magic-context-sidebar');
    frame.opens[0]!.reject(new Error('HOST_REJECTED'));
    await frame.settle();
    assert.ok(failed && frame.text().includes(failed), frame.text());
    await frame.press();
    frame.opens[1]!.resolve();
    await frame.settle();
    assert.ok(!frame.text().includes(failed));
  });

  test('drops the message with the session it was for', async () => {
    const frame = await openFrame();
    await frame.press();
    frame.opens[0]!.reject(new Error('UNSUPPORTED'));
    await frame.settle();
    await frame.session('ses_two');
    assert.ok(!frame.text().includes(failed), frame.text());
  });

  test('stays silent when the frame only goes away, as on a phone that switches to the panel', async () => {
    const frame = await openFrame();
    await frame.press();
    await frame.pagehide();
    assert.ok(!frame.text().includes(failed), frame.text());
  });

  test('has the message in every locale', () => {
    for (const locale of ['de', 'es', 'fr', 'ja', 'ko', 'pl', 'pt-BR', 'tr', 'uk', 'zh-CN', 'zh-TW'] as const satisfies readonly Locale[]) {
      const text = commandText(locale).openFailed;
      assert.ok(text && text !== failed, locale);
    }
  });
});

const card = cardText('en');

describe('Magic Context card in Work Status', () => {
  test('reads the snapshot of the open session and directory, and shows it', async () => {
    const frame = await openFrame();
    assert.deepEqual(frame.reads[0]!.query, { sessionId: 'ses_one', directory: '/invented/project' });
    await frame.answer(0, 200, liveSnapshot());
    for (const part of ['17.2%', '34K', '97.9%', '65%', '38 sections', '0 queued', '12 memories', '4 notes', card.historianIdle]) {
      assert.ok(frame.text().includes(part), `${part}: ${frame.text()}`);
    }
  });

  test('does not show a late answer for another session', async () => {
    const frame = await openFrame();
    await frame.session('ses_two');
    await frame.answer(0, 200, liveSnapshot({ sessionId: 'ses_one' }));
    assert.ok(!frame.text().includes('17.2%'), frame.text());
    assert.equal(frame.reads[1]!.query.sessionId, 'ses_two');
    await frame.answer(1, 200, liveSnapshot({ sessionId: 'ses_two', usage: { usagePercent: 40 } }));
    assert.ok(frame.text().includes('40%'), frame.text());
  });

  test('keeps the last good values after a failed read, and says that they are old', async () => {
    const frame = await openFrame();
    await frame.answer(0, 200, liveSnapshot());
    assert.ok(!frame.text().includes(card.old));
    await frame.tick();
    await frame.answer(1, 500, { error: 'diagnostics-unavailable' });
    assert.ok(frame.text().includes('17.2%') && frame.text().includes(card.old), frame.text());
  });

  test('keeps the focus on Open details when it draws again', async () => {
    const frame = await openFrame();
    await frame.answer(0, 200, liveSnapshot());
    const open = frame.root.find((element) => element.className === 'mc-open')!;
    open.focus();
    await frame.tick();
    await frame.answer(1, 200, liveSnapshot({ usage: { usagePercent: 41 } }));
    assert.equal(globalThis.document.activeElement as unknown, open);
    assert.equal(frame.root.find((element) => element.className === 'mc-open'), open);
    assert.ok(frame.text().includes('41%'));
  });

  test('reads nothing while the page is hidden', async () => {
    const frame = await openFrame();
    await frame.answer(0, 200, liveSnapshot());
    Object.assign(globalThis.document, { visibilityState: 'hidden' });
    await frame.tick();
    assert.equal(frame.reads.length, 1);
  });
});
