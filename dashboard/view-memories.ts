// The category headers and memory cards of the Memories tab, as in the dashboard's MemoryBrowser.tsx.
// Without its checkboxes and bulk actions, which change memories.
import type { Memories, MemoryRecord } from '../dashboard-records-shared.js';
import type { Locale } from '../command-view.js';
import { age } from './age.js';
import { copy } from './copy.js';
import { append, button, fill, node } from './dom.js';
import type { Paged } from './paged.js';
import { truncate } from './view-sessions.js';

const STATUS_COLORS: Record<string, string> = { active: 'green', permanent: 'blue' };
const SOURCE_COLORS: Record<string, string> = { historian: 'purple', agent: 'blue', dreamer: 'indigo', user: 'green' };

/** The bands of the Memories page. They have no "minimal", which compartments have. */
export const memoryBand = (importance: number) => importance >= 80 ? { key: 'importanceCritical', color: 'red' } as const
  : importance >= 60 ? { key: 'importanceHigh', color: 'amber' } as const
    : importance >= 40 ? { key: 'importanceMedium', color: 'blue' } as const
      : { key: 'importanceLow', color: 'gray' } as const;

const pill = (color: string, text: string, title = ''): HTMLElement => {
  const element = node('span', `pill ${color}`, text);
  if (title) element.setAttribute('title', title);
  return element;
};

const card = (memory: MemoryRecord, locale: Locale, onOpen: (memory: MemoryRecord) => void): HTMLElement => {
  const t = copy[locale];
  const number = (value: number) => new Intl.NumberFormat(locale).format(value);
  const band = memory.importance === null ? null : memoryBand(memory.importance);
  const embedded = memory.hasEmbedding === null ? null
    : node('span', memory.hasEmbedding ? 'mcp-embedded' : 'mcp-not-embedded', memory.hasEmbedding ? t.memoryEmbedded : t.memoryNoEmbedding);
  const title = append(node('div', 'card-title mcp-memory-title'),
    node('span', 'mono mcp-memory-id', `#${memory.id}`),
    node('span', 'mcp-memory-content', truncate(memory.content, 100)));
  const marks = append(node('div', 'card-meta'),
    pill(STATUS_COLORS[memory.status] ?? 'gray', memory.status),
    memory.sourceType ? pill(SOURCE_COLORS[memory.sourceType] ?? 'gray', memory.sourceType) : null,
    band ? pill(band.color, fill(t.memoryImportance, { value: memory.importance! }), fill(t.memoryImportanceTitle, { value: memory.importance!, label: t[band.key] })) : null,
    memory.scope && memory.scope !== 'project' ? pill('indigo', memory.scope, t.memoryScopeTitle) : null,
    memory.shareable ? pill('green', t.memoryShareable, t.memoryShareableTitle) : null,
    memory.seenCount === null ? null : node('span', '', fill(t.memorySeen, { count: number(memory.seenCount) })),
    memory.retrievalCount === null ? null : node('span', '', fill(t.memoryRetrieved, { count: number(memory.retrievalCount) })),
    node('span', '', age(memory.updatedAt, locale)),
    embedded);
  return append(button('card memory-card', '', `memory:${memory.id}`, () => onOpen(memory)), append(node('div', 'memory-card-body'), title, marks));
};

export type CategoryBlock = {
  category: string;
  count: number;
  /** Undefined: nothing was asked for yet. */
  list: Paged<MemoryRecord, Memories> | undefined;
  collapsed: boolean;
  onToggle: () => void;
  onOpen: (memory: MemoryRecord) => void;
};

/** "showing X of Y" and the button for the rest, while there is more of the category. */
const rest = (category: string, count: number, list: Paged<MemoryRecord, Memories>, locale: Locale): HTMLElement | null => {
  const { items, next } = list.data!;
  if (!next || items.length >= count) return null;
  const t = copy[locale];
  const number = new Intl.NumberFormat(locale);
  const more = button('bulk-action-link', list.loading ? t.memoryLoadingMore : t.memoryLoadMore, `memory-more:${category}`, () => void list.more());
  // A disabled button would lose the focus. The list ignores a second request while one runs.
  more.setAttribute('aria-disabled', String(list.loading));
  return append(node('div', 'category-page-status'),
    node('span', 'category-count', fill(t.memoryShowing, { loaded: number.format(items.length), total: number.format(count) })),
    more);
};

export const renderCategory = ({ category, count, list, collapsed, onToggle, onOpen }: CategoryBlock, locale: Locale): HTMLElement[] => {
  const t = copy[locale];
  const head = button('category-header clickable', '', `memory-category:${category}`, onToggle);
  head.setAttribute('aria-expanded', String(!collapsed));
  const chevron = node('span', collapsed ? 'category-chevron collapsed' : 'category-chevron', '▾');
  chevron.setAttribute('aria-hidden', 'true');
  append(head,
    node('span', 'mcp-category-name', category),
    node('span', 'category-count', `(${new Intl.NumberFormat(locale).format(count)})`),
    node('span', 'category-divider'),
    chevron);
  if (collapsed) return [head];
  if (list?.data) {
    const more = rest(category, count, list, locale);
    return [
      head,
      ...list.data.truncated ? [node('p', 'mcp-note', t.truncated)] : [],
      ...list.data.items.map((memory) => card(memory, locale, onOpen)),
      ...more ? [more] : [],
    ];
  }
  if (list?.failure) {
    const retry = button('bulk-action-link', fill(list.loading ? t.memoryCategoryLoading : t.memoryCategoryRetry, { category }), `memory-retry:${category}`, () => void list.reload());
    // A disabled button would lose the focus. The list ignores a second request while one runs.
    retry.setAttribute('aria-disabled', String(list.loading));
    return [head, retry];
  }
  return [head, node('div', 'empty-state', fill(t.memoryCategoryLoading, { category }))];
};
