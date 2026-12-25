import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { projectsView } from '../dashboard/controller-projects.js';
import { envelope, openView, type Ask } from './dashboard-view-harness.js';

const PROJECT = 'git:abc1234';
const card = { identity: PROJECT, name: 'alpha', path: '/work/alpha', harnesses: ['opencode2'], sessions: 1, memories: 2, workspace: null, lastActivity: null };
const local = (day: number) => new Date(2026, 11, day, 12, 0).toISOString();
const shown = (day: number) => new Date(2026, 11, day, 12, 0).toLocaleDateString('en');

const primer = (id: number, over: object = {}) => ({
  id, identity: PROJECT, question: `Question ${id}`, answer: `Answer ${id}`, status: 'active', totalSupport: 3,
  lastObservedAt: local(20), answerRefreshedAt: local(21), createdAt: local(1), ...over,
});
const candidate = (id: number, over: object = {}) => ({
  id, identity: PROJECT, question: `Candidate ${id}`, sessionId: 'ses_abcdefghij1234567890', compartmentStart: 2, compartmentEnd: 5,
  sourceMessageTime: local(19), ...over,
});
const primers = (promoted: object[] | null, candidates: object[] | null, over: object = {}) =>
  ({ ...envelope, primers: promoted, candidates, truncated: false, ...over });

const open = async (answer: () => object | null = () => primers([], [])) => {
  const view = await openView(projectsView, ({ path }: Ask) => path === '/dashboard/projects' ? { ...envelope, cards: [card], truncated: false }
    : path === '/dashboard/sessions' ? { ...envelope, sessions: [], total: 0, offset: 0, hasMore: false, projects: [], truncated: false }
    : path === '/dashboard/primers' ? answer()
    : null);
  await view.click(`project:${PROJECT}`);
  view.asked();
  return view;
};
type View = Awaited<ReturnType<typeof open>>;

const openTab = async (answer?: () => object | null) => {
  const view = await open(answer);
  await view.click('project-tab:primers');
  return view;
};

const texts = (view: View, name: string) => view.byClass(name).map((element) => element.text);
const cardsOf = (view: View) => view.byClass('memory-card');
const meta = (view: View, index: number) => cardsOf(view)[index]!.findAll((element) => element.className === 'card-meta')[0]!.children;
const described = (view: View, index: number) => meta(view, index).map((part) => [part.textContent, part.getAttribute('title')]);

