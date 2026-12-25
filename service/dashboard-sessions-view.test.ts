import assert from 'node:assert/strict';
import { afterEach, describe, mock, test } from 'node:test';
import { projectsView } from '../dashboard/controller-projects.js';
import { envelope, observerOptions, openView, settle, type Ask } from './dashboard-view-harness.js';

afterEach(() => mock.timers.reset());

const card = { identity: 'git:abc1234', name: 'alpha', path: '/work/alpha', harnesses: ['opencode2'], sessions: 1, memories: 2, workspace: null, lastActivity: null };
const session = (id: string, over: object = {}) => ({ id, harness: 'opencode2', title: `Title of ${id}`, project: 'git:abc1234', projectName: 'alpha', lastActivity: new Date(Date.now() - 3 * 3_600_000).toISOString(), subagent: false, ...over });
const list = (sessions: object[] | null, over: object = {}) => ({ ...envelope, sessions, total: sessions?.length ?? null, offset: 0, hasMore: false, projects: [], truncated: false, ...over });

const open = async (sessions: (query: Record<string, string>) => object | null) => {
  const view = await openView(projectsView, ({ path, query }: Ask) => path === '/dashboard/projects' ? { ...envelope, cards: [card], truncated: false }
    : path === '/dashboard/sessions' ? sessions(query) : null);
  view.asked();
  await view.click('project:git:abc1234');
  return view;
};

const titles = (view: Awaited<ReturnType<typeof open>>) => view.byClass('mcp-session-title').map((element) => element.textContent);

