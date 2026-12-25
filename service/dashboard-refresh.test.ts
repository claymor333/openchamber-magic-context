import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { openPage, sessionList } from './dashboard-page-harness.js';

const LOADING = /Loading cache events/;
const NOTHING = /No cache events found/;

let page: Awaited<ReturnType<typeof openPage>>;
afterEach(() => page.close());

const openCache = async (prepare: (opened: typeof page) => void = () => undefined) => {
  page = await openPage();
  prepare(page);
  await page.start();
  await page.open('cache');
};

describe('the Cache view before and after its first read', () => {
  test('says that there are no events only after a list was read', async () => {
    await openCache((opened) => {
      opened.answers['/dashboard/cache/sessions'] = sessionList();
      opened.held.add('/dashboard/cache/sessions');
    });
    assert.match(page.text(), LOADING);
    assert.doesNotMatch(page.text(), NOTHING);
    await page.release();
    assert.match(page.text(), NOTHING);
    assert.doesNotMatch(page.text(), LOADING);
  });

  test('says that the data is unavailable after a failed first read of the list', async () => {
    await openCache((opened) => opened.failing.add('/dashboard/cache/sessions'));
    assert.match(page.notice(), /Unavailable/);
    assert.doesNotMatch(page.text(), LOADING);
    assert.doesNotMatch(page.text(), NOTHING);
  });

  test('says that the data is unavailable after a failed first read of the events', async () => {
    await openCache((opened) => opened.failing.add('/dashboard/cache/events'));
    assert.match(page.notice(), /Unavailable/);
    assert.doesNotMatch(page.text(), LOADING);
    assert.doesNotMatch(page.text(), NOTHING);
  });
});

// The dashboard does not read a paused view again because the user looked away and came back.
describe('a paused view', () => {
  const VIEWS = [
    { view: 'cache', pause: 'cache-pause', first: '/dashboard/cache/sessions' },
    { view: 'logs', pause: 'logs-pause', first: '/dashboard/logs' },
  ];
  const comeBack = async (view: string) => {
    await page.visible(false);
    await page.visible(true);
    await page.open('projects');
    await page.open(view);
  };

  for (const { view, pause, first } of VIEWS) {
    const ofView = () => page.asked().filter((path) => path !== '/dashboard/projects');

    test(`is not read again when the user returns to it (${view})`, async () => {
      page = await openPage();
      await page.start();
      await page.open(view);
      await page.click(pause);
      page.asked();
      await comeBack(view);
      assert.deepEqual(ofView(), []);
      // Refresh is a request of the user, so it reads.
      await page.click('refresh');
      assert.equal(ofView()[0], first);
    });

    test(`without data is read once when the user returns to it (${view})`, async () => {
      page = await openPage();
      page.failing.add(first);
      await page.start();
      await page.open(view);
      await page.click(pause);
      page.asked();
      page.failing.clear();
      await page.visible(false);
      await page.visible(true);
      assert.equal(ofView().filter((path) => path === first).length, 1);
      await comeBack(view);
      assert.deepEqual(ofView(), []);
    });
  }
});
