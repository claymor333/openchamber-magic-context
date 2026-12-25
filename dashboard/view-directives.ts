import type { Locale } from '../command-view.js';
import type { Directives } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { append, button, fill, node, relativeTime, replaceKeepingFocus } from './dom.js';

export type DirectiveFilter = 'all' | 'active' | 'dismissed';
type DirectiveData = Omit<Directives, 'schemaVersion' | 'observedAt' | 'state'>;

const meta = (...parts: Array<string | null>): HTMLElement => {
  const row = node('div', 'mc-meta');
  return append(row, ...parts.filter((part): part is string => Boolean(part)).map((part) => node('span', '', part)));
};

export const renderDirectives = (
  container: HTMLElement,
  data: DirectiveData,
  filter: DirectiveFilter,
  locale: Locale,
  onFilter: (next: DirectiveFilter) => void = () => undefined,
): void => {
  const t = copy[locale];
  const filters = node('div', 'mc-segmented');
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', t.filterStatus);
  for (const [id, label] of [['all', t.filterAll], ['active', t.filterActive], ['dismissed', t.filterDismissed]] as const) {
    const choice = button('mc-choice', label, `directive-filter-${id}`, () => onFilter(id));
    choice.setAttribute('aria-pressed', String(filter === id));
    filters.append(choice);
  }

  const list = node('div', 'mc-list');
  const shown = data.memories.filter((memory) => filter === 'all' || memory.status === filter);
  for (const memory of shown) {
    const status = memory.status === 'active' ? t.filterActive : memory.status === 'dismissed' ? t.filterDismissed : memory.status;
    const card = node('article', 'mc-item');
    append(card,
      append(node('div', 'mc-item-head'), node('strong', '', `#${memory.id}`), node('span', 'mc-tag', status)),
      node('div', 'mc-text', memory.content),
      meta(
        memory.promotedAt && fill(t.promoted, { age: relativeTime(memory.promotedAt, locale) }),
        memory.sourceCandidateIds.length ? fill(t.fromCandidates, { ids: memory.sourceCandidateIds.join(', ') }) : null,
        memory.createdAt && fill(t.created, { age: relativeTime(memory.createdAt, locale) }),
      ));
    list.append(card);
  }
  if (!shown.length) list.append(node('p', 'mc-empty', t.noDirectives));

  const candidates = node('div', 'mc-list');
  for (const candidate of data.candidates ?? []) {
    const card = node('article', 'mc-item');
    const range = candidate.compartmentStart !== null && candidate.compartmentEnd !== null
      ? `${candidate.compartmentStart}–${candidate.compartmentEnd}` : null;
    append(card,
      append(node('div', 'mc-item-head'), node('strong', '', `#${candidate.id}`)),
      node('div', 'mc-text', candidate.content),
      meta(
        candidate.sessionId && fill(t.session, { id: candidate.sessionId }),
        range && fill(t.compartmentRange, { range }),
        candidate.createdAt && fill(t.created, { age: relativeTime(candidate.createdAt, locale) }),
      ));
    candidates.append(card);
  }
  if (!data.candidates) candidates.append(node('p', 'mc-empty', t.candidatesUnavailable));
  else if (!data.candidates.length) candidates.append(node('p', 'mc-empty', t.noCandidates));

  const parts = [
    append(node('div', 'mc-toolbar'),
      node('span', 'mc-muted', fill(t.directiveCounts, { active: data.active ?? '—', dismissed: data.dismissed ?? '—' })), filters),
    data.truncated ? node('p', 'mc-note', t.truncated) : null,
    list,
    node('h2', 'mc-heading', fill(t.candidatesHeading, { count: data.candidateTotal ?? '—' })),
    candidates,
  ].filter((part): part is HTMLElement => part !== null);
  replaceKeepingFocus(container, ...parts);
};
