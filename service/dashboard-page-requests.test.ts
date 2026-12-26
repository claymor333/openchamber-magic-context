import assert from 'node:assert/strict';
import { afterEach, describe, mock, test } from 'node:test';
import { openPage } from './dashboard-page-harness.js';
import { card as project, sessions } from './dashboard-session-harness.js';

const envelope = { schemaVersion: 1, observedAt: '2026-01-01T00:00:00.000Z', state: 'ready' };
const names = Array.from({ length: 9 }, (_, index) => `C${index + 1}`);
const memory = (category: string) => ({
  id: names.indexOf(category) + 1, project: project.identity, category, content: `Fact of ${category}`, status: 'active', sourceType: 'historian',
  seenCount: 1, retrievalCount: 0, firstSeenAt: null, createdAt: null, updatedAt: null, lastSeenAt: null,
  mergedFrom: [], importance: 50, scope: 'project', shareable: false, hasEmbedding: true, sourceName: null,
});

type Page = Awaited<ReturnType<typeof openPage>>;

/** A page with one project of nine memory categories, with that project open. */
const openProject = async (): Promise<Page> => {
  const page = await openPage();
  Object.assign(page.answers, {
    '/dashboard/projects': { ...envelope, cards: [project], truncated: false },
    '/dashboard/sessions': sessions,
    '/dashboard/memories/mural': { ...envelope, mural: null },
    '/dashboard/memories/stats': {
      ...envelope,
      stats: { total: 9, active: 9, permanent: 0, archived: 0, withEmbeddings: 9, categories: names.map((category) => ({ category, count: 1 })) },
    },
    '/dashboard/memories': (query: Record<string, string>) => ({ ...envelope, memories: [memory(query.category!)], offset: 0, hasMore: false, truncated: false }),
  });
  await page.start();
  await page.click(`project:${project.identity}`);
  page.requests();
  return page;
};

/** Answers held requests one by one until none waits. */
const drain = async (page: Page): Promise<void> => {
  while (page.holding()) await page.step();
};

/** The categories whose memories were asked for, with the search that was asked for. */
const categoryReads = (requests: Array<{ path: string; query: Record<string, string> }>) =>
  requests.filter((request) => request.path === '/dashboard/memories').map((request) => `${request.query.category} ${request.query.search ?? ''}`.trim());

const shown = (page: Page) => names.filter((name) => page.text().includes(`Fact of ${name}`));

const search = async (page: Page, text: string): Promise<void> => {
  const input = page.find('memory-search');
  input.value = text;
  input.emit('input');
  // The box waits 300 ms after the last key.
  await new Promise((resolve) => setTimeout(resolve, 350));
  await page.wait(0);
};

