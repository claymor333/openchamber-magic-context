// The Memories tab: the categories of one project's memories and the memories under each, as in the
// dashboard's MemoryBrowser.tsx. Memory text is read only while the tab is open and is forgotten when
// the user leaves it.
import { memoriesSchema, memoryStatsSchema, type Memories, type MemoryRecord, type MemoryStats } from '../dashboard-records-shared.js';
import { parseDto } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { append, button, keepingScroll, node, replaceKeepingFocus } from './dom.js';
import { createPaged, type Paged } from './paged.js';
import { memoryPanel } from './memory-detail.js';
import { createMemoryEditing } from './memory-editing.js';
import { createMural } from './memory-mural.js';
import type { ProjectTabFactory } from './project-tab.js';
import { createResource, type Resource } from './resource.js';
import { emptyState } from './session-part.js';
import { memoryStyles } from './styles-memories.js';
import { editingStyles } from './styles-editing.js';
import type { Page } from './view.js';
import { renderCategory } from './view-memories.js';

/** "Not archived", which is what the dashboard's list shows first. */
const LIVE = 'live';
const STATUSES = [
  [LIVE, 'memoryStatusLive'], ['any', 'memoryStatusAny'], ['active', 'memoryStatusActive'],
  ['permanent', 'memoryStatusPermanent'], ['archived', 'memoryStatusArchived'],
] as const;
const SEARCH_DELAY_MS = 300;
/** The routes refuse a longer search. */
const SEARCH_MOST = 200;
/** The focus keys of the Retry buttons start with this. */
const RETRY = 'memory-retry:';

/** As in the dashboard, a closed category stays closed in every project, here until the page is left. */
const closed = new WeakMap<Page, Set<string>>();

