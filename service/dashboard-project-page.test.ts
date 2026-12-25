import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { projectsView } from '../dashboard/controller-projects.js';
import { cacheCopy } from '../dashboard/copy-cache.js';
import { configCopy } from '../dashboard/copy-config.js';
import { directivesCopy } from '../dashboard/copy-directives.js';
import { dreamerCopy } from '../dashboard/copy-dreamer.js';
import { logsCopy } from '../dashboard/copy-logs.js';
import { memoriesCopy } from '../dashboard/copy-memories.js';
import { primersCopy } from '../dashboard/copy-primers.js';
import { projectsCopy } from '../dashboard/copy-projects.js';
import { sessionsCopy } from '../dashboard/copy-sessions.js';
import { sharedCopy } from '../dashboard/copy-shared.js';
import { workspacesCopy } from '../dashboard/copy-workspaces.js';
import { openPage } from './dashboard-page-harness.js';
import { card as found, compartmentPage, detail, sessions } from './dashboard-session-harness.js';
import { envelope, openView, type Ask } from './dashboard-view-harness.js';

const card = { identity: 'git:abc1234', name: 'alpha', path: '/work/alpha', harnesses: ['opencode', 'opencode2'], sessions: 1, memories: 2, workspace: 'team', lastActivity: null };
const answer = ({ path }: Ask) => path === '/dashboard/projects' ? { ...envelope, cards: [card], truncated: false }
  : path === '/dashboard/sessions' ? { ...envelope, sessions: [], total: 0, offset: 0, hasMore: false, projects: [], truncated: false }
  : null;

