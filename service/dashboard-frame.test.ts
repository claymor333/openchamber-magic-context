import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { openPage } from './dashboard-page-harness.js';

let page: Awaited<ReturnType<typeof openPage>>;

const answerStatus = (state: string, databaseBytes: number | null, counts: Array<number | null>) => ({
  schemaVersion: 1, observedAt: '2026-01-01T00:00:00.000Z', state, databaseBytes,
  counts: { memories: counts[0], compartments: counts[1], facts: counts[2], notes: counts[3] },
});

const withClass = (name: string) => page.root.findAll((element) => element.className.split(' ').includes(name));

describe('dashboard page frame', () => {
  afterEach(() => page.close());

  test('lists the pages that work at the left, under the names of the dashboard, and opens them', async () => {
    page = await openPage();
    await page.start();
    const items = () => withClass('mc-nav-item');
    assert.deepEqual(items().map((item) => item.text), ['Projects', 'Workspaces', 'Cache', 'User Directives', 'Config', 'Logs']);
    assert.deepEqual(items().map((item) => item.getAttribute('aria-current')), ['page', null, null, null, null, null]);
    page.asked();
    await page.click('nav-logs');
    assert.deepEqual(page.asked(), ['/dashboard/logs']);
    assert.deepEqual(items().map((item) => item.getAttribute('aria-current')), [null, null, null, null, null, 'page']);
  });

  test('shows the database and its counts in the status bar', async () => {
    page = await openPage();
    page.answers['/dashboard/status'] = answerStatus('ready', 282_000_000, [575, 1020, 0, 20]);
    await page.start();
    assert.deepEqual(withClass('mc-status-item').map((item) => item.text),
      ['Database 269 MB', '575 memories', '1,020 compartments', '0 facts', '20 notes']);
    assert.equal(withClass('mc-dot')[0]!.className, 'mc-dot green');
  });

  test('says in the status bar that the database is not found', async () => {
    page = await openPage();
    page.answers['/dashboard/status'] = answerStatus('missing', null, [null, null, null, null]);
    await page.start();
    assert.deepEqual(withClass('mc-status-item').map((item) => item.text), ['Database not found']);
    assert.equal(withClass('mc-dot')[0]!.className, 'mc-dot red');
  });

  test('has one Refresh control, which reads the open page again', async () => {
    page = await openPage();
    await page.start();
    assert.equal(page.root.findAll((element) => element.getAttribute('data-focus') === 'refresh').length, 1);
    page.asked();
    await page.click('refresh');
    assert.deepEqual(page.asked(), ['/dashboard/projects', '/dashboard/editing']);
  });
});