describe('dashboard session list', () => {
  // formatRelativeTime of the dashboard: whole units, rounded down, in the largest one.
  test('writes each age as the dashboard does', async () => {
    mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-03-10T12:00:00Z') });
    const ago = (seconds: number) => new Date(Date.now() - seconds * 1_000).toISOString();
    const ages = [5, 10 * 60 + 59, 5 * 3_600 + 3_599, 86_400, 3 * 86_400 - 1, -90, null];
    const view = await open(() => list(ages.map((seconds, index) => session(`ses_${index}`, { lastActivity: seconds === null ? null : ago(seconds) }))));
    assert.deepEqual(view.byClass('card-meta').map((element) => element.textContent.split('Last active: ')[1]),
      ['5s ago', '10m ago', '5h ago', 'yesterday', '2d ago', 'in 1m', '—']);
  });

  test('shows the harness, the title, the project, and the last activity of each session', async () => {
    const view = await open(() => list([session('ses_one'), session('ses_abcdefghij1234567890', { title: '', harness: 'opencode', subagent: true })]));
    assert.deepEqual(titles(view), ['Title of ses_one', 'ses_abcdefghij12345…']);
    assert.deepEqual(view.byClass('pill').map((pill) => `${pill.textContent}:${pill.getAttribute('title') ?? ''}`).slice(-3), ['OC2:OpenCode 2', 'OC:OpenCode', 'subagent:']);
    assert.deepEqual(view.byClass('id-text').map((element) => element.textContent), ['ses_abcdefghij1…']);
    assert.match(view.text(), /alpha · Last active: 3h ago/);
    assert.match(view.text(), /No more sessions/);
  });

  test('says that it loads, that there is no session, and keeps the list after a failed read', async () => {
    let fail = false;
    const view = await open(() => fail ? null : list([session('ses_one')]));
    view.hold();
    void view.view.resources()[0]!.reload();
    assert.match(view.text(), /Title of ses_one/, 'the list stays on screen during a refresh');
    await view.release();
    fail = true;
    await view.view.resources()[0]!.reload();
    assert.match(view.text(), /Title of ses_one/);
    assert.equal(view.view.resources()[0]!.failure, 'error');

    const empty = await open(() => list([]));
    assert.match(empty.text(), /No sessions\./);
    assert.doesNotMatch(empty.text(), /No more sessions/);

    const slow = await openView(projectsView, ({ path }) => path === '/dashboard/projects' ? { ...envelope, cards: [card], truncated: false } : list([]));
    slow.hold();
    await slow.click('project:git:abc1234');
    assert.match(slow.text(), /Loading sessions\.\.\./);
  });

  test('searches after the user stops typing, and filters by harness and subagents from the first page', async () => {
    const view = await open((query) => list([session(query.search ? 'ses_found' : 'ses_one')]));
    mock.timers.enable({ apis: ['setTimeout'] });
    const search = view.byFocus('session-search')!;
    assert.equal(search.getAttribute('placeholder') ?? (search as unknown as { placeholder: string }).placeholder, 'Search sessions...');
    view.asked();
    for (const value of ['d', 'de', 'dep']) {
      search.value = value;
      search.emit('input');
      mock.timers.tick(100);
    }
    await settle();
    assert.deepEqual(view.asked(), []);
    mock.timers.tick(300);
    await settle();
    assert.deepEqual(view.asked().map((ask) => ask.query), [{ project: 'git:abc1234', offset: '0', search: 'dep' }]);
    assert.deepEqual(titles(view), ['Title of ses_found']);

    const harness = view.byFocus('session-harness')!;
    assert.deepEqual(harness.children.map((option) => option.textContent), ['Harness: All', 'OpenCode', 'OpenCode 2']);
    harness.value = 'opencode';
    harness.emit('change');
    await settle();
    const subagents = view.byFocus('session-subagents')!;
    Object.assign(subagents, { checked: true });
    subagents.emit('change');
    await settle();
    assert.deepEqual(view.asked().map((ask) => ask.query), [
      { project: 'git:abc1234', offset: '0', search: 'dep', harness: 'opencode' },
      { project: 'git:abc1234', offset: '0', search: 'dep', harness: 'opencode', subagents: '1' },
    ]);
  });

  // The route refuses a longer search, and the list would read as unavailable.
  test('searches the first 200 characters of a longer text, and keeps a character whole', async () => {
    const view = await open(() => list([session('ses_one')]));
    mock.timers.enable({ apis: ['setTimeout'] });
    const search = view.byFocus('session-search')!;
    view.asked();
    for (const value of ['a'.repeat(250), `${'b'.repeat(199)}😀`]) {
      search.value = value;
      search.emit('input');
      mock.timers.tick(300);
      await settle();
    }
    assert.deepEqual(view.asked().map((ask) => ask.query.search), ['a'.repeat(200), 'b'.repeat(199)]);
    assert.equal((search as unknown as { maxLength: number }).maxLength, 200);
  });

  test('reads the next page of 50 when the end of the list comes into view', async () => {
    const page = (offset: number) => list(Array.from({ length: offset === 100 ? 20 : 50 }, (_, index) => session(`ses_${offset + index}`)), { offset, hasMore: offset < 100 });
    const view = await open((query) => page(Number(query.offset)));
    assert.equal(titles(view).length, 50);
    view.asked();
    view.hold();
    await view.scrollToEnd();
    assert.match(view.text(), /Loading more\.\.\./);
    await view.release();
    assert.deepEqual(view.asked().map((ask) => ask.query.offset), ['50', '100'], 'a page that leaves the end on screen asks again');
    assert.equal(titles(view).length, 120);
    assert.match(view.text(), /No more sessions/);
    await view.scrollToEnd();
    assert.deepEqual(view.asked(), []);
  });

  // On a wide page the content scrolls. A margin of the screen alone does not reach into it.
  test('looks 200 px ahead of the end also inside a scroller of the page', async () => {
    await open(() => list([session('ses_a')], { hasMore: true }));
    assert.deepEqual(observerOptions(), { rootMargin: '200px', scrollMargin: '200px' });
  });

  test('starts again at the first page on Refresh, and says when the list was cut', async () => {
    const view = await open((query) => list([session(`ses_${query.offset}`)], { offset: Number(query.offset), hasMore: query.offset === '0', truncated: true }));
    await view.scrollToEnd();
    assert.equal(titles(view).length, 2);
    await view.scrollToEnd(false);
    await view.view.resources()[0]!.reload();
    await settle();
    assert.equal(titles(view).length, 1);
    assert.match(view.text(), /Only the newest entries are shown\./);
  });
});
