import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { logCacheRatio, logStamp, renderLogEntries } from '../dashboard/view-logs.js';
import { FakeElement, installFakeDocument } from './fake-dom.js';
import { openPage } from './dashboard-page-harness.js';

beforeEach(() => installFakeDocument());

const entry = (extra: Record<string, unknown> = {}) =>
  ({ id: 1, at: '2026-12-25T10:05:06.007Z', level: null, component: 'transform', session: 'ses_abcdefghij', text: 'transform complete', truncated: false, ...extra });
const draw = (extra: Record<string, unknown> = {}) => renderLogEntries([entry(extra)], 'en')[0] as unknown as FakeElement;
const part = (row: FakeElement, name: string) => row.find((element) => element.className.split(' ').includes(name));

describe('dashboard log rows', () => {
  test('write the time as the dashboard does, in local time with milliseconds', () => {
    const date = new Date('2026-12-25T10:05:06.007Z');
    const two = (value: number) => String(value).padStart(2, '0');
    assert.equal(logStamp('2026-12-25T10:05:06.007Z'),
      `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}.007`);
    assert.equal(logStamp('2026-12-25T10:05:06Z'), '2026-12-25T10:05:06Z');
  });

  test('cut the session to 8 characters and mark the component for its color', () => {
    const row = draw();
    assert.equal(part(row, 'mc-log-session')!.textContent, 'ses_abc…');
    assert.equal(part(row, 'mc-log-session')!.getAttribute('title'), 'ses_abcdefghij');
    assert.equal(part(row, 'mc-log-component')!.getAttribute('data-component'), 'transform');
    assert.equal(part(draw({ session: null }), 'mc-log-session'), undefined);
  });

  test('draw a cache bar for a line that says what was read and written', () => {
    assert.equal(logCacheRatio('cache event cache.read=90 cache.write=10 tokens.input=1'), 0.9);
    assert.equal(logCacheRatio('cache.read=0 cache.write=0'), 0);
    assert.equal(logCacheRatio('cache.read=5'), null);
    assert.equal(logCacheRatio('old_cache.read=5 cache.write=5x'), null);
    const row = draw({ text: 'cache.read=60 cache.write=40' });
    assert.equal(part(row, 'mc-cache-fill')!.className, 'mc-cache-fill amber');
    assert.equal(part(row, 'mc-cache-fill')!.style.width, '60%');
    assert.match(row.text, /60%$/);
    assert.equal(part(draw(), 'mc-cache-bar'), undefined);
  });

  test('say that nothing was found, and where it was looked for', () => {
    const empty = renderLogEntries([], 'en', '/tmp/mc.log')[0] as unknown as FakeElement;
    assert.match(empty.text, /No log entries found Log files: \/tmp\/mc\.log/);
    assert.equal(empty.getAttribute('data-entry'), null);
  });
});

describe('the line above the log list', () => {
  let page: Awaited<ReturnType<typeof openPage>>;
  afterEach(() => page.close());

  const files = ['/tmp/oc/magic-context.log', '/tmp/pi/magic-context.log', '/tmp/magic-context.log'];
  const entry = (id: number) => ({ id, key: String(id), at: null, level: null, session: null, component: 'general', text: `line ${id}`, truncated: false });
  const opened = async () => {
    page = await openPage();
    page.answers['/dashboard/logs'] = { schemaVersion: 1, observedAt: '2026-01-01T00:00:00.000Z', state: 'ready',
      path: files.join(' · '), cursor: '1', reset: false, skipped: false, entries: [entry(1), entry(2)] };
    await page.start();
    await page.open('logs');
  };
  const one = (name: string) => (page.root.find((element) => element.className.split(' ').includes(name)) as FakeElement);

  test('is short: how many entries show, and how many log files were read', async () => {
    await opened();
    assert.equal(one('mc-log-count').textContent, '2 of 2 entries');
    assert.equal(one('mc-log-files-button').textContent, '3 log files');
    assert.equal(one('mc-log-tooltip').hidden, true);
  });

  test('shows the paths on a tap, on the keyboard and under the pointer', async () => {
    await opened();
    const box = one('mc-log-tooltip');
    const toggle = one('mc-log-files-button');
    const wrap = one('mc-log-files-wrap');
    assert.equal(box.getAttribute('role'), 'tooltip');
    assert.equal(toggle.getAttribute('aria-describedby'), box.getAttribute('id'));
    assert.deepEqual(box.children.map((child) => child.textContent), files);
    // A tap brings the pointer, the focus and a click; the next tap closes it.
    wrap.emit('mouseenter');
    toggle.emit('focus');
    toggle.emit('click');
    assert.equal(box.hidden, false);
    await page.wait(3_000);
    assert.equal(box.hidden, false, 'a refresh keeps it open');
    toggle.emit('click');
    assert.equal(box.hidden, true);
    toggle.emit('focus');
    assert.equal(box.hidden, false);
    wrap.emit('keydown', { key: 'Escape', preventDefault: () => undefined });
    assert.equal(box.hidden, true);
    toggle.emit('blur');
    toggle.emit('focus');
    toggle.emit('blur');
    assert.equal(box.hidden, true);
    wrap.emit('mouseenter');
    assert.equal(box.hidden, false);
    wrap.emit('mouseleave');
    assert.equal(box.hidden, true);
  });
});
