import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { logCacheRatio, logStamp, renderLogEntries } from '../dashboard/view-logs.js';
import { FakeElement, installFakeDocument } from './fake-dom.js';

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
