// Runs status/main.ts itself on the fake DOM, with a host that a test answers.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { afterEach, describe, mock, test } from 'node:test';
import { cardText } from '../card-copy.js';
import { commandText, type Locale } from '../command-view.js';
import { cost, liveSnapshot, repository } from './card-fixtures.js';
import { fakeClock } from './fake-clock.js';
import { fakeFrames } from './fake-frames.js';
import { FakeElement, installFakeDocument } from './fake-dom.js';
import { replyText } from '../reply-view.js';
import type { CommandOutcomes, CommandReplies, CommandReply } from '../shared.js';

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

type Read = { path: string; query: Record<string, string>; answer: (status: number, body: unknown) => void };

const openFrame = async (commands: CommandOutcomes | null = null) => {
  installFakeDocument();
  const root = Object.assign(new FakeElement('main'), { getBoundingClientRect: () => ({ height: 100 }) });
  Object.assign(globalThis.document, { documentElement: new FakeElement('html'), querySelector: () => root, visibilityState: 'visible' });
  const window = new Map<string, () => void>();
  const clock = fakeClock();
  mock.method(Date, 'now', clock.now);
  let commandsFail = false;
  let commandCount = 0;
  const drawing = fakeFrames();
  const timers: Array<{ delay: number; tick: () => void }> = [];
  // Reads of the card wait until a test answers them; the command results always fail.
  const reads: Read[] = [];
  const replyReads: Read[] = [];
  const opens: Array<{ surface: string; options?: { item?: { kind: string; identifier: string } }; resolve: () => void; reject: (error: Error) => void }> = [];
  let ready: (context: object) => void = () => undefined;
  let heights = 0;
  let session: (next: { id: string } | null) => void = () => undefined;
  Object.assign(globalThis, {
    window: { requestAnimationFrame: drawing.request, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, setInterval: (tick: () => void, delay: number) => timers.push({ delay, tick }), clearInterval: () => undefined, addEventListener: (type: string, listener: () => void) => window.set(type, listener) },
    statusHost: {
      onReady: (listener: typeof ready) => { ready = listener; },
      onSession: (listener: typeof session) => { session = listener; },
      openSurface: (surface: string, options?: { item?: { kind: string; identifier: string } }) => new Promise<void>((resolve, reject) => { opens.push({ surface, options, resolve, reject }); }),
      onDirectory: () => () => undefined,
      serviceRequest: ({ path, query }: { path: string; query: Record<string, string> }) => path === '/cost' || path === '/repository' ? extra(path, query.sessionId!) : path === '/snapshot'
        ? new Promise((resolve) => { reads.push({ path, query, answer: (status, body) => resolve({ status, body: JSON.stringify(body) }) }); })
        : path === '/replies'
          ? new Promise((resolve) => { replyReads.push({ path, query, answer: (status, body) => resolve({ status, body: JSON.stringify(body) }) }); })
          : path === '/commands' && (commandCount += 1) && commands && !commandsFail ? Promise.resolve({ status: 200, body: JSON.stringify({ ...commands, sessionId: query.sessionId }) })
            : Promise.resolve({ status: 500, body: '{}' }),
      setHeight: async () => { heights += 1; },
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
  drawing.draw();
  return {
    drawing,
    commandReads: () => commandCount,
    opens,
    /** Time passes: the timers of one read run; the intervals do not. */
    advance: async (ms: number) => { clock.advance(ms); drawing.draw(); await settle(); },
    failCommands: (on: boolean) => { commandsFail = on; },
    /** The host sends the context again when its theme or text size changes. */
    theme: async (fontSize: string | undefined) => {
      ready({ locale: 'en', directory: '/invented/project', session: { id: 'ses_one' }, theme: { tokens: { fontSize } } });
      await settle();
    },
    heights: () => heights,
    style: () => (globalThis.document.documentElement as unknown as FakeElement).style,
    reads,
    settle,
    root,
    answer: async (index: number, status: number, body: unknown) => { reads[index]!.answer(status, body); await settle(); },
    replyReads,
    answerReplies: async (index: number, status: number, body: unknown) => { replyReads[index]!.answer(status, body); await settle(); },
    /** The 5 second timer of the command results and replies. */
    poll: async () => { for (const timer of timers) if (timer.delay === 5_000) timer.tick(); drawing.draw(); await settle(); },
    /** The timer of the card. */
    tick: async () => { for (const timer of timers) if (timer.delay === 10_000) timer.tick(); drawing.draw(); await settle(); },
    text: () => root.text,
    press: async () => { root.find((element) => element.className === 'mc-open')!.emit('click'); await settle(); },
    session: async (id: string) => { session({ id }); await settle(); },
    pagehide: async () => { window.get('pagehide')!(); await settle(); },
    resize: async () => { window.get('resize')!(); await settle(); },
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

  test('leaves the shown message as it is when the section draws again, so that it is read out once', async () => {
    const frame = await openFrame();
    await frame.press();
    frame.opens[0]!.reject(new Error('HOST_REJECTED'));
    await frame.settle();
    const alert = frame.root.find((element) => element.getAttribute('role') === 'alert')!;
    let changes = 0;
    let text = alert.textContent;
    Object.defineProperty(alert, 'textContent', { get: () => text, set: (value: string) => { changes += 1; text = value; } });
    // An element that is inserted again leaves its place first.
    const remove = alert.remove.bind(alert);
    alert.remove = () => { changes += 1; remove(); };
    await frame.answer(0, 200, liveSnapshot({ sessionId: 'ses_one' }));
    await frame.resize();
    await frame.tick();
    await frame.answer(1, 200, liveSnapshot({ sessionId: 'ses_one' }));
    assert.ok(frame.text().includes(failed!), frame.text());
    assert.equal(changes, 0);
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
  test('keeps the short name of the history line, so that it stays on one line in the narrow section', async () => {
    const frame = await openFrame();
    await frame.answer(0, 200, liveSnapshot());
    assert.ok(frame.text().includes('38 sections'), frame.text());
    assert.ok(!frame.text().includes(card.storedHistory), frame.text());
  });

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
    await frame.advance(2_000);
    await frame.answer(2, 500, { error: 'diagnostics-unavailable' });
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

const outcomes: CommandOutcomes = {
  schemaVersion: 1, sessionId: 'ses_one', database: 'ready', recomp: { latest: null }, history: { latest: null },
  dream: { latest: null }, queuedDrops: 2, embedding: { embedded: 13, sections: 14 }, requests: null,
};
const reply = (text: string, value: Partial<CommandReply> = {}): CommandReply =>
  ({ id: '1', command: 'flush', kind: 'result', failed: false, text, truncated: false, seenAt: '2026-01-02T10:00:00.000Z', ...value });
const replies = (list: CommandReply[], sessionId = 'ses_one', channel: CommandReplies['channel'] = 'ready'): CommandReplies =>
  ({ schemaVersion: 1, sessionId, channel, replies: list });

describe('the height limit of the Work Status section', () => {
  /** A frame whose height is `base`, 30 px for each shown row, and 20 px for each shown reply line. */
  const tall = async (base: number) => {
    const frame = await openFrame({ ...outcomes, requests: { recomp: '2026-01-02T10:00:00.000Z', wrapup: null, embed: null } });
    const size = { base };
    const all = (name: string): FakeElement[] => {
      const found: FakeElement[] = [];
      const walk = (element: FakeElement) => { if (element.className.split(' ').includes(name)) found.push(element); for (const child of element.children as FakeElement[]) walk(child); };
      walk(frame.root);
      return found;
    };
    const rows = () => all('mc-row').filter((row) => !row.hidden).map((row) => (row.children[0] as FakeElement).textContent);
    const clamp = () => Number(all('mc-reply-text')[0]!.style.webkitLineClamp || 4);
    Object.assign(frame.root, { getBoundingClientRect: () => ({ height: size.base + rows().length * 30 + (all('mc-latest')[0]!.hidden ? 0 : clamp() * 20) }) });
    await frame.answerReplies(0, 200, replies([reply('one\ntwo\nthree')]));
    return { frame, rows, clamp, box: () => all('mc-commands')[0]!, latest: () => all('mc-latest')[0]!, size };
  };

  test('shows everything that fits', async () => {
    const { rows, clamp } = await tall(250);
    assert.deepEqual(rows(), ['Rebuild', 'History update', 'Dreamer', 'Embedded sections', 'Rebuild requested']);
    assert.equal(clamp(), 4);
  });

  test('leaves out the request rows first, then rows without a run', async () => {
    const { rows, clamp } = await tall(300);
    assert.deepEqual(rows(), ['Rebuild', 'History update', 'Embedded sections']);
    assert.equal(clamp(), 4);
  });

  test('then shortens the reply to two lines, and only then leaves out the other rows', async () => {
    const kept = await tall(400);
    assert.deepEqual(kept.rows(), ['Embedded sections']);
    assert.equal(kept.clamp(), 2);
    assert.equal(kept.box().hidden, false);
    const gone = await tall(420);
    assert.deepEqual(gone.rows(), []);
    assert.equal(gone.clamp(), 2);
    // An empty box would keep its dividing line.
    assert.equal(gone.box().hidden, true);
  });

  test('gives up the reply lines and then the reply when the card alone leaves no room for them', async () => {
    const one = await tall(460);
    assert.deepEqual([one.clamp(), Boolean(one.latest().hidden)], [1, false]);
    const none = await tall(470);
    assert.equal(none.latest().hidden, true);
    // "Open details" then shows the reply in the panel, open.
    await none.frame.press();
    assert.match(none.frame.opens[0]!.options!.item!.identifier, /^reply-1-\d+$/);
    none.size.base = 250;
    await none.frame.resize();
    assert.deepEqual([none.clamp(), Boolean(none.latest().hidden)], [4, false]);
  });

  test('gives the space back when the frame gets wider', async () => {
    const { frame, rows, clamp, box, size } = await tall(420);
    size.base = 250;
    await frame.resize();
    assert.equal(rows().length, 5);
    assert.equal(clamp(), 4);
    assert.equal(box().hidden, false);
  });
});

describe('command replies in Work Status', () => {
  const classes = (frame: Awaited<ReturnType<typeof openFrame>>): string[] =>
    (frame.root.children as FakeElement[]).map((element) => element.className);

  test('shows only the newest reply, between the card and the rows', async () => {
    const frame = await openFrame(outcomes);
    await frame.answer(0, 200, liveSnapshot());
    assert.deepEqual(frame.replyReads[0]!.query, { sessionId: 'ses_one' });
    await frame.answerReplies(0, 200, replies([reply('newest reply', { id: '2' }), reply('older reply')]));
    assert.ok(frame.text().includes('/ctx-flush') && frame.text().includes('newest reply'), frame.text());
    assert.ok(!frame.text().includes('older reply'));
    assert.deepEqual(classes(frame), ['mc-card mc-context', 'mc-latest', 'mc-commands', 'mc-footer']);
    assert.ok(frame.text().indexOf('newest reply') < frame.text().indexOf('13 / 14'));
  });

  test('asks Open details for the whole reply when the shown one is cut', async () => {
    const frame = await openFrame();
    await frame.press();
    assert.equal(frame.opens[0]!.options, undefined);
    await frame.answerReplies(0, 200, replies([reply('one\ntwo\nthree\nfour\nfive', { id: '7' })]));
    await frame.press();
    const item = frame.opens[1]!.options?.item;
    assert.equal(item?.kind, 'link');
    assert.match(item!.identifier, /^reply-7-\d+$/);
    await frame.poll();
    await frame.answerReplies(1, 200, replies([reply('short', { id: '8' })]));
    await frame.press();
    assert.equal(frame.opens[2]!.options, undefined);
  });

  test('has no row for the queued drops, which the card shows', async () => {
    const frame = await openFrame(outcomes);
    assert.ok(frame.text().includes('Embedded sections'), frame.text());
    assert.ok(!frame.text().includes('Queued drops'), frame.text());
  });

  test('reads each 5 seconds, not while hidden, and not twice at a time', async () => {
    const frame = await openFrame();
    await frame.poll();
    assert.equal(frame.replyReads.length, 1);
    await frame.answerReplies(0, 200, replies([]));
    await frame.poll();
    assert.equal(frame.replyReads.length, 2);
    await frame.answerReplies(1, 200, replies([]));
    Object.assign(globalThis.document, { visibilityState: 'hidden' });
    await frame.poll();
    assert.equal(frame.replyReads.length, 2);
  });

  test('does not show a late reply of another session, and drops the reply with its session', async () => {
    const frame = await openFrame();
    await frame.answerReplies(0, 200, replies([reply('reply of one')]));
    assert.ok(frame.text().includes('reply of one'));
    await frame.poll();
    await frame.session('ses_two');
    assert.ok(!frame.text().includes('reply of one'), frame.text());
    await frame.answerReplies(1, 200, replies([reply('late reply of one', { id: '2' })]));
    assert.ok(!frame.text().includes('late reply'), frame.text());
    assert.equal(frame.replyReads[2]!.query.sessionId, 'ses_two');
  });

  test('keeps the shown reply after a failed read', async () => {
    const frame = await openFrame();
    await frame.answerReplies(0, 200, replies([reply('kept reply')]));
    await frame.poll();
    await frame.answerReplies(1, 500, {});
    await frame.poll();
    await frame.answerReplies(2, 200, replies([], 'ses_one', 'none'));
    assert.ok(frame.text().includes('kept reply'), frame.text());
  });

  test('keeps its present view without a channel', async () => {
    const frame = await openFrame(outcomes);
    await frame.answerReplies(0, 200, replies([], 'ses_one', 'none'));
    assert.ok(!frame.text().includes(replyText('en').noChannel), frame.text());
    assert.ok(frame.text().includes('Embedded sections'));
  });
});

describe('the text size in Work Status', () => {
  test('follows the host text size and sets the height again', async () => {
    const frame = await openFrame();
    await frame.theme('14px');
    assert.equal(frame.style()['--mc-row'], '13px');
    const before = frame.heights();
    await frame.theme('21px');
    assert.equal(frame.style()['--mc-row'], '19.5px');
    assert.ok(frame.heights() > before);
  });

  test('reads the layout again when the frame changes its size', async () => {
    const frame = await openFrame();
    Object.assign(globalThis.window, { screen: { width: 800, height: 1280 }, matchMedia: () => ({ matches: true }), innerWidth: 277 });
    await frame.theme('16px');
    assert.equal(frame.style()['--mc-row'], '13px');
    Object.assign(globalThis.window, { innerWidth: 762 });
    await frame.resize();
    assert.equal(frame.style()['--mc-row'], '16px');
  });

  test('keeps the present sizes for a host that gives no size', async () => {
    const frame = await openFrame();
    await frame.theme(undefined);
    assert.equal(frame.style()['--mc-row'], undefined);
  });
});

describe('old values in Work Status', () => {
  const old = cardText('en').old;
  const good = () => liveSnapshot({ sessionId: 'ses_one' });
  const shown = async () => {
    const frame = await openFrame();
    await frame.answer(0, 200, good());
    await frame.advance(10_000);
    await frame.tick();
    await frame.answer(1, 500, {});
    return frame;
  };

  test('says nothing after one failed read, and reads once more', async () => {
    const frame = await shown();
    assert.ok(!frame.text().includes(old), frame.text());
    await frame.advance(2_000);
    assert.equal(frame.reads.length, 3);
    await frame.answer(2, 200, good());
    await frame.advance(60_000);
    assert.equal(frame.reads.length, 3);
    assert.ok(!frame.text().includes(old), frame.text());
  });

  test('says it when the second read fails too', async () => {
    const frame = await shown();
    await frame.advance(2_000);
    await frame.answer(2, 500, {});
    assert.ok(frame.text().includes(old), frame.text());
  });

  test('says it when the second read does not answer', async () => {
    const frame = await shown();
    // The retry runs and hangs. 10 s of interval, 2 s of delay and 3 s for the answer are the limit.
    await frame.advance(4_999);
    assert.ok(!frame.text().includes(old), frame.text());
    await frame.advance(1);
    assert.ok(frame.text().includes(old), frame.text());
  });

  test('reads once more 2 s after a first read that failed', async () => {
    const frame = await openFrame(outcomes);
    await frame.answer(0, 500, {});
    await frame.advance(1_999);
    assert.equal(frame.reads.length, 1);
    await frame.advance(1);
    assert.equal(frame.reads.length, 2);
    await frame.answer(1, 200, good());
    await frame.advance(60_000);
    assert.equal(frame.reads.length, 2);
    assert.ok(frame.text().includes('17.2%'), frame.text());
  });

  test('reads once more 2 s after the first read fails that follows a long time without drawing', async () => {
    const frame = await openFrame(outcomes);
    await frame.answer(0, 200, good());
    frame.drawing.hide();
    await frame.advance(60_000);
    frame.drawing.show();
    await frame.tick();
    await frame.answer(1, 500, {});
    assert.ok(frame.text().includes(old), frame.text());
    await frame.advance(2_000);
    assert.equal(frame.reads.length, 3);
    await frame.answer(2, 200, good());
    assert.ok(!frame.text().includes(old), frame.text());
  });

  test('says it when a normal read does not answer', async () => {
    const frame = await openFrame(outcomes);
    await frame.answer(0, 200, good());
    await frame.advance(10_000);
    await frame.tick();
    assert.equal(frame.reads.length, 2);
    // 10 s of interval, 2 s of delay and 3 s for the answer are the limit.
    await frame.advance(4_999);
    assert.ok(!frame.text().includes(old), frame.text());
    await frame.advance(1);
    assert.ok(frame.text().includes(old), frame.text());
  });

  test('does not call the card old when only the Magic Context database fails and the live values are good', async () => {
    const frame = await openFrame(outcomes);
    const noDatabase = () => {
      const snapshot = good();
      snapshot.sources.magicContextDatabase = { ...snapshot.sources.magicContextDatabase, state: 'error', freshness: 'unknown' };
      snapshot.database.magicContext = { counts: null, context: null };
      return snapshot;
    };
    await frame.answer(0, 200, good());
    for (const read of [1, 2]) {
      await frame.tick();
      await frame.answer(read, 200, noDatabase());
    }
    assert.ok(!frame.text().includes(old), frame.text());
    // Those reads were not failures of the card, so the next failed one is the first of its row.
    await frame.tick();
    await frame.answer(3, 500, {});
    assert.ok(!frame.text().includes(old), frame.text());
    await frame.advance(2_000);
    assert.equal(frame.reads.length, 5);
  });

  test('does not say that the command results are old after one failed read', async () => {
    const frame = await openFrame(outcomes);
    const stale = commandText('en').stale;
    frame.failCommands(true);
    await frame.poll();
    assert.ok(!frame.text().includes(stale), frame.text());
    await frame.advance(2_000);
    assert.ok(frame.text().includes(stale), frame.text());
  });
});

describe('a Work Status section that is not drawn', () => {
  test('reads nothing, and reads each source at once when it is drawn again', async () => {
    const frame = await openFrame(outcomes);
    await frame.answer(0, 200, liveSnapshot({ sessionId: 'ses_one' }));
    await frame.answerReplies(0, 200, { schemaVersion: 1, sessionId: 'ses_one', channel: 'ready', replies: [] });
    frame.drawing.hide();
    const before = [frame.reads.length, frame.replyReads.length, frame.commandReads()];
    for (let second = 0; second < 12; second += 1) { await frame.poll(); await frame.tick(); }
    assert.deepEqual([frame.reads.length, frame.replyReads.length, frame.commandReads()], before);
    frame.drawing.show();
    await frame.advance(0);
    assert.deepEqual([frame.reads.length, frame.replyReads.length, frame.commandReads()], before.map((count) => count + 1));
  });
});

describe('cost and repository in Work Status', () => {
  const button = (frame: Awaited<ReturnType<typeof openFrame>>, surface: string) => frame.root.find((element) => element.getAttribute('data-surface') === surface)!;

  test('are read for the open session and shown in the card, also while the snapshot is on its way', async () => {
    const asked: string[] = [];
    answerExtra(asked);
    const frame = await openFrame();
    assert.deepEqual(asked, ['/cost ses_one', '/repository ses_one']);
    assert.ok(frame.text().includes('invented') && frame.text().includes('main ↑46') && frame.text().includes('3 files changed'), frame.text());
    await frame.answer(0, 200, liveSnapshot());
    assert.ok(frame.text().includes('$246.5376') && frame.text().includes('Subagents $147.177'), frame.text());
    await frame.tick();
    assert.equal(asked.length, 4);
    await frame.session('ses_two');
    assert.deepEqual(asked.slice(4), ['/cost ses_two', '/repository ses_two']);
  });

  test('open the Git panel and the changes, and say so when the host refuses', async () => {
    answerExtra();
    const frame = await openFrame();
    button(frame, 'git').emit('click');
    button(frame, 'diff').emit('click');
    assert.deepEqual(frame.opens.map((open) => open.surface), ['git', 'diff']);
    frame.opens[1]!.reject(new Error('UNSUPPORTED'));
    await frame.settle();
    assert.ok(frame.text().includes(failed), frame.text());
  });
});
