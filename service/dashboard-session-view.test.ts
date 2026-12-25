import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { projectsView } from '../dashboard/controller-projects.js';
import { envelope, openView, settle, type Ask } from './dashboard-view-harness.js';

const card = { identity: 'git:abc1234', name: 'alpha', path: '/work/alpha', harnesses: ['opencode2'], sessions: 1, memories: 2, workspace: null, lastActivity: null };
const row = { id: 'ses_one', harness: 'opencode2', title: 'First session', project: 'git:abc1234', projectName: 'alpha', lastActivity: null, subagent: false };
const sessions = { ...envelope, sessions: [row], total: 1, offset: 0, hasMore: false, projects: [], truncated: false };
const detail = (over: object = {}) => ({
  ...envelope,
  session: {
    id: 'ses_one', harness: 'opencode2', title: 'First session', project: 'git:abc1234', projectName: 'alpha', path: '/work/alpha',
    messagesCount: 7, cacheEventsCount: 3, historianRuns: 1, compartmentCount: 2, factCount: 0, noteCount: 1, smartNoteCount: 1,
    meta: null, tokens: null, historian: [], historianTruncated: false, overhead: [], unavailable: [], ...over,
  },
});
const compartment = (id: number, over: object = {}) => ({
  id, sequence: id, startMessage: id * 10, endMessage: id * 10 + 9, startMessageId: null, endMessageId: null, startTime: null, endTime: null,
  title: `Heading ${id}`, content: `U: content ${id}\nanswer ${id}`, p1: null, p2: null, p3: null, p4: null, importance: 50, episodeType: null,
  legacy: false, createdAt: null, cut: false, ...over,
});
const page = (compartments: object[] | null, over: object = {}) => ({ ...envelope, offset: 0, hasMore: false, truncated: false, compartments, ...over });

type Answers = Record<string, (query: Record<string, string>) => object | null>;
const open = async (answers: Answers = {}) => {
  const view = await openView(projectsView, ({ path, query }: Ask) => {
    if (answers[path]) return answers[path]!(query);
    if (path === '/dashboard/projects') return { ...envelope, cards: [card], truncated: false };
    if (path === '/dashboard/sessions') return sessions;
    if (path === '/dashboard/sessions/detail') return detail();
    if (path === '/dashboard/sessions/compartments') return page([compartment(2, { title: 'Second part' }), compartment(1)]);
    return null;
  });
  await view.click('project:git:abc1234');
  view.asked();
  await view.click('session:ses_one');
  return view;
};

const paths = (asked: Ask[]) => asked.map((ask) => ask.path.replace('/dashboard/sessions/', ''));