describe('dashboard project page', () => {
  test('opens a project from its card, with its header and its tabs, on Sessions', async () => {
    const view = await openView(projectsView, answer);
    view.asked();
    await view.click('project:git:abc1234');
    assert.equal(view.byClass('project-detail-title')[0]!.textContent, 'alpha');
    assert.equal(view.byClass('project-detail-title')[0]!.getAttribute('title'), '/work/alpha');
    assert.match(view.text(), /OC OC2/);
    assert.match(view.text(), /🗂 team/);
    assert.deepEqual(view.byClass('project-tab').map((tab) => tab.textContent), ['Sessions', 'Memories', 'Dreamer', 'Primers']);
    assert.deepEqual(view.asked(), [{ path: '/dashboard/sessions', query: { project: 'git:abc1234', offset: '0' } }]);
    assert.equal(view.view.resources().length, 1);
  });

  test('writes the age of a project card in the short form of the other pages', async () => {
    const lastActivity = new Date(Date.now() - 3 * 3_600_000).toISOString();
    const view = await openView(projectsView, (ask) => ask.path === '/dashboard/projects' ? { ...envelope, cards: [{ ...card, lastActivity }], truncated: false } : answer(ask));
    assert.match(view.text(), /Active 3h ago/);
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

  test('puts the focus back on the card of the project that was left', async () => {
    const view = await openView(projectsView, answer);
    await view.click('project:git:abc1234');
    await view.click('project-back');
    const focused = document.activeElement as unknown;
    assert.ok(focused, 'something has the focus');
    assert.equal(focused, view.byFocus('project:git:abc1234'), 'the card that is on screen has the focus');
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

  test('keeps the pages of the session list and of the messages when the user returns', async () => {
    const page = await openPage();
    // The end of the list is always on screen, so the list reads its next page at once.
    Object.assign(globalThis, {
      IntersectionObserver: class {
        constructor(private report: (entries: Array<{ isIntersecting: boolean }>) => void) {}
        observe(): void { queueMicrotask(() => this.report([{ isIntersecting: true }])); }
        unobserve(): void {}
        disconnect(): void {}
      },
    });
    const session = (id: string) => ({ id, harness: 'opencode2', title: `Title of ${id}`, project: 'git:abc1234', projectName: 'alpha', lastActivity: null, subagent: false });
    const message = (id: string) => ({ id, time: null, role: 'user', text: `Text of ${id}`, cut: false, compartment: null });
    const offsets: string[] = [];
    const befores: string[] = [];
    try {
      page.answers['/dashboard/projects'] = { ...envelope, cards: [card], truncated: false };
      page.answers['/dashboard/sessions'] = (query: Record<string, string>) => {
        offsets.push(query.offset!);
        const first = query.offset === '0';
        return { ...envelope, sessions: [session(first ? 'ses_one' : 'ses_two')], total: 2, offset: Number(query.offset), hasMore: first, projects: [], truncated: false };
      };
      page.answers['/dashboard/sessions/detail'] = { ...envelope, session: null };
      page.answers['/dashboard/sessions/compartments'] = { ...envelope, offset: 0, hasMore: false, truncated: false, compartments: [] };
      page.answers['/dashboard/sessions/messages'] = (query: Record<string, string>) => {
        befores.push(query.before ?? '');
        return { ...envelope, session: 'ses_one', messages: [message(query.before ? 'msg_old' : 'msg_new')], older: query.before ? null : 'msg_new' };
      };
      const away = async () => { await page.visible(false); await page.visible(true); };
      await page.start();
      await page.click('project:git:abc1234');
      assert.deepEqual(offsets.splice(0), ['0', '1']);
      await away();
      assert.deepEqual(offsets.splice(0), []);
      assert.match(page.text(), /Title of ses_one.*Title of ses_two/);
      await page.click('refresh');
      assert.equal(offsets.splice(0)[0], '0');

      // The session is found from here on.
      page.answers['/dashboard/sessions/detail'] = {
        ...envelope,
        session: {
          id: 'ses_one', harness: 'opencode2', title: 'Title of ses_one', project: 'git:abc1234', projectName: 'alpha', path: null,
          messagesCount: 2, cacheEventsCount: 0, historianRuns: 0, compartmentCount: 0, factCount: 0, noteCount: 0, smartNoteCount: 0,
          meta: null, tokens: null, historian: [], historianTruncated: false, overhead: [], unavailable: [],
        },
      };
      await page.click('session:ses_one');
      await page.click('part:messages');
      await page.click('messages-older');
      assert.deepEqual(befores.splice(0), ['', 'msg_new']);
      page.asked();
      await away();
      assert.deepEqual(befores.splice(0), []);
      assert.match(page.text(), /Text of msg_old.*Text of msg_new/);
      assert.deepEqual(page.asked(), ['/dashboard/sessions/detail'], 'what is not a paged list is read again');
      await page.click('refresh');
      assert.deepEqual(befores.splice(0), ['']);
      assert.doesNotMatch(page.text(), /Text of msg_old/);
    } finally {
      Reflect.deleteProperty(globalThis, 'IntersectionObserver');
      page.close();
    }
  });

  test('shows the read time of the oldest data of an opened session', async () => {
    const page = await openPage();
    try {
      page.answers['/dashboard/projects'] = { ...envelope, cards: [found], truncated: false };
      page.answers['/dashboard/sessions'] = sessions;
      page.answers['/dashboard/sessions/detail'] = detail();
      page.answers['/dashboard/sessions/compartments'] = compartmentPage([]);
      page.answers['/dashboard/sessions/facts'] = { ...envelope, offset: 0, hasMore: false, truncated: false, facts: [] };
      await page.start();
      await page.click('project:git:abc1234');
      await page.click('session:ses_one');
      const opened = page.notice();
      await page.wait(60_000);
      await page.click('part:facts');
      assert.equal(page.notice(), opened, 'the header is as old as when the session was opened');
      await page.click('refresh');
      const refreshed = page.notice();
      assert.notEqual(refreshed, opened);
      // The compartments were read when the session was opened, and not since.
      await page.click('part:compartments');
      assert.equal(page.notice(), opened);
    } finally {
      page.close();
    }
  });

  // Two files with one key would overwrite each other's text without a type error.
  test('gives every text its own key', () => {
    const files = [sharedCopy, projectsCopy, sessionsCopy, cacheCopy, directivesCopy, configCopy, logsCopy, memoriesCopy, dreamerCopy, primersCopy, workspacesCopy];
    const keys = files.flatMap((file) => Object.keys(file.en));
    assert.deepEqual(keys.filter((key, index) => keys.indexOf(key) !== index), []);
  });
});
