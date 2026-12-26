import type { Locale } from '../command-view.js';
import type { Directives } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { age } from './age.js';
import { append, button, fill, keepingFocus, node } from './dom.js';
import type { EditorLabels, EntryWrites } from './entry-writes.js';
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

/** `allowed` shows the controls. An open text stays also when editing was turned off meanwhile. */
export type DirectiveEditing = { writes: EntryWrites; allowed: boolean };

const editLabels = (t: (typeof copy)[Locale]): EditorLabels => ({
  field: t.directiveField, save: t.directiveSave, empty: t.directiveEmpty, stored: t.directiveStored, gone: t.directiveGone, effect: t.directiveEditEffect,
});

/** The trimmed text, as the dashboard saves it. Null: there is nothing to save. */
const saved = (id: number) => (text: string, version: string) =>
  text.trim() === '' ? null : { name: 'directive-edit', body: { id, version, content: text.trim() } };

type Memory = DirectiveData['memories'][number];
type Candidate = NonNullable<DirectiveData['candidates']>[number];

const actions = (...controls: HTMLElement[]): HTMLElement => append(node('div', 'card-actions'), ...controls);

const memoryControls = (memory: Memory, version: string, { writes }: DirectiveEditing, t: (typeof copy)[Locale]): HTMLElement => {
  const key = `directive:${memory.id}`;
  const body = { id: memory.id, version };
  const edit = button('btn sm', t.directiveEdit, `edit:${key}`, () => {
    if (memory.editable !== false && !writes.busy(key)) writes.edit(key, version, memory.content);
  });
  if (memory.editable === false || writes.busy(key)) edit.setAttribute('aria-disabled', 'true');
  const why = memory.editable === false ? node('p', 'mc-hint', t.textNotEditable) : null;
  why?.setAttribute('id', `why:${key}`);
  if (why) edit.setAttribute('aria-describedby', `why:${key}`);
  const status = memory.status === 'active'
    ? writes.twice(key, { className: 'btn sm', label: t.directiveDismiss, focusKey: `status:${memory.id}`, hint: t.directiveDismissEffect, name: 'directive-dismiss', body })
    : memory.status === 'dismissed'
      ? writes.twice(key, { className: 'btn sm', label: t.directiveRestore, focusKey: `status:${memory.id}`, hint: t.directiveRestoreEffect, name: 'directive-restore', body })
      : [];
  const remove = writes.ask(key, {
    className: 'btn sm danger', label: t.directiveDelete, focusKey: `delete:${key}`, title: fill(t.directiveDeleteTitle, { id: memory.id }),
    lines: [t.directiveNoUndo, t.directiveDeleteEffect], name: 'directive-delete', body,
  });
  // The hint of a waiting click takes a line of its own under the buttons, as does why Edit is off.
  return actions(edit, ...status.slice(0, 1), remove, ...status.slice(1),
    ...why ? [why] : []);
};

const candidateControls = (candidate: Candidate, version: string, { writes }: DirectiveEditing, t: (typeof copy)[Locale]): HTMLElement => {
  const key = `candidate:${candidate.id}`;
  const body = { id: candidate.id, version };
  const [promote, hint] = writes.twice(key, { className: 'btn sm', label: t.directivePromote, focusKey: `promote:${candidate.id}`, hint: t.candidatePromoteEffect, name: 'candidate-promote', body });
  const remove = writes.ask(key, {
    className: 'btn sm danger', label: t.directiveDelete, focusKey: `delete:${key}`, title: fill(t.candidateDeleteTitle, { id: candidate.id }),
    lines: [t.directiveNoUndo, t.candidateDeleteEffect], name: 'candidate-delete', body,
  });
  return actions(promote!, remove, hint!);
};

/** Open texts and messages of entries that are no longer listed. */
const orphans = (data: DirectiveData, { writes }: DirectiveEditing, t: (typeof copy)[Locale]): HTMLElement[] => {
  const listed = new Set([...data.memories.map((memory) => `directive:${memory.id}`), ...(data.candidates ?? []).map((candidate) => `candidate:${candidate.id}`)]);
  return [...writes.orphans('directive:', listed), ...writes.orphans('candidate:', listed)].map((key) => {
    const number = key.slice(key.indexOf(':') + 1);
    const heading = node('div', 'card-title mono muted', `#${number}`);
    if (!writes.isOpen(key)) return append(node('article', 'card mc-orphan'), heading, ...writes.closable(key));
    const { field, actions: row } = writes.editor(key, null, editLabels(t), saved(Number(number)));
    return append(node('article', 'card mc-orphan'), heading, ...field, row);
  });
};