describe('dashboard session view', () => {
  test('opens a session with its header and reads only the header and the compartments', async () => {
    const view = await open();
    assert.deepEqual(view.asked(), [
      { path: '/dashboard/sessions/detail', query: { session: 'ses_one' } },
      { path: '/dashboard/sessions/compartments', query: { session: 'ses_one', offset: '0' } },
    ]);
    assert.equal(view.byClass('mcp-heading')[0]!.textContent, 'First session');
    assert.match(view.text(), /OC2 alpha ses_one/);
    assert.equal(view.byClass('project-detail-title').length, 0, 'the project header hides');
    assert.equal(view.byClass('search-input').length, 0, 'the list is gone');
    assert.deepEqual(view.byClass('tab-pill').map((tab) => tab.textContent), ['Compartments (2)']);
  });

  test('goes back to the list without reading it again, and forgets the session', async () => {
    const view = await open();
    view.asked();
    await view.click('session-back');
    assert.deepEqual(view.asked(), []);
    assert.equal(view.byClass('project-detail-title')[0]!.textContent, 'alpha');
    assert.equal(view.byClass('mcp-session-title')[0]!.textContent, 'First session');
    assert.doesNotMatch(view.root().text, /Second part|content 2/);
    assert.equal(view.view.resources().length, 1);
  });

  test('shows each compartment with its range, importance, type, and dates, newest first', async () => {
    const view = await open({
      '/dashboard/sessions/compartments': () => page([
        compartment(3, { importance: 85, episodeType: 'design, bug', legacy: true, startTime: '2026-03-02T09:05:00.000', endTime: '2026-03-02T10:15:00.000' }),
        compartment(2, { importance: 10, createdAt: '2026-03-01T08:00:00.000' }),
      ]),
    });
    assert.match(view.text(), /#3 Messages 30–39 imp 85 · critical design bug legacy Mar 2 09:05 → Mar 2 10:15 ▼ Heading 3/);
    assert.match(view.text(), /#2 Messages 20–29 imp 10 · minimal created Mar 1 08:00 ▼ Heading 2/);
    assert.equal(view.byClass('red')[0]!.getAttribute('title'), 'Importance 85/100 · critical — decay rate (higher stays at verbose tiers longer)');
    assert.doesNotMatch(view.text(), /content 3/);
  });

  test('opens one compartment, chooses its tier, and falls back to a denser one', async () => {
    const view = await open({
      '/dashboard/sessions/compartments': () => page([compartment(2, { p1: 'U: full text\nmore', p2: 'short text', cut: true }), compartment(1)]),
    });
    await view.click('compartment:2');
    assert.deepEqual(view.byClass('mcp-line').map((line) => `${line.className.includes('user') ? '*' : ''}${line.textContent}`), ['*U: full text', 'more']);
    assert.match(view.text(), /This text is cut\./);
    assert.deepEqual(view.byClass('mcp-tier').map((tier) => tier.textContent), ['P1', 'P2', 'P3', 'P4']);
    assert.equal(view.byFocus('tier:2:p3')!.getAttribute('title'), 'P3 is empty — falls back to a denser tier');
    await view.click('tier:2:p4');
    assert.deepEqual(view.byClass('mcp-line').map((line) => line.textContent), ['short text']);
    await view.click('compartment:1');
    assert.deepEqual(view.byClass('mcp-line').map((line) => line.textContent), ['U: content 1', 'answer 1']);
    assert.equal(view.byClass('mcp-tier').length, 0, 'a compartment without tiers has no tier menu');
    await view.click('compartment:1');
    assert.equal(view.byClass('mcp-line').length, 0);
  });

  test('draws one bar for each compartment, as wide as its share of the messages', async () => {
    const view = await open({
      '/dashboard/sessions/compartments': () => page([compartment(2, { startMessage: 30, endMessage: 99, importance: 70 }), compartment(1, { startMessage: 0, endMessage: 29, importance: 30 })]),
    });
    const bars = view.byClass('timeline-segment');
    assert.deepEqual(bars.map((bar) => bar.getAttribute('title')), ['#2: Heading 2 · imp 70 high', '#1: Heading 1 · imp 30 low']);
    assert.deepEqual(bars.map((bar) => Math.round(parseFloat(bar.style.width!))), [70, 29]);
    assert.match(bars[0]!.style.background!, /--chart-warn\) 78%/);
    assert.match(bars[1]!.style.background!, /--chart-neutral\) 55%/);
    await view.click('bar:1');
    assert.equal(view.byClass('mcp-line').length, 2);
  });

  test('reads every page of compartments', async () => {
    const view = await open({
      '/dashboard/sessions/compartments': (query) => query.offset === '0'
        ? page([compartment(2)], { hasMore: true })
        : page([compartment(1)], { offset: 1 }),
    });
    assert.deepEqual(view.asked().map((ask) => ask.query.offset).slice(-2), ['0', '1']);
    assert.equal(view.byClass('timeline-segment').length, 2);
  });

  test('says when it loads, when there is none, and when it cannot be read', async () => {
    const empty = await open({ '/dashboard/sessions/compartments': () => page([]) });
    assert.match(empty.text(), /📜 No compartments/);
    assert.equal(empty.byClass('timeline-bar').length, 0);

    const unreadable = await open({ '/dashboard/sessions/compartments': () => page(null, { state: 'unsupported' }) });
    assert.match(unreadable.text(), /Unavailable: this page cannot read the form/);

    const gone = await open({ '/dashboard/sessions/detail': () => ({ ...envelope, session: null }) });
    assert.match(gone.text(), /This session was not found\./);

    const slow = await open();
    await slow.click('session-back');
    slow.hold();
    await slow.click('session:ses_one');
    assert.match(slow.text(), /Loading\.\.\./);
    assert.equal(slow.byClass('mcp-heading')[0]!.textContent, 'First session', 'the title of the list stands in');
    await slow.release();
    await settle();
    assert.match(slow.text(), /Heading 1/);
  });

  test('reads the header and the compartments again on Refresh', async () => {
    const view = await open();
    view.asked();
    await Promise.all(view.view.resources().map((resource) => resource.reload()));
    assert.deepEqual(paths(view.asked()), ['detail', 'compartments']);
  });
});
