import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { projectsView } from '../dashboard/controller-projects.js';
import { card as project, sessions } from './dashboard-session-harness.js';
import { envelope, openView, type Ask } from './dashboard-view-harness.js';

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
export const memory = (id: number, over: object = {}) => ({
  id, project: 'git:abc1234', category: 'CONSTRAINTS', content: `Fact ${id}`, status: 'active', sourceType: 'historian',
  seenCount: 3, retrievalCount: 1, firstSeenAt: hoursAgo(50), createdAt: hoursAgo(49), updatedAt: hoursAgo(2), lastSeenAt: hoursAgo(1),
  mergedFrom: [], importance: 85, scope: 'project', shareable: false, hasEmbedding: true, sourceName: null, ...over,
});
export const statsOf = (categories: Record<string, number>, over: object = {}) => ({
  ...envelope,
  stats: {
    total: 9, active: 7, permanent: 1, archived: 1, withEmbeddings: 4,
    categories: Object.entries(categories).map(([category, count]) => ({ category, count })), ...over,
  },
});
export const pageOf = (memories: object[] | null, over: object = {}) => ({ ...envelope, memories, offset: 0, hasMore: false, truncated: false, ...over });

type Answers = Partial<Record<string, (query: Record<string, string>) => object | null>>;

export const openMemories = async (answers: Answers = {}, before: (view: Awaited<ReturnType<typeof openView>>) => void = () => undefined) => {
  const view = await openView(projectsView, ({ path, query }: Ask) => {
    if (answers[path]) return answers[path]!(query);
    if (path === '/dashboard/projects') return { ...envelope, cards: [project], truncated: false };
    if (path === '/dashboard/sessions') return sessions;
    if (path === '/dashboard/memories/stats') return statsOf({ NAMING: 1, CONSTRAINTS: 2, ARCHITECTURE: 0 });
    if (path === '/dashboard/memories') {
      return pageOf(query.category === 'NAMING' ? [memory(3, { category: 'NAMING' })] : [memory(2), memory(1)]);
    }
    return null;
  });
  await view.click('project:git:abc1234');
  view.asked();
  before(view);
  await view.click('project-tab:memories');
  return view;
};

const ids = (view: Awaited<ReturnType<typeof openMemories>>) => view.byClass('mcp-memory-id').map((element) => element.textContent);
const named = (view: Awaited<ReturnType<typeof openMemories>>) => view.byClass('mcp-category-name').map((element) => element.textContent);

describe('dashboard memories', () => {
  test('reads the counts and then each category of the project, and only with the tab open', async () => {
    const view = await openMemories();
    assert.deepEqual(view.byClass('project-tab').map((tab) => tab.textContent), ['Sessions', 'Memories']);
    assert.deepEqual(view.asked().filter((ask) => ask.path.startsWith('/dashboard/memories') && !ask.path.endsWith('/mural')), [
      { path: '/dashboard/memories/stats', query: { project: 'git:abc1234', status: 'live' } },
      { path: '/dashboard/memories', query: { project: 'git:abc1234', category: 'CONSTRAINTS', status: 'live', offset: '0' } },
      { path: '/dashboard/memories', query: { project: 'git:abc1234', category: 'NAMING', status: 'live', offset: '0' } },
    ]);
    // Categories by name, without the empty ones, each with its count.
    assert.deepEqual(named(view), ['CONSTRAINTS', 'NAMING']);
    assert.deepEqual(view.byClass('category-count').map((element) => element.textContent), ['(2)', '(1)']);
    assert.deepEqual(ids(view), ['#2', '#1', '#3']);
  });

  test('shows each memory with the dashboard\'s marks, as text only', async () => {
    const view = await openMemories({
      '/dashboard/memories/stats': () => statsOf({ NAMING: 2 }),
      '/dashboard/memories': () => pageOf([
        memory(7, { content: `<b>${'x'.repeat(120)}</b>`, status: 'permanent', sourceType: 'agent', scope: 'universe', shareable: true, hasEmbedding: false }),
        memory(8, { importance: null, seenCount: null, sourceType: null, hasEmbedding: null, updatedAt: null }),
      ]),
    });
    const [first] = view.byClass('mcp-memory-content');
    assert.equal(first!.textContent, `<b>${'x'.repeat(96)}…`, 'cut after 100 characters, and markup stays text');
    const pills = view.byClass('memory-card').map((card) => card.findAll((element) => element.className.split(' ').includes('pill'))
      .map((pill) => `${pill.textContent}:${pill.className.split(' ').at(-1)}`));
    assert.deepEqual(pills, [['permanent:blue', 'agent:blue', 'imp 85:red', 'universe:indigo', 'shareable:green'], ['active:green']]);
    assert.match(view.text(), /seen 3× retrieved 1× 2h ago ○ no embedding/);
    assert.match(view.text(), /active retrieved 1× —/);
    assert.equal(view.byClass('pill').find((pill) => pill.textContent === 'imp 85')!.getAttribute('title'), 'importance 85 · critical (classify)');
  });

  test('says when it loads, when there is none, and when it cannot be read', async () => {
    const slow = await openMemories({}, (view) => view.hold());
    assert.match(slow.text(), /Loading memories\.\.\./);
    const none = await openMemories({ '/dashboard/memories/stats': () => statsOf({}) });
    assert.match(none.text(), /🧠 No memories found/);
    const failed = await openMemories({ '/dashboard/memories/stats': () => null });
    assert.match(failed.text(), /🧠 Couldn't load memory counts\./);
    let fail = true;
    const half = await openMemories({ '/dashboard/memories': (query) => query.category === 'NAMING' && fail ? null : pageOf([memory(1)]) });
    assert.equal(half.byFocus('memory-retry:NAMING')!.textContent, 'Retry NAMING');
    fail = false;
    await half.click('memory-retry:NAMING');
    assert.equal(half.byFocus('memory-retry:NAMING'), undefined);
    assert.equal(ids(half).length, 2);
  });

  for (const [name, leave] of [
    ['another tab is opened', async (view: Awaited<ReturnType<typeof openMemories>>) => view.click('project-tab:sessions')],
    ['the project is left', async (view: Awaited<ReturnType<typeof openMemories>>) => view.click('project-back')],
    ['the page is left', async (view: Awaited<ReturnType<typeof openMemories>>) => { view.view.leave!(); }],
  ] as const) {
    test(`forgets the memory text when ${name}`, async () => {
      const view = await openMemories();
      assert.match(view.root().text, /Fact 2/);
      await leave(view);
      assert.doesNotMatch(view.root().text, /Fact \d/);
      assert.equal(view.view.resources().every((resource) => !JSON.stringify(resource.data ?? null).includes('Fact')), true);
    });
  }
});
