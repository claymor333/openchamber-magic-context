// The periodic reads wait while the frame is not drawn, and run as soon as it is drawn again.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { whenShown } from '../when-shown.js';
import { fakeFrames } from './fake-frames.js';

const open = () => {
  const frames = fakeFrames();
  let time = 0;
  const reads: boolean[] = [];
  const tick = whenShown((late) => { reads.push(late); }, { request: frames.request, now: () => time });
  return { frames, reads, tick, pass: (ms: number) => { time += ms; } };
};

describe('a periodic read', () => {
  test('runs with the next frame of a shown page', () => {
    const { frames, reads, tick } = open();
    frames.draw();
    tick();
    assert.deepEqual(reads, []);
    frames.draw();
    assert.deepEqual(reads, [false]);
  });

  test('waits while nothing is drawn, asks for one frame, and runs late when one comes', () => {
    const { frames, reads, tick, pass } = open();
    frames.draw();
    frames.hide();
    for (let second = 0; second < 60; second += 1) { tick(); pass(1_000); frames.draw(); }
    assert.deepEqual(reads, []);
    assert.equal(frames.pending(), 1);
    frames.show();
    frames.draw();
    assert.deepEqual(reads, [true]);
    tick();
    frames.draw();
    assert.deepEqual(reads, [true, false]);
  });

  // With no frame at all, nothing says that the page is hidden: a visible panel must not stop.
  test('runs at once until a first frame came, and without frames at all', () => {
    const { reads, tick } = open();
    tick();
    tick();
    assert.deepEqual(reads, [false, false]);
    let count = 0;
    whenShown(() => { count += 1; }, { request: undefined, now: () => 0 })();
    assert.equal(count, 1);
  });
});
