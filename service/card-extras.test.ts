// The reads of the card that have their own route: the cost and the repository.
import assert from 'node:assert/strict';
import { afterEach, describe, mock, test } from 'node:test';
import { createCardExtras, type CardExtras } from '../card-extras.js';
import { cost, repository } from './card-fixtures.js';
import { fakeClock } from './fake-clock.js';
import { fakeFrames } from './fake-frames.js';
import { installFakeDocument } from './fake-dom.js';

afterEach(() => { mock.restoreAll(); });

type Read = { path: string; sessionId: string; answer: (body: unknown, status?: number) => Promise<void> };

const open = () => {
  installFakeDocument();
  Object.assign(globalThis.document, { visibilityState: 'visible' });
  const clock = fakeClock();
  const drawing = fakeFrames();
  mock.method(Date, 'now', clock.now);
  Object.assign(globalThis, { window: { requestAnimationFrame: drawing.request, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout } });
  const reads: Read[] = [];
  let draws = 0;
  const settle = async () => { for (let turn = 0; turn < 3; turn += 1) await new Promise((resolve) => setImmediate(resolve)); };
  const extras = createCardExtras(10_000, (path, sessionId) => new Promise((resolve) => {
    reads.push({ path, sessionId, answer: async (body, status = 200) => { resolve({ status, body: JSON.stringify(body) }); await settle(); } });
  }), () => { draws += 1; });
  drawing.draw();
  const of = (path: string) => reads.filter((read) => read.path === path);
  return {
    extras,
    reads,
    of,
    draws: () => draws,
    values: (): CardExtras => extras.values(),
    advance: async (ms: number) => { clock.advance(ms); drawing.draw(); await settle(); },
    read: async () => { extras.read(); await settle(); },
    /** Answers the last read of each route. */
    both: async (costBody: unknown = cost(), repositoryBody: unknown = repository()) => {
      await of('/cost').at(-1)!.answer(costBody);
      await of('/repository').at(-1)!.answer(repositoryBody);
    },
  };
};

describe('the reads of cost and repository', () => {
  test('read nothing without a session', async () => {
    const page = open();
    await page.read();
    assert.equal(page.reads.length, 0);
    assert.deepEqual(page.values(), { cost: null, repository: null, old: false });
  });

  test('ask for one session and show each answer as it comes, so that a slow one delays nothing', async () => {
    const page = open();
    page.extras.show('ses_one', '/invented');
    await page.read();
    assert.deepEqual(page.reads.map((read) => [read.path, read.sessionId]), [['/cost', 'ses_one'], ['/repository', 'ses_one']]);
    await page.of('/cost')[0]!.answer(cost());
    assert.equal(page.values().cost?.total, 246.5376);
    assert.equal(page.values().repository, null);
    assert.equal(page.draws(), 1);
    await page.read();
    assert.equal(page.of('/repository').length, 1, 'no second read while one runs');
    assert.equal(page.of('/cost').length, 2);
  });

  test('drop a late answer of another session and read the open one', async () => {
    const page = open();
    page.extras.show('ses_one', '/invented');
    await page.read();
    page.extras.show('ses_two', '/invented');
    assert.deepEqual(page.values(), { cost: null, repository: null, old: false });
    await page.both();
    assert.deepEqual(page.values(), { cost: null, repository: null, old: false });
    assert.deepEqual(page.reads.slice(2).map((read) => read.sessionId), ['ses_two', 'ses_two']);
  });

  test('forget the values with another directory', async () => {
    const page = open();
    page.extras.show('ses_one', '/invented');
    await page.read();
    await page.both();
    page.extras.show('ses_one', '/invented');
    assert.equal(page.values().repository?.branch, 'main');
    page.extras.show('ses_one', '/elsewhere');
    assert.equal(page.values().repository, null);
  });

  test('keep the last value through a failed read, and call it old only after one more', async () => {
    const page = open();
    page.extras.show('ses_one', '/invented');
    await page.read();
    await page.both();
    await page.advance(10_000);
    await page.read();
    await page.of('/cost').at(-1)!.answer({}, 500);
    await page.of('/repository').at(-1)!.answer(repository());
    assert.equal(page.values().cost?.total, 246.5376);
    assert.equal(page.values().old, false);
    await page.advance(2_000);
    assert.equal(page.of('/cost').length, 3, 'one retry');
    await page.of('/cost').at(-1)!.answer(cost({ state: 'unavailable', total: null }));
    assert.equal(page.values().old, true);
    assert.equal(page.values().cost?.total, 246.5376);
    await page.read();
    await page.of('/cost').at(-1)!.answer(cost({ total: 250 }));
    assert.deepEqual([page.values().cost?.total, page.values().old], [250, false]);
  });

  test('keep the values that a partly failed Git read has not got', async () => {
    const page = open();
    page.extras.show('ses_one', '/invented');
    await page.read();
    await page.both();
    await page.read();
    await page.both(cost(), repository({ failed: true, changes: null, ahead: null, behind: null }));
    assert.deepEqual([page.values().repository?.changes?.files, page.values().repository?.ahead], [3, 46]);
    // The counts of one branch say nothing of another.
    await page.read();
    await page.both(cost(), repository({ failed: true, branch: 'topic', changes: null, ahead: null, behind: null }));
    assert.deepEqual([page.values().repository?.branch, page.values().repository?.changes?.files, page.values().repository?.ahead], ['topic', 3, null]);
    await page.advance(2_000);
    await page.of('/repository').at(-1)!.answer(repository({ failed: true, changes: null }));
    assert.equal(page.values().old, true);
  });

  test('take a value that is gone after a whole read as gone', async () => {
    const page = open();
    page.extras.show('ses_one', '/invented');
    await page.read();
    await page.both();
    await page.read();
    await page.both(cost({ total: null }), repository({ operation: null, changes: { files: 0, additions: 0, deletions: 0 }, ahead: null }));
    assert.deepEqual([page.values().cost?.total, page.values().repository?.ahead, page.values().repository?.changes?.files, page.values().old], [null, null, 0, false]);
  });

  test('say nothing of old values when there never was one', async () => {
    const page = open();
    page.extras.show('ses_one', '/invented');
    await page.read();
    // A repository whose status is always too slow: the branch is current, the files are missing.
    await page.both({}, repository({ failed: true, changes: null }));
    await page.advance(2_000);
    await page.of('/cost').at(-1)!.answer({}, 500);
    await page.of('/repository').at(-1)!.answer(repository({ failed: true, changes: null }));
    assert.equal(page.values().old, false);
  });

  test('call values old when a read never answers', async () => {
    const page = open();
    page.extras.show('ses_one', '/invented');
    await page.read();
    await page.both();
    await page.advance(10_000);
    await page.read();
    await page.advance(4_000);
    assert.equal(page.values().old, false);
    await page.advance(1_000);
    assert.equal(page.values().old, true);
  });

  test('give a repository read the time that the service may take for it', async () => {
    const page = open();
    page.extras.show('ses_one', '/invented');
    await page.read();
    await page.both();
    await page.advance(10_000);
    await page.read();
    await page.of('/cost').at(-1)!.answer(cost());
    // The service ends a read after about 8 seconds.
    await page.advance(8_000);
    assert.equal(page.values().old, false);
    await page.advance(4_000);
    assert.equal(page.values().old, true, 'a read that never answers is still a failed one');
  });

  test('read nothing while the page is hidden', async () => {
    const page = open();
    page.extras.show('ses_one', '/invented');
    Object.assign(globalThis.document, { visibilityState: 'hidden' });
    await page.read();
    assert.equal(page.reads.length, 0);
  });
});
