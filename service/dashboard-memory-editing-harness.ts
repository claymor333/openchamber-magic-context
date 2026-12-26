// The Memories tab on the fake DOM with editing, for the tests of its writes.
import { projectsView } from '../dashboard/controller-projects.js';
import { card as project, sessions } from './dashboard-session-harness.js';
import { envelope, openView, settle, type Ask } from './dashboard-view-harness.js';
import type { Page } from '../dashboard/view.js';
import type { FakeElement } from './fake-dom.js';

export { envelope, settle };

export const memory = (id: number, over: object = {}) => ({
  id, project: 'git:abc1234', category: 'CONSTRAINTS', content: `Fact ${id}`, status: 'active', sourceType: 'historian',
  seenCount: 3, retrievalCount: 1, firstSeenAt: null, createdAt: null, updatedAt: null, lastSeenAt: null,
  mergedFrom: [], importance: 85, scope: 'project', shareable: false, hasEmbedding: true, sourceName: null,
  version: `v${id}`, textVersion: `t${id}`, textHidden: false, supersededBy: null, ...over,
});
export type FakeMemory = ReturnType<typeof memory>;

/** What the service holds. A test changes it to say what a write did. */
export const openEditing = async ({ editing = true, size = Infinity, memories = [memory(3, { category: 'NAMING' }), memory(2), memory(1, { status: 'permanent' })] } = {}) => {
  const stored = { editing, memories: memories as FakeMemory[] };
  const listed = (query: Record<string, string>) => stored.memories.filter((found) => (!query.category || found.category === query.category)
    && (query.status !== 'live' || found.status !== 'archived'));
  let page: Page;
  const view = await openView((made) => { page = made; return projectsView(made); }, ({ path, query }: Ask) => {
    if (path === '/dashboard/projects') return { ...envelope, cards: [project], truncated: false };
    if (path === '/dashboard/sessions') return sessions;
    if (path === '/dashboard/editing') return { ...envelope, editing: stored.editing, copies: 0 };
    if (path === '/dashboard/memories/mural') return { ...envelope, mural: null };
    if (path === '/dashboard/memories/stats') {
      const categories = [...new Set(listed({ ...query, category: '' }).map((found) => found.category))]
        .map((category) => ({ category, count: listed({ ...query, category }).length }));
      return { ...envelope, stats: { total: 0, active: 0, permanent: 0, archived: 0, withEmbeddings: 0, categories } };
    }
    if (path === '/dashboard/memories') {
      const offset = Number(query.offset);
      const found = listed(query);
      return { ...envelope, memories: found.slice(offset, offset + size), offset, hasMore: offset + size < found.length, truncated: false };
    }
    return null;
  });
  // The page asks OpenChamber to warn before it closes while a text is not saved.
  let dirty = false;
  const { set, clear } = page!.drafts;
  const texts = new Set<string>();
  page!.drafts.set = (key, text) => { texts.add(key); dirty = true; set(key, text); };
  page!.drafts.clear = (key) => { texts.delete(key); dirty = texts.size > 0; clear(key); };
  await view.click('project:git:abc1234');
  await view.click('project-tab:memories');
  view.asked();

  const body = () => (globalThis.document as unknown as { body: FakeElement }).body;
  const dialog = () => body().find((element) => element.className === 'mc-dialog');
  /** The writes sent since the last call, as name and body. */
  const sent = () => view.posted.splice(0).map(({ path, body: text }) => [path.replace('/dashboard/write/', ''), JSON.parse(text)]);
  const press = async (key: string) => {
    const element = dialog()?.find((found) => found.getAttribute('data-focus') === key);
    if (!element) throw new Error(`No control ${key} in a dialog`);
    element.emit('click');
    await settle();
  };
  const focusedElement = () => (globalThis.document as unknown as { activeElement: FakeElement | null }).activeElement;
  return {
    ...view,
    /** As a user presses it: it takes the focus, then hears the click. */
    press: async (key: string) => {
      view.byFocus(key)?.focus();
      await view.click(key);
    },
    /** The focused control, or null when the focus is on none that the page shows. */
    focused: () => {
      const key = focusedElement()?.getAttribute('data-focus');
      return key && view.byFocus(key) === focusedElement() ? key : null;
    },
    /** Whether any element, shown or not, holds this text. */
    holds: (text: string) => view.root().findAll((element) => element.textContent.includes(text) || element.value.includes(text)).length > 0,
    stored,
    sent,
    dirty: () => dirty,
    dialog,
    /** The title and lines of the open dialog. */
    asks: () => dialog()?.findAll((element) => element.tagName === 'h2' || element.tagName === 'p').map((element) => element.textContent),
    confirm: () => press('confirm-yes'),
    cancel: () => press('confirm-no'),
    pick: async (key: string, value: string) => {
      const element = view.byFocus(key);
      if (!element) throw new Error(`No control ${key} on screen`);
      element.value = value;
      element.emit('change');
      await settle();
    },
    check: async (key: string, checked = true) => {
      const element = view.byFocus(key);
      if (!element) throw new Error(`No control ${key} on screen`);
      (element as unknown as { checked: boolean }).checked = checked;
      element.emit('change');
      await settle();
    },
    type: async (key: string, value: string) => {
      const element = view.byFocus(key);
      if (!element) throw new Error(`No control ${key} on screen`);
      element.value = value;
      element.emit('input');
      await settle();
    },
    /** The texts of the messages about writes. */
    messages: () => view.byClass('mcp-write-message').map((element) => element.textContent),
    /** The paths read since the last call. */
    reread: () => [...new Set(view.asked().map((ask) => ask.path))].filter((path) => path.startsWith('/dashboard/memories')).sort(),
  };
};
export type Opened = Awaited<ReturnType<typeof openEditing>>;