describe('dashboard Primers tab', () => {
  test('comes after Dreamer, and reads the project only when it is opened', async () => {
    const view = await open();
    assert.deepEqual(view.byClass('project-tab').map((tab) => tab.textContent), ['Sessions', 'Memories', 'Dreamer', 'Primers']);
    await view.click('project-tab:primers');
    assert.deepEqual(view.asked(), [{ path: '/dashboard/primers', query: { project: PROJECT } }]);
  });

  test('lists the promoted primers in the order sent, with their dates, tooltips, and answers', async () => {
    const view = await openTab(() => primers([
      primer(2),
      primer(1, { status: 'archived', totalSupport: 0, lastObservedAt: null, answerRefreshedAt: null, answer: null }),
    ], []));
    assert.deepEqual(texts(view, 'category-header'), ['Promoted (2)', 'Candidates (0)']);
    assert.deepEqual(texts(view, 'card-title'), ['Question 2', 'Question 1']);
    assert.deepEqual(described(view, 0), [['active', null], ['support 3', null], [`seen ${shown(20)}`, 'last time this question recurred'], [`refreshed ${shown(21)}`, 'last answer refresh']]);
    assert.deepEqual(meta(view, 1).map((part) => part.textContent), ['archived', 'support 0', 'seen never', 'refreshed never']);
    assert.deepEqual([meta(view, 0)[0]!.className, meta(view, 1)[0]!.className], ['pill green', 'pill']);
    assert.deepEqual(texts(view, 'primer-answer'), ['Answer 2', 'Answer not synthesized yet.']);
  });

  test('lists the candidates with their session and compartment range', async () => {
    const view = await openTab(() => primers([], [
      candidate(2),
      candidate(1, { sessionId: 'ses_short', compartmentStart: 0, sourceMessageTime: null }),
    ]));
    assert.deepEqual(texts(view, 'category-header'), ['Promoted (0)', 'Candidates (2)']);
    assert.deepEqual(described(view, 0), [['candidate', null], [`seen ${shown(19)}`, 'when this question was observed'],
      ['session: ses_abcd…7890', 'ses_abcdefghij1234567890'], ['compartments: 2–5', null]]);
    assert.deepEqual(meta(view, 1).map((part) => part.textContent), ['candidate', 'seen never', 'session: ses_short']);
  });

  test('has no control, and shows stored text as text', async () => {
    const view = await openTab(() => primers([primer(1, { question: '<b>question</b>', answer: '<img src=x>\nsecond line' })], [candidate(1, { question: '<i>candidate</i>' })]));
    assert.match(view.text(), /<b>question<\/b>.*<img src=x>\nsecond line.*<i>candidate<\/i>/s);
    assert.equal(view.byTag('b').length + view.byTag('img').length + view.byTag('i').length, 0);
    assert.deepEqual(view.byTag('button').map((element) => element.getAttribute('data-focus')), ['project-back', 'project-tab:sessions', 'project-tab:memories', 'project-tab:dreamer', 'project-tab:primers']);
  });

  test('removes its text when the user leaves it, and reads again on the next visit', async () => {
    const view = await openTab(() => primers([primer(1)], [candidate(1)]));
    const element = view.byClass('mcp-primers')[0]!;
    await view.click('project-tab:sessions');
    assert.equal(element.text, '');
    view.asked();
    await view.click('project-tab:primers');
    assert.equal(view.asked().length, 1);
    const again = view.byClass('mcp-primers')[0]!;
    await view.click('project-back');
    assert.equal(again.text, '');
  });

  test('says that it loads and that there is nothing, as the dashboard does', async () => {
    const view = await open();
    view.hold();
    await view.click('project-tab:primers');
    assert.match(view.text(), /Loading primers….*Loading candidates…/);
    assert.doesNotMatch(view.text(), /No primers promoted yet|No pending candidates|\(0\)/);
    await view.release();
    assert.match(view.text(), /❓ No primers promoted yet\. Durable standing questions about how this project works, surfaced as they recur across days\./);
    assert.match(view.text(), /📝 No pending candidates\. The historian records standing questions here; one is promoted to a primer once it recurs on a later day\./);
  });

  test('shows a list that could not be read as unavailable, never as empty or zero', async () => {
    const part = await openTab(() => primers(null, [candidate(1)], { state: 'partial' }));
    assert.deepEqual(texts(part, 'category-header'), ['Promoted', 'Candidates (1)']);
    assert.match(part.text(), /Promoted Unavailable: the data could not be read\./);
    assert.doesNotMatch(part.text(), /No primers promoted yet/);

    const failed = await openTab(() => null);
    assert.match(failed.text(), /Unavailable: the data could not be read\./);
    assert.doesNotMatch(failed.text(), /No primers|No pending|Loading|\(0\)/);

    const old = await openTab(() => primers(null, null, { state: 'unsupported' }));
    assert.match(old.text(), /Unavailable: this page cannot read the form/);
  });

  test('keeps the lists after a failed read, and shows values that could not be read as unavailable', async () => {
    let fail = false;
    const view = await openTab(() => fail ? null : primers([primer(1, { totalSupport: null })], [candidate(1, { sessionId: null })]));
    assert.match(view.text(), /support —/);
    assert.match(view.text(), /session: —/);
    fail = true;
    await view.view.resources()[0]!.reload();
    assert.match(view.text(), /Question 1/);
    assert.equal(view.view.resources()[0]!.failure, 'error');
  });

  test('says when the lists are shortened', async () => {
    const view = await openTab(() => primers([primer(1)], [candidate(1)], { truncated: true }));
    assert.match(view.text(), /This list is shortened\./);
  });
});