describe('dashboard page requests', () => {
  afterEach(() => mock.timers.reset());

  test('keeps at most 4 requests open when nine categories are read', async () => {
    const page = await openProject();
    page.held.add('/dashboard/memories');
    await page.click('project-tab:memories');
    assert.equal(page.holding(), 4);
    await drain(page);
    assert.equal(page.mostOpen(), 4, 'most open requests');
    assert.equal(page.refused(), 0);
    assert.deepEqual(shown(page), names);
    assert.doesNotMatch(page.text(), /Retry/);
  });

  test('keeps at most 4 requests open on Refresh, with all nine categories read again', async () => {
    const page = await openProject();
    await page.click('project-tab:memories');
    page.requests();
    for (const path of ['/dashboard/status', '/dashboard/memories', '/dashboard/memories/stats', '/dashboard/memories/mural']) page.held.add(path);
    await page.click('refresh');
    await drain(page);
    assert.equal(page.mostOpen(), 4, 'most open requests');
    assert.equal(page.refused(), 0);
    assert.equal(categoryReads(page.requests()).length, 9);
    assert.deepEqual(shown(page), names);
    assert.doesNotMatch(page.text(), /Retry/);
  });

  test('does not send the waiting reads of a search that a new one replaced', async () => {
    const page = await openProject();
    page.held.add('/dashboard/memories');
    await page.click('project-tab:memories');
    page.requests();
    await search(page, 'fact');
    await drain(page);
    const reads = categoryReads(page.requests());
    assert.deepEqual(reads.filter((read) => !read.endsWith('fact')), [], 'the five old reads that waited');
    assert.equal(reads.length, 9);
    assert.equal(page.mostOpen(), 4, 'most open requests');
    assert.equal(page.refused(), 0);
    assert.deepEqual(shown(page), names);
  });

  test('does not read a closed category on Refresh, and reads it anew when it opens', async () => {
    const page = await openProject();
    await page.click('project-tab:memories');
    await page.click('memory-category:C1');
    page.requests();
    await page.visible(false);
    await page.visible(true);
    await page.click('memory-category:C1');
    assert.deepEqual(categoryReads(page.requests()), [], 'a return to the page keeps what was read');
    await page.click('memory-category:C1');
    await page.click('refresh');
    assert.deepEqual(categoryReads(page.requests()), names.slice(1), 'Refresh');
    await page.click('memory-category:C1');
    assert.deepEqual(categoryReads(page.requests()), ['C1'], 'it is read when it opens');
    assert.deepEqual(shown(page), names);
  });

  for (const [name, leave] of [
    ['another tab of the project is opened', (page: Page) => page.click('project-tab:sessions')],
    ['the project is left', (page: Page) => page.click('project-back')],
    ['another view is opened', (page: Page) => page.open('logs')],
  ] as const) {
    test(`does not send the waiting memory reads when ${name}`, async () => {
      const page = await openProject();
      page.held.add('/dashboard/memories');
      await page.click('project-tab:memories');
      await leave(page);
      await drain(page);
      assert.equal(categoryReads(page.requests()).length, 4, 'only those already sent');
      assert.ok(page.mostOpen() <= 4, `most open requests: ${page.mostOpen()}`);
      assert.equal(page.refused(), 0);
    });
  }

  test('does not send the waiting read of a view that was left, and reads it when the user returns', async () => {
    const page = await openProject();
    page.answers['/dashboard/directives'] = { ...envelope, active: 0, dismissed: 0, candidateTotal: 0, memories: [], candidates: [], truncated: false };
    page.held.add('/dashboard/memories');
    await page.click('project-tab:memories');
    await page.open('directives');
    await page.open('logs');
    await drain(page);
    assert.ok(!page.requests().some((request) => request.path === '/dashboard/directives'), 'the read waited when the view was left');
    await page.open('directives');
    assert.ok(page.requests().some((request) => request.path === '/dashboard/directives'));
    assert.doesNotMatch(page.notice(), /Unavailable/);
    assert.ok(page.mostOpen() <= 4, `most open requests: ${page.mostOpen()}`);
  });

  /** The Config view with one project chosen, whose read still waited when the user left the view. */
  const leaveWaitingProject = async (before: (page: Page) => Promise<unknown> = async () => undefined) => {
    const page = await openPage();
    const file = (path: string) => ({ state: 'ready', path, rows: [], truncated: false });
    Object.assign(page.answers, {
      '/dashboard/config': {
        ...envelope, user: file('/home/u/magic-context.jsonc'), projects: [{ id: 'p1', name: 'one', path: '/work/one', state: 'ready' }], projectCount: 1, truncated: false,
      },
      '/dashboard/config/project': { ...envelope, project: 'p1', file: file('/work/one/magic-context.jsonc') },
    });
    await page.start();
    await page.open('config');
    await page.click('config-projects');
    // Four reads of other views take all four places, so that the project's read has to wait.
    for (const path of ['/dashboard/status', '/dashboard/directives', '/dashboard/logs', '/dashboard/cache/sessions']) page.held.add(path);
    await page.open('directives');
    await page.open('logs');
    await page.open('cache');
    await page.open('config');
    await page.click('config-project-p1');
    await before(page);
    await page.open('logs');
    await page.release();
    page.requests();
    return page;
  };
  const projectReads = (page: Page) => page.requests().map((request) => request.path).filter((path) => path.startsWith('/dashboard/config/'));

  test('reads the selected project of the Config view when its waiting read was not sent', async () => {
    const page = await leaveWaitingProject((current) => current.click('config-user'));
    await page.open('config');
    assert.deepEqual(projectReads(page), [], 'the user file is on screen');
    // As in dashboard v0.21.7, Project Configs shows the cards again, so no project is read yet.
    await page.click('config-projects');
    assert.deepEqual(projectReads(page), []);
    await page.click('config-project-p1');
    assert.deepEqual(projectReads(page), ['/dashboard/config/project']);
    assert.match(page.text(), /\/work\/one\/magic-context\.jsonc/);
  });

  test('reads the chosen project again when the user returns to it and its waiting read was not sent', async () => {
    const page = await leaveWaitingProject();
    await page.open('config');
    assert.deepEqual(projectReads(page), ['/dashboard/config/project']);
    assert.match(page.text(), /\/work\/one\/magic-context\.jsonc/);
  });

  test('reads the steps of the Cache view after Resume when a waiting read of them was not sent', async () => {
    const page = await openPage();
    const steps = (lastActivity: string) => ({
      ...envelope, sessions: [{ id: 'a', harness: 'opencode2', title: 'A session', subagent: false, lastActivity, events: 1, busts: 0, ratio: null, neutral: true }],
    });
    page.answers['/dashboard/cache/sessions'] = steps('first');
    await page.start();
    // Three reads of other views stay open, which leaves one place.
    for (const path of ['/dashboard/directives', '/dashboard/logs', '/dashboard/config']) page.held.add(path);
    await page.open('directives');
    await page.open('logs');
    await page.open('config');
    await page.open('cache');
    page.focus(true);
    await page.wait(2_000);
    // The session moved. The timed read of the list takes the last place.
    page.answers['/dashboard/cache/sessions'] = steps('second');
    page.held.add('/dashboard/cache/sessions');
    await page.wait(1_000);
    // Pause, and a return to the page, which asks for the status line only.
    await page.click('cache-pause');
    page.held.add('/dashboard/status');
    await page.visible(false);
    await page.visible(true);
    page.requests();
    // The list arrives. The list of the other tools is read, then the status line takes the place, and
    // the read of the steps has to wait.
    await page.step('/dashboard/cache/sessions');
    assert.deepEqual(page.requests().map((request) => request.path), ['/dashboard/cache/tools', '/dashboard/status']);
    await page.open('logs');
    await page.release();
    await page.open('cache');
    page.requests();
    await page.click('cache-pause');
    await page.wait(2_000);
    assert.ok(page.requests().some((request) => request.path === '/dashboard/cache/events'), 'the steps are read again');
    assert.equal(page.refused(), 0);
  });

  for (const [name, act, first] of [
    ['the status line', (page: Page) => page.click('refresh'), ['/dashboard/status']],
    ['the Cache view', (page: Page) => page.open('cache'), ['/dashboard/status', '/dashboard/cache/sessions']],
  ] as const) {
    test(`sends the read for ${name} before the memory reads that wait`, async () => {
      const page = await openProject();
      page.held.add('/dashboard/memories');
      await page.click('project-tab:memories');
      page.requests();
      await act(page);
      assert.deepEqual(page.requests(), [], 'all four places are taken');
      for (const _ of first) await page.step();
      assert.deepEqual(page.requests().slice(0, first.length).map((request) => request.path), first);
      await drain(page);
      assert.equal(page.mostOpen(), 4, 'most open requests');
      assert.equal(page.refused(), 0);
    });
  }
});