/** What stands there before the first answer. */
export const directivesPending = (locale: Locale): HTMLElement[] =>
  [header(copy[locale].directivesTitle), append(node('div', 'scroll-area'), node('div', 'empty-state', copy[locale].loading))];

/** The lines above and the part that scrolls, of each container. The part that scrolls stays. */
const frames = new WeakMap<HTMLElement, { top: HTMLElement; body: HTMLElement }>();

export const renderDirectives = (
  container: HTMLElement,
  data: DirectiveData,
  filter: DirectiveFilter,
  locale: Locale,
  onFilter: (next: DirectiveFilter) => void = () => undefined,
  editing: DirectiveEditing | null = null,
): void => {
  const t = copy[locale];
  // Read before the cards are built: an open field moves to its new card, and loses the focus there.
  const draw = keepingFocus();
  const picker = filterSelect({
    label: t.filterStatus, focusKey: 'directive-filter', align: 'left', value: filter,
    options: [['all', t.filterAllStatus], ['active', t.filterActive], ['dismissed', t.filterDismissed]],
    onChange: (next) => onFilter(next as DirectiveFilter),
  });

  const list = node('div', 'list-gap');
  // The picker never hides typed text or a message.
  const shown = data.memories.filter((memory) => filter === 'all' || memory.status === filter || editing?.writes.holds(`directive:${memory.id}`));
  append(list, append(node('div', 'category-header'), node('span', '', t.stableHeading), node('span', 'category-count', `(${shown.length})`)));
  for (const memory of shown) {
    const [status, color] = memory.status === 'active' ? [t.statusActive, 'green']
      : [memory.status === 'dismissed' ? t.statusDismissed : memory.status, 'gray'];
    const facts = meta(
      node('span', `pill ${color}`, status),
      part(memory.promotedAt && fill(t.promoted, { age: age(memory.promotedAt, locale) })),
      part(memory.sourceCandidateIds.length ? fill(t.fromCandidates, { ids: memory.sourceCandidateIds.join(', ') }) : null, 'muted'),
      part(memory.createdAt && age(memory.createdAt, locale)),
    );
    const key = `directive:${memory.id}`;
    const { version } = memory;
    if (editing?.writes.isOpen(key) && version) {
      // As in the dashboard, the field stands in the place of the text.
      const { field, actions: row } = editing.writes.editor(key, { version, content: memory.content }, editLabels(t), saved(memory.id));
      list.append(append(node('article', 'card'), node('div', 'card-title mono muted', `#${memory.id}`), ...field, facts, row));
      continue;
    }
    list.append(append(node('article', 'card'),
      title(memory.id, memory.content),
      facts,
      editing?.allowed && version ? memoryControls(memory, version, editing, t) : null,
      editing?.writes.message(key) ?? null));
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
        part(candidate.createdAt && age(candidate.createdAt, locale)),
      ),
      editing?.allowed && candidate.version ? candidateControls(candidate, candidate.version, editing, t) : null,
      editing?.writes.message(`candidate:${candidate.id}`) ?? null));
  }
  if (!data.candidates) candidates.append(node('p', 'note', t.candidatesUnavailable));
  else if (!data.candidates.length) candidates.append(empty('📝', t.noCandidates));

  let frame = frames.get(container);
  if (!frame) frames.set(container, frame = { top: node('div', 'mc-top'), body: node('div', 'scroll-area') });
  frame.top.replaceChildren(...[
    header(t.directivesTitle, node('span', 'mc-counts', fill(t.directiveCounts, { active: data.active ?? '—', dismissed: data.dismissed ?? '—' }))),
    append(node('div', 'filter-bar'), picker),
    data.truncated ? node('p', 'note', t.truncated) : null,
  ].filter((element): element is HTMLElement => element !== null));
  frame.body.replaceChildren(...editing ? orphans(data, editing, t) : [], list, candidates);
  draw(container, frame.top, frame.body);
};
