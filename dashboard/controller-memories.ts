// The Memories tab: the categories of one project's memories and the memories under each, as in the
// dashboard's MemoryBrowser.tsx. Memory text is read only while the tab is open and is forgotten when
// the user leaves it.
import { memoriesSchema, memoryStatsSchema, type Memories, type MemoryRecord, type MemoryStats } from '../dashboard-records-shared.js';
import { parseDto } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { node, replaceKeepingFocus } from './dom.js';
import { createPaged, type Paged } from './paged.js';
import type { ProjectTabFactory } from './project-tab.js';
import { createResource } from './resource.js';
import { emptyState } from './session-part.js';
import { memoryStyles } from './styles-memories.js';
import { renderCategory } from './view-memories.js';

/** "Not archived", which is what the dashboard's list shows first. */
const LIVE = 'live';

export const memoriesTab: ProjectTabFactory = (page, project) => {
  const element = node('div', 'mcp-tab');
  const results = node('div', 'list-gap');
  element.append(results);
  /** One list for each category on screen, each read on its own. */
  const lists = new Map<string, Paged<MemoryRecord, Memories>>();

  const stats = createResource<MemoryStats>(
    () => page.get('/dashboard/memories/stats', { project: project.identity, status: LIVE }),
    (body) => parseDto(memoryStatsSchema, body),
    () => {
      ensure();
      page.render();
    },
  );

  /** The categories that have a memory, by name. */
  const categories = () => (stats.data?.stats?.categories ?? [])
    .filter((entry) => entry.count > 0)
    .sort((a, b) => a.category.localeCompare(b.category));

  const listOf = (category: string): Paged<MemoryRecord, Memories> => createPaged<MemoryRecord, Memories>({
    request: (offset) => page.get('/dashboard/memories', { project: project.identity, category, status: LIVE, offset: offset ?? '0' }),
    parse: (body) => parseDto(memoriesSchema, body),
    items: (body) => body.memories,
    next: (body, loaded) => body.hasMore ? String(loaded) : null,
    truncated: (body) => body.truncated,
  }, () => page.render());

  /** Reads the categories that came to the screen and forgets those that left it. */
  const ensure = (): void => {
    const shown = new Set(categories().map((entry) => entry.category));
    for (const [category, list] of lists) {
      if (shown.has(category) || !stats.data) continue;
      list.reset();
      lists.delete(category);
    }
    for (const category of shown) {
      if (lists.has(category)) continue;
      const list = listOf(category);
      lists.set(category, list);
      void list.reload();
    }
  };

  const content = (): HTMLElement[] => {
    const locale = page.locale();
    const t = copy[locale];
    if (stats.data?.stats) {
      const shown = categories();
      if (!shown.length) return [emptyState('🧠', t.memoriesNone)];
      return shown.flatMap(({ category, count }) => renderCategory({ category, count, list: lists.get(category) }, locale));
    }
    if (stats.data || stats.failure) return [emptyState('🧠', t.memoryCountsFailed)];
    return [node('div', 'empty-state', t.memoriesLoading)];
  };

  return {
    id: 'memories',
    label: () => copy[page.locale()].tabMemories,
    element,
    styles: memoryStyles,
    // The read time line takes the first one, so the one that was read longest ago goes first.
    resources: () => [stats, ...lists.values()].sort((a, b) => (a.readAt?.getTime() ?? Number.MAX_VALUE) - (b.readAt?.getTime() ?? Number.MAX_VALUE)),
    render: () => replaceKeepingFocus(results, ...content()),
    leave: () => {
      stats.reset();
      lists.forEach((list) => list.reset());
      lists.clear();
      results.replaceChildren();
    },
  };
};
