import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { projectsView } from '../dashboard/controller-projects.js';
import { cacheCopy } from '../dashboard/copy-cache.js';
import { configCopy } from '../dashboard/copy-config.js';
import { directivesCopy } from '../dashboard/copy-directives.js';
import { logsCopy } from '../dashboard/copy-logs.js';
import { projectsCopy } from '../dashboard/copy-projects.js';
import { sessionsCopy } from '../dashboard/copy-sessions.js';
import { sharedCopy } from '../dashboard/copy-shared.js';
import { openPage } from './dashboard-page-harness.js';
import { envelope, openView, type Ask } from './dashboard-view-harness.js';

const card = { identity: 'git:abc1234', name: 'alpha', path: '/work/alpha', harnesses: ['opencode', 'opencode2'], sessions: 1, memories: 2, workspace: 'team', lastActivity: null };
const answer = ({ path }: Ask) => path === '/dashboard/projects' ? { ...envelope, cards: [card], truncated: false }
  : path === '/dashboard/sessions' ? { ...envelope, sessions: [], total: 0, offset: 0, hasMore: false, projects: [], truncated: false }
  : null;

describe('dashboard project page', () => {
  test('opens a project from its card, with its header and the Sessions tab', async () => {
    const view = await openView(projectsView, answer);
    view.asked();
    await view.click('project:git:abc1234');
    assert.equal(view.byClass('project-detail-title')[0]!.textContent, 'alpha');
    assert.equal(view.byClass('project-detail-title')[0]!.getAttribute('title'), '/work/alpha');
    assert.match(view.text(), /OC OC2/);
    assert.match(view.text(), /🗂 team/);
    assert.deepEqual(view.byClass('project-tab').map((tab) => tab.textContent), ['Sessions']);
    assert.deepEqual(view.asked(), [{ path: '/dashboard/sessions', query: { project: 'git:abc1234', offset: '0' } }]);
    assert.equal(view.view.resources().length, 1);
  });

  test('goes back to the projects with the back button', async () => {
    const view = await openView(projectsView, answer);
    await view.click('project:git:abc1234');
    assert.equal(view.byFocus('project-back')!.getAttribute('title'), 'Back to projects');
    view.asked();
    await view.click('project-back');
    assert.match(view.text(), /1 of 1 projects/);
    assert.equal(view.byClass('project-detail-title').length, 0);
    assert.deepEqual(view.asked().map((ask) => ask.path), ['/dashboard/projects']);
  });

  test('shows the projects again after the user left the view, as the dashboard does', async () => {
    const page = await openPage();
    try {
      page.answers['/dashboard/projects'] = { ...envelope, cards: [card], truncated: false };
      page.answers['/dashboard/sessions'] = answer({ path: '/dashboard/sessions', query: {} })!;
      await page.start();
      await page.click('project:git:abc1234');
      assert.match(page.text(), /Sessions/);
      await page.open('cache');
      await page.open('projects');
      assert.match(page.text(), /1 of 1 projects/);
      assert.doesNotMatch(page.text(), /Search sessions|No sessions/);
    } finally {
      page.close();
    }
  });

  // Two files with one key would overwrite each other's text without a type error.
  test('gives every text its own key', () => {
    const files = [sharedCopy, projectsCopy, sessionsCopy, cacheCopy, directivesCopy, configCopy, logsCopy];
    const keys = files.flatMap((file) => Object.keys(file.en));
    assert.deepEqual(keys.filter((key, index) => keys.indexOf(key) !== index), []);
  });
});
