// Runs status/main.ts itself on the fake DOM, with a host that a test answers.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { describe, test } from 'node:test';
import { commandText, type Locale } from '../command-view.js';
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

const openFrame = async () => {
  installFakeDocument();
  const root = Object.assign(new FakeElement('main'), { getBoundingClientRect: () => ({ height: 100 }) });
  Object.assign(globalThis.document, { documentElement: new FakeElement('html'), querySelector: () => root, visibilityState: 'visible' });
  const window = new Map<string, () => void>();
  const opens: Array<{ surface: string; resolve: () => void; reject: (error: Error) => void }> = [];
  let ready: (context: object) => void = () => undefined;
  let session: (next: { id: string } | null) => void = () => undefined;
  Object.assign(globalThis, {
    window: { setInterval: () => 0, clearInterval: () => undefined, addEventListener: (type: string, listener: () => void) => window.set(type, listener) },
    statusHost: {
      onReady: (listener: typeof ready) => { ready = listener; },
      onSession: (listener: typeof session) => { session = listener; },
      openSurface: (surface: string) => new Promise<void>((resolve, reject) => { opens.push({ surface, resolve, reject }); }),
      serviceRequest: async () => ({ status: 500, body: '{}' }),
      setHeight: async () => undefined,
      setStatusSummary: async () => undefined,
      // As the SDK does: a disposed client rejects what still waits.
      dispose: () => { for (const open of opens) open.reject(new Error('Host client was disposed.')); },
    },
  });
  frames += 1;
  await import(`../status/main.ts?frame=${frames}`);
  const settle = async () => { for (let turn = 0; turn < 3; turn += 1) await new Promise((resolve) => setImmediate(resolve)); };
  ready({ locale: 'en', session: { id: 'ses_one' } });
  await settle();
  return {
    opens,
    settle,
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
