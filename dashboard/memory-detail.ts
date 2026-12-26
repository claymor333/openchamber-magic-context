// The panel with all of one memory, as in the dashboard's MemoryDetail.tsx. The controls that change
// the memory come from memory-editing.ts and are shown only while editing is allowed.
import type { MemoryRecord } from '../dashboard-records-shared.js';
import type { Locale } from '../command-view.js';
import { copy } from './copy.js';
import { append, button, fill, node } from './dom.js';
import type { PanelEditing } from './memory-editing.js';

/** The names that the dashboard gives these categories on the panel. Others are written as stored. */
const CATEGORY_NAMES = {
  PROJECT_RULES: 'categoryProjectRules', ARCHITECTURE: 'categoryArchitecture', CONSTRAINTS: 'categoryConstraints',
  CONFIG_VALUES: 'categoryConfigValues', NAMING: 'categoryNaming',
} as const;

const table = (rows: Array<[string, string | HTMLElement]>): HTMLElement => {
  const body = node('tbody');
  body.append(...rows.map(([name, value]) => append(node('tr'), node('td', '', name),
    typeof value === 'string' ? node('td', '', value) : append(node('td'), value))));
  return append(node('table', 'kv-table'), body);
};

/** `edit` has the controls while editing is allowed, and `message` why the last write was not made. */
export const memoryPanel = (memory: MemoryRecord, locale: Locale, onClose: () => void, edit?: PanelEditing, message?: HTMLElement | null): HTMLElement => {
  const t = copy[locale];
  const number = new Intl.NumberFormat(locale);
  const at = (value: string | null): string => value ? new Date(value).toLocaleString(locale) : '—';
  const times = (value: number | null): string => value === null ? '—' : fill(t.memoryTimes, { count: number.format(value) });
  const title = fill(t.memoryTitle, { id: memory.id });
  const overlay = node('div', 'slide-panel-overlay');
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', title);
  overlay.addEventListener('keydown', (event) => {
    const key = event as KeyboardEvent;
    // While an input method composes, Escape and Enter are its own.
    if (key.key !== 'Escape' || key.isComposing) return;
    event.preventDefault();
    onClose();
  });
  const backdrop = button('slide-panel-backdrop', '', 'memory-backdrop', onClose);
  backdrop.setAttribute('aria-label', t.memoryClosePanel);
  backdrop.setAttribute('tabindex', '-1');
  const sharing = memory.shareable === null ? '' : ` · ${memory.shareable ? t.memoryScopeShared : t.memoryScopePrivate}`;
  const panel = append(node('div', 'slide-panel'),
    append(node('div', 'mcp-panel-head'), node('h2', 'mcp-panel-title', title), button('btn sm', t.memoryClose, 'memory-close', onClose)),
    ...message ? [message] : [],
    table([
      [t.memoryCategory, edit?.category ?? (Object.hasOwn(CATEGORY_NAMES, memory.category) ? t[CATEGORY_NAMES[memory.category as keyof typeof CATEGORY_NAMES]] : memory.category)],
      [t.memoryStatus, edit?.status ?? memory.status],
      [t.memorySource, memory.sourceType ?? '—'],
      [t.memoryImportanceField, memory.importance === null ? '—' : `${memory.importance} ${t.memoryScored}`],
      [t.memoryScope, memory.scope === null ? '—' : `${memory.scope}${sharing}`],
      [t.memoryProject, memory.project],
    ]),
    edit?.content.box ?? node('div', 'mcp-memory-full', memory.content),
    ...edit ? [append(node('div', 'mcp-text-actions'), ...edit.content.below)] : [],
    node('div', 'category-header', t.memoryStats),
    table([
      [t.memorySeenField, times(memory.seenCount)],
      [t.memoryRetrievedField, times(memory.retrievalCount)],
      [t.memoryFirstSeen, at(memory.firstSeenAt)],
      [t.memoryLastSeen, at(memory.lastSeenAt)],
      [t.memoryCreated, at(memory.createdAt)],
      [t.memoryUpdated, at(memory.updatedAt)],
    ]),
    ...memory.hasEmbedding === null ? [] : [
      node('div', 'category-header', t.memoryEmbeddingField),
      node('div', memory.hasEmbedding ? 'mcp-embedded' : 'mcp-not-embedded', memory.hasEmbedding ? t.memoryIsEmbedded : t.memoryNotEmbedded),
    ],
    ...memory.mergedFrom.length ? [
      node('div', 'category-header', t.memoryMergeHistory),
      node('div', '', fill(t.memoryMergedFrom, { ids: memory.mergedFrom.map((id) => `#${id}`).join(', ') })),
    ] : [],
    ...edit?.actions.length ? [append(node('div', 'mcp-panel-actions'), ...edit.actions)] : []);
  overlay.append(backdrop, panel);
  return overlay;
};
