// The page's side of editing: how a write is sent, confirmed and answered.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import { supportedLocales } from '../command-view.js';
import { confirmDialog, secondClickButton } from '../dashboard/confirm.js';
import { copy } from '../dashboard/copy.js';
import { createDrafts } from '../dashboard/drafts.js';
import { createEditing, writeMessage } from '../dashboard/editing.js';
import { createRequestQueue, whileWanted, type Reply } from '../dashboard/request-queue.js';
import { createResource } from '../dashboard/resource.js';
import type { ViewFactory } from '../dashboard/view.js';
import { WRITE_CODES } from '../dashboard-editing-shared.js';
import { openPage } from './dashboard-page-harness.js';
import { FakeElement, installFakeDocument } from './fake-dom.js';

const settle = () => new Promise((resolve) => setImmediate(resolve));

/** A service that answers when a test says so. It records what was sent, in order. */
const service = () => {
  const sent: string[] = [];
  const open: Array<(reply: Reply) => void> = [];
  const send = (path: string): Promise<Reply> => new Promise((resolve) => { sent.push(path); open.push(resolve); });
  return {
    sent,
    queue: createRequestQueue((path) => send(path), (path, body) => send(`POST ${path} ${body}`)),
    answer: async () => { open.shift()!({ status: 200, body: '{}' }); await settle(); },
  };
};

describe('a write in the request queue', () => {
  test('goes ahead of every read that waits, the status line too', async () => {
    const { queue, sent, answer } = service();
    for (const name of ['a', 'b', 'c', 'd', 'e']) void queue.get(`/dashboard/${name}`);
    void queue.get('/dashboard/status');
    void queue.post('/dashboard/write/one', '{}');
    void queue.post('/dashboard/write/two', '{}');
    assert.equal(sent.length, 4);
    await answer();
    await answer();
    await answer();
    assert.deepEqual(sent.slice(4), ['POST /dashboard/write/one {}', 'POST /dashboard/write/two {}', '/dashboard/status']);
  });

  test('is never dropped, not when the user leaves and not by what asked for it', async () => {
    const { queue, sent, answer } = service();
    for (const name of ['a', 'b', 'c', 'd']) void queue.get(`/dashboard/${name}`);
    const read = queue.get('/dashboard/e');
    void whileWanted(() => false, () => queue.post('/dashboard/write/one', '1'));
    queue.leaveView();
    assert.equal((await read).status, 0);
    await answer();
    assert.deepEqual(sent.slice(4), ['POST /dashboard/write/one 1']);
  });
});