describe('dashboard page requests of the Dreamer and Primers tabs and the Workspaces view', () => {
  afterEach(() => mock.timers.reset());

  const at = '2026-01-01T00:00:00.000Z';
  const run = (id: number) => ({
    id, identity: project.identity, projectName: 'alpha', startedAt: at, finishedAt: at, durationMs: 1, holderId: 'holder', tasksSucceeded: 1,
    tasksFailed: 0, smartNotesSurfaced: 0, smartNotesPending: 0, memoryChanges: { written: 1, deleted: 0, archived: 0, merged: 0 }, tasks: [],
  });
  const answers = {
    '/dashboard/dreamer': { ...envelope, lease: { holder: null, lastRunAt: null }, userConfig: 'ready', projects: [], truncated: false },
    '/dashboard/dreamer/runs': { ...envelope, runs: [1, 2, 3, 4, 5].map(run), truncated: false },
    '/dashboard/dreamer/changes': { ...envelope, changes: { written: [], archived: [], merged: [] }, approximate: false, truncated: false },
    '/dashboard/primers': {
      ...envelope, candidates: [], truncated: false,
      primers: [{ id: 1, identity: project.identity, question: 'Primer question', answer: null, status: 'active', totalSupport: 1, lastObservedAt: null, answerRefreshedAt: null, createdAt: null }],
    },
    '/dashboard/workspaces': {
      ...envelope, truncated: false,
      workspaces: [{ id: 1, name: 'Workspace name', createdAt: null, updatedAt: null, shareCategories: [], members: [] }],
    },
  };

  /** A page whose 4 places are all taken by reads of memory categories that the service holds. */
  const busy = async (): Promise<Page> => {
    const page = await openProject();
    Object.assign(page.answers, answers);
    page.held.add('/dashboard/memories');
    await page.click('project-tab:memories');
    assert.equal(page.holding(), 4);
    page.requests();
    return page;
  };
  const sent = (page: Page, ...paths: string[]) => page.requests().map((request) => request.path).filter((path) => paths.includes(path));

  for (const [tab, paths, shows] of [
    ['dreamer', ['/dashboard/dreamer', '/dashboard/dreamer/runs'], (page: Page) => assert.ok(page.find('run:1'), 'the run history')],
    ['primers', ['/dashboard/primers'], (page: Page) => assert.match(page.text(), /Primer question/)],
  ] as const) {
    test(`keeps the ${tab} reads in the queue, and sends a dropped one when the user returns`, async () => {
      const page = await busy();
      await page.click(`project-tab:${tab}`);
      assert.deepEqual(sent(page, ...paths), [], 'no place is free');
      await page.click('project-tab:sessions');
      await drain(page);
      assert.deepEqual(sent(page, ...paths), [], 'the tab was left before a place was free');
      await page.click(`project-tab:${tab}`);
      assert.deepEqual(sent(page, ...paths), [...paths]);
      shows(page);
      assert.ok(page.mostOpen() <= 4, `most open requests: ${page.mostOpen()}`);
    });
  }

  /** A run opens on a click on its row, which the fake DOM does not reach from the button inside it. */
  const openRun = async (page: Page, id: number): Promise<void> => {
    page.root.find((row) => row.className.startsWith('dream-run-flat-row') && row.find((inside) => inside.getAttribute('data-focus') === `run:${id}`) !== undefined)!.emit('click');
    await page.wait(500);
  };

  test('keeps the reads of a run’s changes in the queue, and sends a dropped one when the run opens again', async () => {
    const page = await openProject();
    Object.assign(page.answers, answers);
    await page.click('project-tab:dreamer');
    page.held.add('/dashboard/dreamer/changes');
    page.requests();
    for (const id of [1, 2, 3, 4, 5]) await openRun(page, id);
    assert.equal(sent(page, '/dashboard/dreamer/changes').length, 4, 'the fifth waits');
    await page.click('project-tab:sessions');
    await drain(page);
    assert.equal(sent(page, '/dashboard/dreamer/changes').length, 0, 'the tab was left before a place was free');
    await page.click('project-tab:dreamer');
    await openRun(page, 5);
    assert.deepEqual(page.requests().filter((request) => request.path === '/dashboard/dreamer/changes').map((request) => request.query.run), ['5']);
  });

  test('keeps the Workspaces read in the queue, and sends a dropped one when the user returns', async () => {
    const page = await busy();
    await page.open('workspaces');
    assert.deepEqual(sent(page, '/dashboard/workspaces'), [], 'no place is free');
    await page.open('logs');
    await drain(page);
    assert.deepEqual(sent(page, '/dashboard/workspaces'), [], 'the view was left before a place was free');
    await page.open('workspaces');
    assert.deepEqual(sent(page, '/dashboard/workspaces'), ['/dashboard/workspaces']);
    assert.match(page.text(), /Workspace name/);
    assert.ok(page.mostOpen() <= 4, `most open requests: ${page.mostOpen()}`);
  });

  test('sends the waiting Workspaces read when its menu entry is chosen again', async () => {
    const page = await busy();
    await page.open('workspaces');
    await page.open('workspaces');
    await drain(page);
    assert.deepEqual(sent(page, '/dashboard/workspaces'), ['/dashboard/workspaces']);
    assert.match(page.text(), /Workspace name/);
  });
});

describe('the Cache view’s reads of the other tools’ session folders', () => {
  afterEach(() => mock.timers.reset());

  const LIST = '/dashboard/cache/tools';

  test('do not block the other pages while the first one is slow', async () => {
    const page = await openPage();
    page.held.add(LIST);
    await page.start();
    await page.open('cache');
    // Each change of a filter asks for the list again, while the reads before it are still open.
    for (let turn = 0; turn < 4; turn += 1) await page.click('cache-unmanaged');
    page.asked();
    await page.open('logs');
    assert.deepEqual(page.asked(), ['/dashboard/logs']);
    await page.open('projects');
    assert.deepEqual(page.asked(), ['/dashboard/projects', '/dashboard/editing']);
    assert.ok(page.mostOpen() <= 4, `most open requests: ${page.mostOpen()}`);
  });

  test('are not sent for a view that was left while the kept choice was read', async () => {
    const page = await openPage();
    page.held.add('storage');
    await page.start();
    await page.open('cache');
    await page.open('logs');
    page.requests();
    await page.release();
    assert.deepEqual(page.requests().filter((request) => request.path === LIST), []);
    await page.open('cache');
    assert.equal(page.requests().filter((request) => request.path === LIST).length, 1);
  });
});
