// The tabs of a narrow page. A tap on the current tab does what the menu of a wide page does.
import assert from 'node:assert/strict';
import { afterEach, describe, mock, test } from 'node:test';
import { openPage } from './dashboard-page-harness.js';
import { card as project, sessions } from './dashboard-session-harness.js';

const envelope = { schemaVersion: 1, observedAt: '2026-01-01T00:00:00.000Z', state: 'ready' };

const openProject = async () => {
  const page = await openPage();
  Object.assign(page.answers, {
    '/dashboard/projects': { ...envelope, cards: [project], truncated: false },
    '/dashboard/sessions': sessions,
  });
  await page.start();
  await page.click(`project:${project.identity}`);
  page.asked();
  return page;
};

const shows = (page: Awaited<ReturnType<typeof openProject>>) => ({
  cards: Boolean(page.find(`project:${project.identity}`)),
  project: Boolean(page.find('project-tab:sessions')),
});

describe('dashboard tabs of a narrow page', () => {
  afterEach(() => mock.timers.reset());

  test('a new selection of the current tab returns to the cards, as the menu does', async () => {
    const byMenu = await openProject();
    await byMenu.click('nav-projects');
    const expected = { shows: shows(byMenu), asked: byMenu.asked() };
    assert.deepEqual(expected, { shows: { cards: true, project: false }, asked: ['/dashboard/projects', '/dashboard/editing'] });
    mock.timers.reset();

    const page = await openProject();
    await page.tapTab('projects');
    assert.deepEqual({ shows: shows(page), asked: page.asked() }, expected);
  });

  test('keeps the keyboard focus on the tab that was selected again', async () => {
    const page = await openProject();
    page.tab('projects').focus();
    await page.tapTab('projects');
    assert.equal(document.activeElement, page.tab('projects') as unknown as Element);
  });

  test('takes no focus on a tap that did not give the tab the focus', async () => {
    const page = await openProject();
    await page.tapTab('projects');
    // The project's Back button, which had the focus, is gone with the project.
    assert.equal(document.activeElement, document.body);
  });

  test('reads a view once when its tab is tapped', async () => {
    const page = await openProject();
    await page.tapTab('logs');
    assert.deepEqual(page.asked(), ['/dashboard/logs']);
    await page.tapTab('projects');
    assert.deepEqual(page.asked(), ['/dashboard/projects', '/dashboard/editing']);
    assert.deepEqual(shows(page), { cards: true, project: false });
  });
});
