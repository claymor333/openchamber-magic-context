// The category headers and memory cards of the Memories tab, as in the dashboard's MemoryBrowser.tsx.
// The checkboxes are there only while editing is allowed.
import type { Memories, MemoryRecord } from '../dashboard-records-shared.js';
import type { Locale } from '../command-view.js';
import { age } from './age.js';
import { copy } from './copy.js';
import { append, button, fill, node } from './dom.js';
import { checkbox, type Selecting } from './memory-editing.js';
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

const card = (memory: MemoryRecord, locale: Locale, onOpen: (memory: MemoryRecord) => void, selecting: Selecting | null): HTMLElement => {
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
  const body = append(node('div', 'memory-card-body'), title, marks);
  const open = () => onOpen(memory);
  if (!selecting) return append(button('card memory-card', '', `memory:${memory.id}`, open), body);
  // A button cannot hold a checkbox, so here the card holds both.
  return append(node('div', selecting.has(memory.id) ? 'card memory-card selected' : 'card memory-card'),
    append(node('label', 'memory-card-checkbox'), checkbox([memory.id], selecting, fill(t.memorySelectOne, { id: memory.id }), `memory-select:${memory.id}`)),
    append(button('mcp-memory-open', '', `memory:${memory.id}`, open), body));
};

export type CategoryBlock = {
  category: string;
  count: number;
  /** Undefined: nothing was asked for yet. */
  list: Paged<MemoryRecord, Memories> | undefined;
  collapsed: boolean;
  onToggle: () => void;
  onOpen: (memory: MemoryRecord) => void;
  selecting: Selecting | null;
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

export const renderCategory = ({ category, count, list, collapsed, onToggle, onOpen, selecting }: CategoryBlock, locale: Locale): HTMLElement[] => {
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
  // It stands for the loaded memories only. A closed category has none on screen.
  const row = selecting && !collapsed ? append(node('div', 'mcp-category-row'),
    checkbox(list?.data?.items.map((memory) => memory.id) ?? [], selecting, fill(t.memorySelectCategory, { category }), `memory-select-category:${category}`),
    head) : head;
  if (collapsed) return [row];
  if (list?.data) {
    const more = rest(category, count, list, locale);
    return [
      row,
      ...list.data.truncated ? [node('p', 'mcp-note', t.truncated)] : [],
      ...list.data.items.map((memory) => card(memory, locale, onOpen, selecting)),
      ...more ? [more] : [],
    ];
  }
  if (list?.failure) {
    const retry = button('bulk-action-link', fill(list.loading ? t.memoryCategoryLoading : t.memoryCategoryRetry, { category }), `memory-retry:${category}`, () => void list.reload());
    // A disabled button would lose the focus. The list ignores a second request while one runs.
    retry.setAttribute('aria-disabled', String(list.loading));
    return [row, retry];
  }
  return [row, node('div', 'empty-state', fill(t.memoryCategoryLoading, { category }))];
};
