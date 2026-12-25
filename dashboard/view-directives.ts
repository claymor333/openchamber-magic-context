import type { Locale } from '../command-view.js';
import type { Directives } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { append, fill, node, relativeTime, replaceKeepingFocus } from './dom.js';
import { filterSelect } from './filter-select.js';

export type DirectiveFilter = 'all' | 'active' | 'dismissed';
type DirectiveData = Omit<Directives, 'schemaVersion' | 'observedAt' | 'state'>;

const meta = (...parts: Array<HTMLElement | null>): HTMLElement => append(node('div', 'card-meta'), ...parts);
const part = (text: string | null, className = ''): HTMLElement | null => text ? node('span', className, text) : null;
const title = (id: number, content: string): HTMLElement =>
  append(node('div', 'card-title'), node('span', 'mono muted card-id', `#${id}`), node('span', '', content));
const empty = (icon: string, text: string): HTMLElement =>
  append(node('div', 'empty-state'), node('span', 'empty-state-icon', icon), node('span', '', text));

/** The first eight characters, as the dashboard shows a session. The tooltip has the whole ID. */
const sessionPart = (sessionId: string | null, template: string): HTMLElement | null => {
  if (!sessionId) return null;
  const element = node('span', '', fill(template, { id: sessionId.length <= 12 ? sessionId : `${sessionId.slice(0, 8)}…` }));
  element.setAttribute('title', sessionId);
  return element;
};

const header = (heading: string, ...actions: Array<HTMLElement | null>): HTMLElement =>
  append(node('div', 'section-header'), node('h1', 'section-title', heading), append(node('div', 'section-actions'), ...actions));

/** What stands there before the first answer. */
export const directivesPending = (locale: Locale): HTMLElement[] =>
  [header(copy[locale].directivesTitle), append(node('div', 'scroll-area'), node('div', 'empty-state', copy[locale].loading))];

export const renderDirectives = (
  container: HTMLElement,
  data: DirectiveData,
  filter: DirectiveFilter,
  locale: Locale,
  onFilter: (next: DirectiveFilter) => void = () => undefined,
): void => {
  const t = copy[locale];
  const picker = filterSelect({
    label: t.filterStatus, focusKey: 'directive-filter', align: 'left', value: filter,
    options: [['all', t.filterAllStatus], ['active', t.filterActive], ['dismissed', t.filterDismissed]],
    onChange: (next) => onFilter(next as DirectiveFilter),
  });

  const list = node('div', 'list-gap');
  const shown = data.memories.filter((memory) => filter === 'all' || memory.status === filter);
  append(list, append(node('div', 'category-header'), node('span', '', t.stableHeading), node('span', 'category-count', `(${shown.length})`)));
  for (const memory of shown) {
    const [status, color] = memory.status === 'active' ? [t.statusActive, 'green']
      : [memory.status === 'dismissed' ? t.statusDismissed : memory.status, 'gray'];
    list.append(append(node('article', 'card'),
      title(memory.id, memory.content),
      meta(
        node('span', `pill ${color}`, status),
        part(memory.promotedAt && fill(t.promoted, { age: relativeTime(memory.promotedAt, locale) })),
        part(memory.sourceCandidateIds.length ? fill(t.fromCandidates, { ids: memory.sourceCandidateIds.join(', ') }) : null, 'muted'),
        part(memory.createdAt && relativeTime(memory.createdAt, locale)),
      )));
  }
  if (!shown.length) list.append(empty('👤', t.noDirectives));

  const candidates = node('div', 'list-gap mc-candidates');
  append(candidates, append(node('div', 'category-header'), node('span', '', t.candidatesTitle), node('span', 'category-count', `(${data.candidateTotal ?? '—'})`)));
  for (const candidate of data.candidates ?? []) {
    const range = candidate.compartmentStart !== null && candidate.compartmentEnd !== null
      ? `${candidate.compartmentStart}–${candidate.compartmentEnd}` : null;
    candidates.append(append(node('article', 'card'),
      title(candidate.id, candidate.content),
      meta(
        node('span', 'pill blue', t.statusCandidate),
        sessionPart(candidate.sessionId, t.session),
        part(range && fill(t.compartmentRange, { range }), 'muted'),
        part(candidate.createdAt && relativeTime(candidate.createdAt, locale)),
      )));
  }
  if (!data.candidates) candidates.append(node('p', 'note', t.candidatesUnavailable));
  else if (!data.candidates.length) candidates.append(empty('📝', t.noCandidates));

  const parts = [
    header(t.directivesTitle, node('span', 'mc-counts', fill(t.directiveCounts, { active: data.active ?? '—', dismissed: data.dismissed ?? '—' }))),
    append(node('div', 'filter-bar'), picker),
    data.truncated ? node('p', 'note', t.truncated) : null,
    append(node('div', 'scroll-area'), list, candidates),
  ].filter((element): element is HTMLElement => element !== null);
  replaceKeepingFocus(container, ...parts);
};