describe('the answer to a write', () => {
  const editing = (post: (path: string, body: string) => Promise<Reply>) => {
    const reads: string[] = [];
    const made = createEditing({
      get: async (path) => { reads.push(path); return { status: 200, body: JSON.stringify({ schemaVersion: 1, observedAt: '', state: 'ready', editing: true, copies: 0 }) }; },
      post,
      onChange: () => undefined,
    });
    return { made, reads };
  };
  const answers = async (status: number, body: string) => {
    const { made } = editing(async () => ({ status, body }));
    return made.write('entry-mark', { id: 1 });
  };

  test('is done, refused with a code, or unknown', async () => {
    assert.deepEqual(await answers(200, '{"done":true}'), { kind: 'done' });
    assert.deepEqual(await answers(409, '{"error":"changed"}'), { kind: 'refused', code: 'changed' });
    assert.deepEqual(await answers(429, '{"error":"service-busy"}'), { kind: 'refused', code: 'service-busy' });
    // The write did not run.
    assert.deepEqual(await answers(401, '{"error":"unauthorized"}'), { kind: 'refused', code: 'unavailable' });
    assert.deepEqual(await answers(404, '{"error":"not-found"}'), { kind: 'refused', code: 'unavailable' });
    // It may have run.
    for (const [status, body] of [[500, ''], [502, '{"error":"REQUEST_FAILED"}'], [200, '{}'], [500, 'not json']] as const) {
      assert.deepEqual(await answers(status, body), { kind: 'unknown' });
    }
  });

  test('is unknown when no answer came, and the write is not sent again', async () => {
    let sent = 0;
    const { made } = editing(async () => { sent += 1; throw new Error('timeout'); });
    assert.deepEqual(await made.write('entry-mark', {}), { kind: 'unknown' });
    assert.equal(sent, 1);
  });

  test('sends JSON to the route of the write, and then reads the state again', async () => {
    const posts: string[] = [];
    const { made, reads } = editing(async (path, body) => { posts.push(`${path} ${body}`); return { status: 200, body: '{"done":true}' }; });
    // A write comes from a control, which the page shows only after this read.
    await made.state.reload();
    reads.length = 0;
    await made.write('entry-mark', { id: 1, version: 'v' });
    await settle();
    assert.deepEqual(posts, ['/dashboard/write/entry-mark {"id":1,"version":"v"}']);
    assert.deepEqual(reads, ['/dashboard/editing']);
    assert.equal(made.allowed(), true);
  });

  test('does not send a body that OpenChamber would refuse', async () => {
    let sent = 0;
    const { made } = editing(async () => { sent += 1; return { status: 200, body: '{"done":true}' }; });
    assert.deepEqual(await made.write('entry-edit', { content: 'x'.repeat(64_000) }), { kind: 'refused', code: 'too-large' });
    assert.equal(sent, 0);
  });

  test('gives the text that the page shows, and none when it is done', () => {
    assert.equal(writeMessage({ kind: 'done' }, 'en'), null);
    assert.equal(writeMessage({ kind: 'refused', code: 'changed' }, 'en'), copy.en.write_changed);
    assert.equal(writeMessage({ kind: 'unknown' }, 'de'), copy.de.write_unknown);
  });

  test('has a text for every code in all 12 languages', () => {
    for (const locale of supportedLocales) {
      for (const code of [...WRITE_CODES, 'unknown'] as const) assert.ok(copy[locale][`write_${code}`], `${locale} ${code}`);
    }
  });
});

const listening = () => (document as unknown as { listening: (type: string) => number }).listening('keydown');
const body = () => document.body as unknown as FakeElement;
const found = (focusKey: string) => body().find((element) => element.getAttribute('data-focus') === focusKey);
const key = (name: string) => {
  let prevented = false;
  (document as unknown as { emit: (type: string, event: object) => void }).emit('keydown', { key: name, preventDefault: () => { prevented = true; } });
  return prevented;
};

describe('the confirmation dialog', () => {
  beforeEach(() => installFakeDocument());
  const ask = () => confirmDialog({ title: 'Delete 3 memories?', lines: ['This cannot be undone.', '<b>as text</b>'], confirm: 'Delete', cancel: 'Cancel' });
  const dialog = () => body().find((element) => element.getAttribute('role') === 'dialog');

  test('names what it does and starts on Cancel', async () => {
    void ask();
    assert.equal(dialog()!.getAttribute('aria-modal'), 'true');
    assert.match(dialog()!.text, /Delete 3 memories\?.*This cannot be undone\..*<b>as text<\/b>/);
    assert.equal(document.activeElement, found('confirm-no'));
  });

  test('says yes only for the confirm button', async () => {
    const answer = ask();
    found('confirm-yes')!.emit('click');
    assert.equal(await answer, true);
    assert.equal(dialog(), undefined);
    assert.equal(listening(), 0);
  });

  test('says no for Cancel, Escape, and a tap beside it', async () => {
    for (const leave of [
      () => found('confirm-no')!.emit('click'),
      () => key('Escape'),
      () => { const back = body().find((element) => element.className === 'mc-dialog-back')!; back.emit('click', { target: back }); },
    ]) {
      const answer = ask();
      leave();
      assert.equal(await answer, false);
      assert.equal(dialog(), undefined);
    }
  });

  test('keeps the focus inside, and gives it back', async () => {
    const opener = document.createElement('button') as unknown as FakeElement;
    body().append(opener);
    opener.focus();
    const answer = ask();
    assert.equal(key('Tab'), true);
    assert.equal(document.activeElement, found('confirm-yes'));
    assert.equal(key('Tab'), true);
    assert.equal(document.activeElement, found('confirm-no'));
    key('Escape');
    await answer;
    assert.equal(document.activeElement, opener);
  });

  test('is one at a time', async () => {
    const first = ask();
    assert.equal(await ask(), false);
    found('confirm-yes')!.emit('click');
    assert.equal(await first, true);
  });
});