export const memoriesTab: ProjectTabFactory = (page, project) => {
  const collapsed = closed.get(page) ?? new Set<string>();
  closed.set(page, collapsed);
  const element = node('div', 'mcp-tab mcp-memories');
  let status: string = LIVE;
  /** Empty: every category. */
  let chosen = '';
  let search = '';
  let timer: ReturnType<typeof setTimeout> | undefined;

  // The filter controls stay in place, so they keep the focus and the caret.
  const searchInput = node('input', 'search-input') as HTMLInputElement;
  searchInput.type = 'text';
  searchInput.maxLength = SEARCH_MOST;
  searchInput.setAttribute('data-focus', 'memory-search');
  searchInput.setAttribute('data-live', '');
  const statusSelect = node('select', 'mcp-select') as HTMLSelectElement;
  statusSelect.setAttribute('data-focus', 'memory-status');
  const statusOptions = STATUSES.map(([value]) => {
    const option = node('option') as HTMLOptionElement;
    option.value = value;
    return option;
  });
  statusSelect.append(...statusOptions);
  statusSelect.value = status;
  const categorySelect = node('select', 'mcp-select') as HTMLSelectElement;
  categorySelect.setAttribute('data-focus', 'memory-category');
  /** What the category menu holds. It is filled again only when that changes. */
  let offered = '';
  const filters = node('div', 'filter-bar');
  filters.append(searchInput, statusSelect, categorySelect);
  const results = node('div', 'list-gap');
  /** The bar of the selection, over the list. */
  const actions = node('div', 'mcp-bulk');
  /** Text that was typed for memories whose cards are not there. */
  const drafts = node('div', 'mcp-drafts');
  /** Holds the panel of the opened memory. It is drawn apart from the list, so it keeps its scroll position. */
  const overlay = node('div');
  let opened: MemoryRecord | null = null;
  /** The version of the opened memory that a write replaced. A list may still hold it for a moment. */
  let replaced: string | null = null;
  let drawn = '';
  /** The control of the panel that takes the focus once it is there. */
  let wanted: string | null = null;
  const focused = (): string => (document.activeElement as HTMLElement | null)?.getAttribute?.('data-focus') ?? '';
  const at = (box: HTMLElement, key: string): HTMLElement | null => key ? box.querySelector?.<HTMLElement>(`[data-focus="${CSS.escape(key)}"]`) ?? null : null;
  const mural = createMural(page, project.identity);
  element.append(mural.element, filters, actions, drafts, results, overlay);
  const query = (): Record<string, string> => ({ project: project.identity, status, ...search ? { search } : {} });
  /** One list for each category on screen, each read on its own. */
  const lists = new Map<string, Paged<MemoryRecord, Memories>>();

  const stats = createResource<MemoryStats>(
    () => page.get('/dashboard/memories/stats', query()),
    (body) => parseDto(memoryStatsSchema, body),
    () => {
      ensure();
      page.render();
    },
  );

  /** The categories that have a memory and pass the category menu, by name. */
  const categories = () => (stats.data?.stats?.categories ?? [])
    .filter((entry) => entry.count > 0 && (!chosen || entry.category === chosen))
    .sort((a, b) => a.category.localeCompare(b.category));

  const listOf = (category: string): Paged<MemoryRecord, Memories> => createPaged<MemoryRecord, Memories>({
    request: (offset) => page.get('/dashboard/memories', { category, ...query(), offset: offset ?? '0' }),
    parse: (body) => parseDto(memoriesSchema, body),
    items: (body) => body.memories,
    next: (body, loaded) => body.hasMore ? String(loaded) : null,
    truncated: (body) => body.truncated,
    keepPages: true,
  }, () => page.render());

  /** Reads the open categories that came to the screen and forgets those that left it. */
  const ensure = (): void => {
    const shown = new Set(categories().map((entry) => entry.category));
    for (const [category, list] of lists) {
      if (shown.has(category) || !stats.data) continue;
      list.reset();
      lists.delete(category);
    }
    for (const category of shown) {
      if (lists.has(category) || collapsed.has(category)) continue;
      const list = listOf(category);
      lists.set(category, list);
      void list.reload();
    }
  };

  /**
   * Stands for the lists of the closed categories. A return to the page leaves them, as it leaves any
   * list in pages. Refresh reads none of them and forgets them, so that each is read anew when it opens.
   */
  const closedLists: Resource<{ state: 'ready' }> = {
    data: { state: 'ready' }, readAt: null, failure: null, loading: false, paged: true,
    reload: async () => {
      for (const [category, list] of lists) {
        if (!collapsed.has(category)) continue;
        list.reset();
        lists.delete(category);
      }
    },
    reloadFresh: () => closedLists.reload(),
    reset: () => {},
  };
  const openLists = () => [...lists].filter(([category]) => !collapsed.has(category)).map(([, list]) => list);
  const resources = () => {
    const open = openLists();
    return [stats, mural.resource, ...open, ...open.length < lists.size ? [closedLists] : []];
  };

  const editing = createMemoryEditing(page, {
    project: project.identity,
    focus: (key) => {
      wanted = key;
      page.render();
    },
    reload: () => {
      void closedLists.reload();
      void stats.reloadFresh();
      void mural.resource.reloadFresh();
      openLists().forEach((list) => void list.reloadFresh());
    },
    done: (id, version, changed) => {
      if (opened?.id !== id || opened.version !== version) return;
      if (!changed) return close();
      wanted = changed.content === undefined ? 'memory-pick-category' : 'memory-edit';
      replaced = version;
      // Without a version until a list holds it anew, so nothing is changed against the old one.
      opened = { ...opened, ...changed, version: '' };
      if (changed.category) collapsed.delete(changed.category);
    },
  });

  const forget = (): void => {
    lists.forEach((list) => list.reset());
    lists.clear();
  };
  /** A click on the panel's text leaves the focus on the page, so Escape is heard there too. */
  const escape = (event: Event): void => {
    // The panel's own listener has already closed it when the key came from inside.
    const key = event as KeyboardEvent;
    if (key.key !== 'Escape' || key.isComposing || event.defaultPrevented) return;
    event.preventDefault();
    close();
  };
  /** The memory as its list holds it now. One that no list holds stays as it was. */
  const latest = (memory: MemoryRecord): MemoryRecord => {
    for (const list of lists.values()) {
      const found = list.data?.items.find((item) => item.id === memory.id && (replaced === null || item.version !== replaced));
      if (found) return found;
    }
    return memory;
  };
  /** The part of the panel that scrolls. The backdrop is before it. */
  const sheet = () => overlay.children[0]?.children[1] as HTMLElement | undefined;
  const drawPanel = (): void => {
    if (opened) opened = latest(opened);
    const next = opened ? `${page.locale()} ${JSON.stringify([opened, editing.state()])}` : '';
    if (next === drawn) return;
    drawn = next;
    const scrolled = sheet()?.scrollTop;
    if (opened) document.addEventListener('keydown', escape);
    else document.removeEventListener('keydown', escape);
    const controls = opened ? editing.panel(opened) : undefined;
    // Controls show the reason of a refusal themselves. Without them, such as after editing was
    // turned off, it stands at the end of the panel.
    const textScrolled = keepingScroll(overlay, 'mcp-memory-full');
    replaceKeepingFocus(overlay, ...opened ? [memoryPanel(opened, page.locale(), close, controls, controls ? null : editing.message(opened.id))] : []);
    // A panel that is drawn again, and its text box, stay where the user scrolled them.
    textScrolled();
    const drawnAgain = sheet();
    if (drawnAgain && scrolled) drawnAgain.scrollTop = scrolled;
  };
  /** Draws the panel and keeps the focus on a control of it, not on the page. */
  const renderPanel = (): void => {
    const held = focused();
    const inside = at(overlay, held) !== null;
    drawPanel();
    if (!opened) {
      wanted = null;
      return;
    }
    const rest = () => at(overlay, 'memory-close')?.focus({ preventScroll: true });
    if (wanted) {
      const now = focused();
      // The user went to another control of the panel while the wanted one was not there.
      if (now !== wanted && now !== 'memory-close' && at(overlay, now)) wanted = null;
      else {
        const target = at(overlay, wanted);
        if (target) {
          target.focus({ preventScroll: true });
          wanted = null;
        } else rest();
      }
    } else if (inside && !at(overlay, held)) rest();
  };
  const open = (memory: MemoryRecord): void => {
    editing.opening();
    opened = memory;
    replaced = wanted = null;
    page.render();
    overlay.querySelector?.<HTMLElement>('[data-focus="memory-close"]')?.focus();
  };
  const close = (): void => {
    const id = opened?.id;
    opened = null;
    editing.closed();
    page.render();
    // Without its card, the search box is the place to go on from.
    (at(results, `memory:${id}`) ?? searchInput).focus();
  };
  /** The search or the status changed, so the counts and every list are read again. */
  const filter = (): void => {
    opened = null;
    editing.filtered();
    stats.reset();
    forget();
    void stats.reload();
  };
  searchInput.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      // Half of a two-unit character at the cut is not sent.
      const typed = searchInput.value.trim().slice(0, SEARCH_MOST).replace(/[\uD800-\uDBFF]$/, '');
      if (search === typed) return;
      search = typed;
      filter();
    }, SEARCH_DELAY_MS);
  });
  statusSelect.addEventListener('change', () => {
    status = statusSelect.value;
    filter();
  });
  categorySelect.addEventListener('change', () => {
    chosen = categorySelect.value;
    opened = null;
    editing.filtered();
    forget();
    ensure();
    page.render();
  });

  const renderFilters = (): void => {
    const t = copy[page.locale()];
    searchInput.placeholder = t.memorySearch;
    searchInput.setAttribute('aria-label', t.memorySearch);
    statusSelect.setAttribute('aria-label', t.memoryStatus);
    statusOptions.forEach((option, index) => { option.textContent = t[STATUSES[index]![1]]; });
    categorySelect.setAttribute('aria-label', t.memoryCategory);
    // While the counts are read, the menu keeps what it offered.
    const known = stats.data?.stats?.categories;
    const values: Array<[string, string]> = known ? known.map((entry) => [entry.category, `${entry.category} (${entry.count})`]) : [];
    if (chosen && !values.some(([value]) => value === chosen)) values.push([chosen, `${chosen} (0)`]);
    const options: Array<[string, string]> = [['', t.memoryCategoryAll], ...values];
    const next = JSON.stringify(options);
    if (next === offered || (!known && offered)) return;
    offered = next;
    categorySelect.replaceChildren(...options.map(([value, label]) => {
      const option = node('option', '', label) as HTMLOptionElement;
      option.value = value;
      return option;
    }));
    categorySelect.value = chosen;
  };

  /** Opens or closes categories, and reads those that have no list yet. */
  const set = (change: () => void): void => {
    change();
    ensure();
    page.render();
  };

  const content = (): HTMLElement[] => {
    const locale = page.locale();
    const t = copy[locale];
    if (stats.data?.stats) {
      const shown = categories();
      if (!shown.length) return [emptyState('🧠', t.memoriesNone)];
      const controls = append(node('div', 'memory-controls'),
        button('bulk-action-link', t.memoryExpandAll, 'memory-expand-all', () => set(() => collapsed.clear())),
        node('span', 'mcp-dot', '·'),
        button('bulk-action-link', t.memoryCollapseAll, 'memory-collapse-all', () => set(() => shown.forEach(({ category }) => collapsed.add(category)))));
      return [controls, ...shown.flatMap(({ category, count }) => renderCategory({
        category, count, list: lists.get(category), collapsed: collapsed.has(category),
        onToggle: () => set(() => { if (!collapsed.delete(category)) collapsed.add(category); }),
        onOpen: open,
        selecting: editing.selecting(),
      }, locale))];
    }
    if (stats.data || stats.failure) return [emptyState('🧠', t.memoryCountsFailed)];
    return [node('div', 'empty-state', t.memoriesLoading)];
  };

  return {
    id: 'memories',
    label: () => copy[page.locale()].tabMemories,
    element,
    styles: memoryStyles + editingStyles,
    // The read time line takes the first one, so the one that was read longest ago goes first.
    // The setting comes last, after what the view shows.
    resources: () => [...resources().sort((a, b) => (a.readAt?.getTime() ?? Number.MAX_VALUE) - (b.readAt?.getTime() ?? Number.MAX_VALUE)), page.editing.state],
    render: () => {
      mural.render();
      renderFilters();
      const held = focused();
      const listed = () => [actions, drafts, results].some((box) => at(box, held) !== null);
      const wasListed = listed();
      replaceKeepingFocus(results, ...content());
      const visible = openLists().flatMap((list) => list.data?.items ?? []);
      const settled = !stats.loading && [...lists.values()].every((list) => !list.loading);
      const bar = editing.bar(visible, settled);
      // The panel says why its own write was not made.
      const message = opened ? null : editing.message(null);
      replaceKeepingFocus(actions, ...bar ? [bar] : [], ...message ? [message] : []);
      replaceKeepingFocus(drafts, ...editing.unsaved(new Set(visible.map((memory) => memory.id)), opened?.id ?? null,
        settled && (stats.data !== null || stats.failure !== null)));
      // A Retry that worked is gone, so the heading of its category takes the focus.
      if (held.startsWith(RETRY)) {
        if (!at(results, held)) at(results, `memory-category:${held.slice(RETRY.length)}`)?.focus({ preventScroll: true });
      } else if (wasListed && !listed()) {
        // What had the focus is gone.
        (at(actions, 'memory-select-all') ?? searchInput).focus({ preventScroll: true });
      }
      renderPanel();
    },
    leave: () => {
      clearTimeout(timer);
      editing.leave();
      mural.leave();
      stats.reset();
      forget();
      // As in the dashboard, the next visit starts without filters.
      status = LIVE;
      chosen = search = offered = '';
      searchInput.value = '';
      statusSelect.value = status;
      categorySelect.value = '';
      results.replaceChildren();
      actions.replaceChildren();
      drafts.replaceChildren();
      editing.reset();
      opened = wanted = null;
      drawn = '';
      document.removeEventListener('keydown', escape);
      overlay.replaceChildren();
    },
  };
};
