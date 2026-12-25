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