describe('the second-click button', () => {
  beforeEach(() => { installFakeDocument(); mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000 }); });
  afterEach(() => mock.timers.reset());

  const made = (run: () => unknown = () => undefined) => {
    let calls = 0;
    const element = secondClickButton({ className: 'btn', label: 'Dismiss', again: 'Click again', focusKey: 'dismiss', run: () => { calls += 1; return run() as Promise<void>; } }) as unknown as FakeElement;
    return { element, calls: () => calls, click: () => element.emit('click') };
  };

  test('asks for a second click before it acts', () => {
    const button = made();
    button.click();
    assert.equal(button.calls(), 0);
    assert.equal(button.element.textContent, 'Click again');
    button.click();
    assert.equal(button.calls(), 1);
    assert.equal(button.element.textContent, 'Dismiss');
  });

  test('forgets the first click after 3 seconds', () => {
    const button = made();
    button.click();
    mock.timers.tick(3_000);
    assert.equal(button.element.textContent, 'Dismiss');
    button.click();
    assert.equal(button.calls(), 0);
  });

  test('takes no click while it acts', async () => {
    let finish: () => void = () => undefined;
    const button = made(() => new Promise<void>((resolve) => { finish = resolve; }));
    button.click();
    button.click();
    // Not `disabled`, which would take the focus of a keyboard user away.
    assert.equal(button.element.getAttribute('aria-disabled'), 'true');
    button.click();
    button.click();
    assert.equal(button.calls(), 1);
    finish();
    await settle();
    assert.equal(button.element.getAttribute('aria-disabled'), null);
  });
});

describe('unsaved text', () => {
  test('stays until it is saved or given up, and marks the page', () => {
    const reports: boolean[] = [];
    const drafts = createDrafts((dirty) => reports.push(dirty));
    drafts.set('directive:1', 'half a sentence');
    drafts.set('note:2', 'more');
    drafts.set('note:2', 'more text');
    assert.equal(drafts.get('directive:1'), 'half a sentence');
    drafts.clear('directive:1');
    drafts.clear('note:2');
    drafts.clear('note:2');
    assert.deepEqual(reports, [true, false]);
    assert.equal(drafts.get('note:2'), undefined);
  });
});

describe('a write that is too long for OpenChamber to carry', () => {
  const send = async (content: string) => {
    const sent: string[] = [];
    const made = createEditing({
      get: async () => ({ status: 200, body: '{}' }),
      post: async (_path, body) => { sent.push(body); return { status: 200, body: '{"done":true}' }; },
      onChange: () => undefined,
    });
    return { result: await made.write('entry-edit', { content }), sent: sent.length };
  };

  test('is not sent: the request as it travels is counted in bytes', async () => {
    // Three bytes for each character: more than the service takes, in half the characters.
    assert.deepEqual(await send('\u8a18'.repeat(30_000)), { result: { kind: 'refused', code: 'too-large' }, sent: 0 });
    // Each backslash travels as four.
    assert.deepEqual(await send('\\'.repeat(25_000)), { result: { kind: 'refused', code: 'too-large' }, sent: 0 });
  });

  test('is sent when every limit holds', async () => {
    for (const content of ['a'.repeat(63_900), '\u8a18'.repeat(21_000), '\\'.repeat(19_000)]) {
      assert.deepEqual(await send(content), { result: { kind: 'done' }, sent: 1 });
    }
  });
});

describe('a view with editing controls whose read of the editing state fails', () => {
  test('is shown as read, without a warning, and has no controls', async () => {
    let shown: boolean | null = null;
    const probe: ViewFactory = (page) => {
      const own = createResource(() => page.get('/dashboard/logs'), (body) => JSON.parse(body) as { state: 'ready' }, () => page.render());
      const element = document.createElement('div');
      return {
        id: 'probe', label: () => 'Probe', element, refreshMs: null,
        resources: () => [own, page.editing.state],
        render: () => { shown = page.editing.allowed(); },
      };
    };
    const page = await openPage(probe);
    page.failing.add('/dashboard/editing');
    await page.start();
    await page.open('probe');
    assert.match(page.notice(), /^Read at /);
    assert.equal(shown, false);
    mock.timers.reset();
  });
});
