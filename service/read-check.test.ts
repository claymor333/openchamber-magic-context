// When the old-values notice is due: not after one failed read that the next one makes good.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { readCheck, RETRY_DELAY_MS } from '../read-check.js';
import { fakeClock } from './fake-clock.js';

const open = (interval = 10_000) => {
  const clock = fakeClock();
  const calls = { retry: 0, redraw: 0 };
  const check = readCheck(interval, () => { calls.retry += 1; }, () => { calls.redraw += 1; }, clock);
  return { clock, calls, check };
};

describe('the check of failed reads', () => {
  test('gives no notice after one failed read, and reads once more after a short delay', () => {
    const { clock, calls, check } = open();
    check.good();
    clock.advance(10_000);
    check.failed();
    assert.equal(check.due, false);
    clock.advance(RETRY_DELAY_MS);
    assert.equal(calls.retry, 1);
    check.good();
    clock.advance(60_000);
    assert.equal(check.due, false);
    assert.deepEqual(calls, { retry: 1, redraw: 0 });
  });

  test('gives the notice when the second read fails too', () => {
    const { clock, check } = open();
    check.good();
    clock.advance(10_000);
    check.failed();
    clock.advance(RETRY_DELAY_MS);
    check.failed();
    assert.equal(check.due, true);
  });

  test('retries once for reads that keep failing', () => {
    const { clock, calls, check } = open();
    check.good();
    for (let read = 0; read < 20; read += 1) {
      clock.advance(10_000);
      check.failed();
    }
    clock.advance(60_000);
    assert.equal(calls.retry, 1);
    assert.equal(check.due, true);
  });

  test('gives the notice when the second read does not answer in time', () => {
    const { clock, calls, check } = open();
    check.good();
    clock.advance(10_000);
    check.failed();
    // The values may not look current for longer than the interval and the retry.
    clock.advance(4_999);
    assert.equal(check.due, false);
    clock.advance(1);
    assert.equal(check.due, true);
    assert.equal(calls.redraw, 1);
  });

  test('gives the notice at once when the values are already older than that, and still reads once more', () => {
    const { clock, calls, check } = open();
    check.good();
    clock.advance(120_000);
    check.failed();
    assert.equal(check.due, true);
    clock.advance(RETRY_DELAY_MS);
    assert.equal(calls.retry, 1);
  });

  test('gives it at once for a first read, which has no values to keep, and still reads once more', () => {
    const { clock, calls, check } = open();
    check.failed();
    assert.equal(check.due, true);
    clock.advance(RETRY_DELAY_MS);
    assert.equal(calls.retry, 1);
  });

  test('starts again for another session', () => {
    const { clock, calls, check } = open();
    check.good();
    check.failed();
    check.reset();
    clock.advance(60_000);
    assert.equal(check.due, false);
    assert.deepEqual(calls, { retry: 0, redraw: 0 });
  });
});

describe('a read that does not answer', () => {
  test('makes the values old after the interval and the retry', () => {
    const { clock, calls, check } = open();
    check.good();
    clock.advance(10_000);
    check.started();
    clock.advance(4_999);
    assert.equal(check.overdue, false);
    clock.advance(1);
    assert.deepEqual([check.due, check.overdue, calls.redraw], [true, true, 1]);
    check.good();
    assert.deepEqual([check.due, check.overdue], [false, false]);
  });

  test('gives no notice for a good read after a long pause', () => {
    const { clock, check } = open();
    check.good();
    // No reads while the frame is hidden.
    clock.advance(600_000);
    check.started();
    assert.equal(check.due, false);
    clock.advance(100);
    check.good();
    clock.advance(1_000);
    assert.equal(check.due, false);
  });

  test('has nothing to call old on a first read', () => {
    const { clock, check } = open();
    check.started();
    clock.advance(60_000);
    assert.equal(check.due, false);
  });
});
