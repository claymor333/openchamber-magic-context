import assert from 'node:assert/strict';
import { afterEach, describe, mock, test } from 'node:test';
import { projectsView } from '../dashboard/controller-projects.js';
import { memoryStyles } from '../dashboard/styles-memories.js';
import { sessionStyles } from '../dashboard/styles-sessions.js';
import { card as project, sessions } from './dashboard-session-harness.js';
import { envelope, openView, settle, type Ask } from './dashboard-view-harness.js';

afterEach(() => mock.timers.reset());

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
    if (path === '/dashboard/memories/mural') return { ...envelope, mural: null };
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
    assert.deepEqual(view.byClass('project-tab').map((tab) => tab.textContent), ['Sessions', 'Memories', 'Dreamer', 'Primers']);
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

  test('shows that Retry is reading, keeps the focus on it, and then moves it to the category', async () => {
    let fail = true;
    const view = await openMemories({ '/dashboard/memories': (query) => query.category === 'NAMING' && fail ? null : pageOf([memory(1)]) });
    const retry = () => view.byFocus('memory-retry:NAMING')!;
    const press = async () => {
      retry().focus();
      view.hold();
      await view.click('memory-retry:NAMING');
      assert.equal(retry().textContent, 'Loading NAMING...');
      assert.equal(retry().getAttribute('aria-disabled'), 'true');
      assert.equal(document.activeElement, retry() as unknown);
      await view.release();
    };
    await press();
    assert.equal(retry().textContent, 'Retry NAMING', 'it failed again');
    assert.equal(retry().getAttribute('aria-disabled'), 'false');
    assert.equal(document.activeElement, retry() as unknown);
    fail = false;
    await press();
    assert.equal(view.byFocus('memory-retry:NAMING'), undefined);
    assert.equal(document.activeElement, view.byFocus('memory-category:NAMING') as unknown);
  });

  test('leaves the focus where the user put it while Retry was reading', async () => {
    let fail = true;
    const view = await openMemories({ '/dashboard/memories': (query) => query.category === 'NAMING' && fail ? null : pageOf([memory(1)]) });
    view.byFocus('memory-retry:NAMING')!.focus();
    fail = false;
    view.hold();
    await view.click('memory-retry:NAMING');
    view.byFocus('memory-search')!.focus();
    await view.release();
    assert.equal(document.activeElement, view.byFocus('memory-search') as unknown);
  });

  const reads = (view: Awaited<ReturnType<typeof openMemories>>) => view.asked().filter((ask) => !ask.path.endsWith('/mural'))
    .map((ask) => `${ask.path.replace('/dashboard/memories', '')} ${Object.entries(ask.query).filter(([key]) => key !== 'project').map(([key, value]) => `${key}=${value}`).join(' ')}`);
  const options = (view: Awaited<ReturnType<typeof openMemories>>, key: string) => view.byFocus(key)!.children.map((option) => option.textContent);
  const choose = async (view: Awaited<ReturnType<typeof openMemories>>, key: string, value: string) => {
    const select = view.byFocus(key)!;
    select.value = value;
    select.emit('change');
    await settle();
  };
  const type = async (view: Awaited<ReturnType<typeof openMemories>>, value: string) => {
    const search = view.byFocus('memory-search')!;
    search.value = value;
    search.emit('input');
    mock.timers.tick(300);
    await settle();
  };

  test('has the dashboard\'s search box and menus', async () => {
    const view = await openMemories();
    assert.equal((view.byFocus('memory-search') as unknown as { placeholder: string }).placeholder, 'Search memories...');
    assert.equal((view.byFocus('memory-search') as unknown as { maxLength: number }).maxLength, 200);
    assert.deepEqual(options(view, 'memory-status'), ['Not archived', 'All status', 'Active', 'Permanent', 'Archived']);
    assert.deepEqual(options(view, 'memory-category'), ['All categories', 'NAMING (1)', 'CONSTRAINTS (2)', 'ARCHITECTURE (0)']);
  });

  test('searches after the user stops typing, by text or by ID, and filters by status', async () => {
    const view = await openMemories({
      '/dashboard/memories/stats': (query) => statsOf(query.search === 'nothing' ? {} : { CONSTRAINTS: 1 }),
      '/dashboard/memories': (query) => pageOf([memory(query.search ? 42 : 1)]),
    });
    view.asked();
    mock.timers.enable({ apis: ['setTimeout'] });
    await type(view, ' #42 ');
    assert.deepEqual(reads(view), ['/stats status=live search=#42', ' category=CONSTRAINTS status=live search=#42 offset=0']);
    assert.deepEqual(ids(view), ['#42']);
    await choose(view, 'memory-status', 'archived');
    assert.deepEqual(reads(view), ['/stats status=archived search=#42', ' category=CONSTRAINTS status=archived search=#42 offset=0']);
    await type(view, 'nothing');
    assert.match(view.text(), /No memories found/);
    view.asked();
    await type(view, 'y'.repeat(250));
    assert.equal(view.asked()[0]!.query.search, 'y'.repeat(200));
  });

  test('shows one category when it is chosen, and reads only that one', async () => {
    const view = await openMemories();
    view.asked();
    await choose(view, 'memory-category', 'NAMING');
    assert.deepEqual(reads(view), [' category=NAMING status=live offset=0']);
    assert.deepEqual(named(view), ['NAMING']);
    assert.deepEqual(ids(view), ['#3']);
    await choose(view, 'memory-category', '');
    assert.deepEqual(named(view), ['CONSTRAINTS', 'NAMING']);
  });

  test('keeps the filters for Refresh, and starts without them on the next visit', async () => {
    const view = await openMemories();
    await choose(view, 'memory-status', 'any');
    await choose(view, 'memory-category', 'NAMING');
    view.asked();
    await Promise.all(view.view.resources().map((resource) => resource.reload()));
    await settle();
    assert.deepEqual(reads(view).sort(), [' category=NAMING status=any offset=0', '/dashboard/editing ', '/stats status=any']);
    await view.click('project-tab:sessions');
    view.asked();
    await view.click('project-tab:memories');
    assert.equal(reads(view)[0], '/stats status=live');
    assert.equal(view.byFocus('memory-category')!.value, '');
  });

  test('collapses one category or all of them, and reads a closed one only when it opens', async () => {
    const view = await openMemories();
    const head = () => view.byFocus('memory-category:CONSTRAINTS')!;
    assert.equal(head().tagName, 'button');
    assert.equal(head().getAttribute('aria-expanded'), 'true');
    view.asked();
    await view.click('memory-category:CONSTRAINTS');
    assert.equal(head().getAttribute('aria-expanded'), 'false');
    assert.deepEqual(ids(view), ['#3']);
    await view.click('memory-collapse-all');
    assert.deepEqual(ids(view), []);
    assert.deepEqual(named(view), ['CONSTRAINTS', 'NAMING']);
    await view.click('memory-expand-all');
    assert.deepEqual(ids(view), ['#2', '#1', '#3']);
    assert.deepEqual(reads(view), [], 'what was read stays while the tab is open');
    await view.click('memory-collapse-all');
    await view.click('project-tab:sessions');
    view.asked();
    await view.click('project-tab:memories');
    assert.deepEqual(reads(view), ['/stats status=live', '/dashboard/editing '], 'closed categories stay closed, and are not read');
    await view.click('memory-category:NAMING');
    assert.deepEqual(reads(view), [' category=NAMING status=live offset=0']);
    assert.deepEqual(ids(view), ['#3']);
  });

  test('says how many of a category it shows, and loads more on request', async () => {
    const view = await openMemories({
      '/dashboard/memories/stats': () => statsOf({ CONSTRAINTS: 1_203 }),
      '/dashboard/memories': (query) => pageOf(query.offset === '0' ? [memory(9), memory(8)] : [memory(7)], { hasMore: query.offset === '0' }),
    });
    assert.match(view.text(), /showing 2 of 1,203 Load more/);
    view.asked();
    view.hold();
    await view.click('memory-more:CONSTRAINTS');
    assert.equal(view.byFocus('memory-more:CONSTRAINTS')!.textContent, 'Loading…');
    assert.equal(view.byFocus('memory-more:CONSTRAINTS')!.getAttribute('aria-disabled'), 'true');
    await view.release();
    assert.deepEqual(reads(view), [' category=CONSTRAINTS status=live offset=2']);
    assert.deepEqual(ids(view), ['#9', '#8', '#7']);
    assert.equal(view.byFocus('memory-more:CONSTRAINTS'), undefined);
    assert.doesNotMatch(view.text(), /showing/);
  });

  const long = `First line\n<i>${'z'.repeat(200)}</i>`;
  const withOne = (over: object = {}) => ({
    '/dashboard/memories/stats': () => statsOf({ CONSTRAINTS: 1 }),
    '/dashboard/memories': () => pageOf([memory(2, { content: long, ...over })]),
  });
  const rows = (view: Awaited<ReturnType<typeof openMemories>>) => view.byTag('tr').map((row) => row.children.map((cell) => cell.textContent).join(': '));

  test('opens a memory with all of its text and fields, and reads nothing for it', async () => {
    const view = await openMemories(withOne({ mergedFrom: [4, 5], shareable: true, scope: 'universe' }));
    view.asked();
    await view.click('memory:2');
    assert.deepEqual(view.asked(), []);
    assert.equal(view.byClass('mcp-panel-title')[0]!.textContent, 'Memory #2');
    assert.equal(view.byClass('mcp-memory-full')[0]!.textContent, long, 'the whole text, as text');
    assert.deepEqual(rows(view).slice(0, 6), [
      'Category: Constraints', 'Status: active', 'Source: historian', 'Importance: 85 / 100 · scored by classify',
      'Scope: universe · shareable with teammates', 'Project: git:abc1234',
    ]);
    assert.deepEqual(rows(view).slice(6, 8), ['Seen: 3 times', 'Retrieved: 1 times']);
    assert.deepEqual(rows(view).slice(8).map((row) => row.split(': ')[0]), ['First seen', 'Last seen', 'Created', 'Updated']);
    assert.match(view.text(), /Stats .*Embedding ● Embedded Merge History Merged from: #4, #5/);
    // Nothing on the panel changes the memory.
    assert.deepEqual(view.byClass('slide-panel')[0]!.findAll((element) => element.tagName === 'button').map((item) => item.textContent), ['✕ Close']);
  });

  test('leaves out what is not known', async () => {
    const view = await openMemories(withOne({ sourceType: null, importance: null, scope: null, shareable: null, seenCount: null, firstSeenAt: null, hasEmbedding: null }));
    await view.click('memory:2');
    assert.deepEqual(rows(view).slice(0, 5), ['Category: Constraints', 'Status: active', 'Source: —', 'Importance: —', 'Scope: —']);
    assert.ok(rows(view).includes('Seen: —'));
    assert.ok(rows(view).includes('First seen: —'));
    assert.doesNotMatch(view.text(), /Embedding|Merge History/);
  });

  test('names a category in the panel as the dashboard does, and writes an unknown one as it is stored', async () => {
    for (const [stored, shown] of [['PROJECT_RULES', 'Project rules'], ['ARCHITECTURE', 'Architecture'], ['CONFIG_VALUES', 'Config values'], ['NAMING', 'Naming'], ['USER_PREFERENCES', 'USER_PREFERENCES']]) {
      const view = await openMemories(withOne({ category: stored }));
      await view.click('memory:2');
      assert.equal(rows(view)[0], `Category: ${shown}`);
    }
  });

  for (const [name, close] of [
    ['the close button', async (view: Awaited<ReturnType<typeof openMemories>>) => view.click('memory-close')],
    ['a click outside it', async (view: Awaited<ReturnType<typeof openMemories>>) => view.click('memory-backdrop')],
    ['the Escape key', async (view: Awaited<ReturnType<typeof openMemories>>) => { view.byClass('slide-panel-overlay')[0]!.emit('keydown', { key: 'Escape', preventDefault: () => undefined }); }],
  ] as const) {
    test(`closes the panel with ${name} and puts the focus back on the memory`, async () => {
      const view = await openMemories(withOne());
      await view.click('memory:2');
      assert.equal(document.activeElement, view.byFocus('memory-close') as unknown);
      await close(view);
      assert.equal(view.byClass('slide-panel').length, 0);
      assert.doesNotMatch(view.root().text, /Memory #2/);
      assert.equal(document.activeElement, view.byFocus('memory:2') as unknown);
    });
  }

  /** The page's document, to which a key goes when nothing has the focus. */
  const page = () => document as unknown as { activeElement: unknown; body: unknown; emit: (type: string, event: object) => void; listening: (type: string) => number };

  test('closes the panel with Escape after a click on its text left the focus on the page', async () => {
    const view = await openMemories(withOne());
    await view.click('memory:2');
    view.byClass('mcp-memory-full')[0]!.emit('click');
    page().activeElement = page().body;
    page().emit('keydown', { key: 'a', preventDefault: () => undefined });
    assert.equal(view.byClass('slide-panel').length, 1, 'no other key closes it');
    page().emit('keydown', { key: 'Escape', preventDefault: () => undefined });
    assert.equal(view.byClass('slide-panel').length, 0);
    assert.equal(document.activeElement, view.byFocus('memory:2') as unknown);
  });

  test('leaves the panel open for the Escape of an input method, in the panel and on the page', async () => {
    const view = await openMemories(withOne());
    await view.click('memory:2');
    // While a word is composed, Escape gives up the word. It is not for the page.
    const composing = { key: 'Escape', isComposing: true, preventDefault: () => undefined };
    view.byClass('slide-panel-overlay')[0]!.emit('keydown', composing);
    page().emit('keydown', composing);
    assert.equal(view.byClass('slide-panel').length, 1);
  });

  test('listens for Escape only while the panel is open', async () => {
    const view = await openMemories(withOne());
    assert.equal(page().listening('keydown'), 0);
    await view.click('memory:2');
    assert.equal(page().listening('keydown'), 1);
    await view.click('memory-close');
    assert.equal(page().listening('keydown'), 0);
    for (const leave of [async () => choose(view, 'memory-status', 'any'), async () => view.click('project-tab:sessions')]) {
      await view.click('memory:2');
      await leave();
      assert.equal(page().listening('keydown'), 0);
    }
  });

  const again = async (view: Awaited<ReturnType<typeof openMemories>>) => {
    await Promise.all(view.view.resources().map((resource) => resource.reload()));
    await settle();
  };

  test('shows the new text in the open panel when its list is read again', async () => {
    let content = 'The first text';
    let category = 'CONSTRAINTS';
    const view = await openMemories({
      '/dashboard/memories/stats': () => statsOf({ [category]: 1 }),
      '/dashboard/memories': () => pageOf([memory(2, { content, category })]),
    });
    await view.click('memory:2');
    const full = () => view.byClass('mcp-memory-full').map((element) => element.textContent);
    content = 'The second text';
    await again(view);
    assert.deepEqual(full(), ['The second text']);
    assert.equal(document.activeElement, view.byFocus('memory-close') as unknown, 'the focus stays in the panel');
    content = 'The third text';
    category = 'NAMING';
    await again(view);
    assert.deepEqual(full(), ['The third text'], 'also when it moved to another category');
    assert.equal(rows(view)[0], 'Category: Naming');
  });

  test('says when the size limit cut the list of a category', async () => {
    const cut = 'Only the newest entries are shown.';
    const view = await openMemories({ '/dashboard/memories': (query) => pageOf([memory(1)], { truncated: query.category === 'NAMING' }) });
    assert.equal(view.byClass('mcp-note').length, 1);
    assert.match(view.text(), new RegExp(`NAMING .*${cut}`));
    assert.doesNotMatch(view.text(), new RegExp(`${cut}.*NAMING`));
    await view.click('memory-category:NAMING');
    assert.doesNotMatch(view.text(), new RegExp(cut), 'a closed category says nothing');
  });

  test('closes the panel when the filters or the tab change', async () => {
    const view = await openMemories();
    await view.click('memory:2');
    await choose(view, 'memory-status', 'any');
    assert.equal(view.byClass('slide-panel').length, 0);
    await view.click('memory:2');
    await view.click('project-tab:sessions');
    await view.click('project-tab:memories');
    assert.equal(view.byClass('slide-panel').length, 0);
  });

  const muralOf = (over: object | null = {}) => ({
    ...envelope,
    mural: over && { renderedAt: hoursAgo(5), tokenEstimate: 1521, width: 1024, height: 768, byteLength: 8, png: 'iVBORw0KGgo=', withheld: null, ...over },
  });
  const images = (view: Awaited<ReturnType<typeof openMemories>>) => view.byTag('img');

  test('shows the project\'s mural above the list, with when it was made and its size in tokens', async () => {
    const view = await openMemories({ '/dashboard/memories/mural': (query) => (assert.equal(query.project, 'git:abc1234'), muralOf()) });
    const [image] = images(view);
    assert.equal((image as unknown as { src: string }).src, 'data:image/png;base64,iVBORw0KGgo=');
    assert.equal((image as unknown as { alt: string }).alt, 'Memory mural');
    assert.match(view.text(), /^.*Memory mural ▾ Rendered [A-Z][a-z]{2} \d{1,2} \d{2}:\d{2} · 1,521 token estimate/);
    assert.equal(view.byFocus('memory-mural')!.getAttribute('aria-expanded'), 'true');
    await view.click('memory-mural');
    assert.equal(images(view).length, 0);
    assert.equal(view.byFocus('memory-mural')!.getAttribute('aria-expanded'), 'false');
    await view.click('memory-mural');
    assert.equal(images(view).length, 1);
    await view.click('project-tab:sessions');
    assert.equal(images(view).length, 0);
    assert.equal(view.view.resources().every((resource) => !JSON.stringify(resource.data ?? null).includes('iVBOR')), true);
  });

  for (const [withheld, reason] of [
    ['hidden_secret', 'It is held back because a memory on it has a hidden credential.'],
    ['unchecked', 'It is held back because it cannot be checked against the current memories.'],
    ['too_large', 'It is too large to show.'],
    ['not_png', ''],
  ]) {
    test(`shows no picture when the reader withholds it as ${withheld}`, async () => {
      const view = await openMemories({ '/dashboard/memories/mural': () => muralOf({ png: null, withheld }) });
      assert.equal(images(view).length, 0);
      assert.ok(view.text().includes(`Mural image is unavailable.${reason ? ` ${reason}` : ''} Rendered`), view.text());
    });
  }

  test('shows no mural section for a project without one, and says so when it cannot be read', async () => {
    const none = await openMemories({ '/dashboard/memories/mural': () => muralOf(null) });
    assert.doesNotMatch(none.text(), /Memory mural/);
    const failed = await openMemories({ '/dashboard/memories/mural': () => null });
    assert.match(failed.text(), /Memory mural ▾ Mural image is unavailable\./);
  });

  // The styles of all tabs are active together, so a rule of this tab must not reach the Sessions tab.
  test('changes nothing that the Sessions tab styles', () => {
    const selectors = (css: string) => [...css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]+\{/g, '').matchAll(/([^{}]+)\{/g)]
      .flatMap((rule) => rule[1]!.split(',').map((selector) => selector.trim()));
    const classes = (selector: string) => selector.match(/\.[a-z][\w-]*/g) ?? [];
    const shared = new Set(selectors(sessionStyles).flatMap(classes));
    shared.delete('.mcp');
    // Inside the tab's own box or the panel, or on a heading that is a button: none is in the Sessions tab.
    const own = /^\.mcp (\.mcp-memories |\.slide-panel |button\.category-header\.clickable|\.category-header\.clickable)/;
    assert.deepEqual(selectors(memoryStyles).filter((selector) => !own.test(selector) && classes(selector).some((name) => shared.has(name))), []);
  });

  // The reader answers "unsupported" for a database without the mural table.
  test('shows no mural and no notice for a database that cannot hold one', async () => {
    const view = await openMemories({ '/dashboard/memories/mural': () => ({ ...envelope, state: 'unsupported', mural: null }) });
    assert.doesNotMatch(view.text(), /Memory mural/);
    assert.deepEqual(ids(view), ['#2', '#1', '#3']);
    // The page writes its notice from the failures of these.
    assert.deepEqual(view.view.resources().map((resource) => resource.failure).filter(Boolean), []);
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
