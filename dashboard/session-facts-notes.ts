// The Facts and Notes parts of a session, as in the dashboard's SessionViewer.tsx. The dashboard's
// Edit, Delete, and Dismiss buttons are not here, because this page does not edit.
import { sessionFactsSchema, sessionNotesSchema, type SessionFacts, type SessionNotes } from '../dashboard-records-shared.js';
import { parseDto } from '../dashboard-shared.js';
import type { Locale } from '../command-view.js';
import { copy } from './copy.js';
import { age } from './age.js';
import { append, fill, node } from './dom.js';
import { createPaged, type Paged } from './paged.js';
import { emptyState, waiting, type SessionPartFactory } from './session-part.js';

type Fact = NonNullable<SessionFacts['facts']>[number];
type Note = NonNullable<SessionNotes['notes']>[number];

/** Pages of 100. */
const PAGES = 20;

const cutNotes = (list: { data: { truncated: boolean; next: string | null } | null }, locale: Locale): HTMLElement[] =>
  list.data && (list.data.truncated || list.data.next) ? [node('p', 'mcp-note', copy[locale].truncated)] : [];

const textCard = (className: string, content: string, cut: boolean, locale: Locale): HTMLElement =>
  append(node('div', className), node('div', 'mcp-text', content), cut ? node('div', 'card-meta', copy[locale].textCut) : null);

export const factsPart: SessionPartFactory = ({ page, session, detail }) => {
  const list = createPaged<Fact, SessionFacts>({
    request: (offset) => page.get('/dashboard/sessions/facts', { session, offset: offset ?? '0' }),
    parse: (body) => parseDto(sessionFactsSchema, body),
    items: (body) => body.facts,
    next: (body, loaded) => body.hasMore ? String(loaded) : null,
    truncated: (body) => body.truncated,
    pages: PAGES,
  }, () => page.render());

  return {
    id: 'facts',
    label: () => fill(copy[page.locale()].sessionFacts, { count: detail()?.factCount ?? '—' }),
    resources: () => [list],
    render: () => {
      const locale = page.locale();
      const before = waiting(list, locale);
      if (before) return before;
      const { items } = list.data!;
      if (!items.length) return [emptyState('📝', copy[locale].factsNone)];
      const categories = new Map<string, Fact[]>();
      for (const entry of items) categories.set(entry.category, [...categories.get(entry.category) ?? [], entry]);
      return [...cutNotes(list, locale), ...[...categories].flatMap(([category, entries]) => [
        append(node('h3', 'category-header'), node('span', '', category), node('span', 'category-count', `(${entries.length})`)),
        ...entries.map((entry) => textCard('card', entry.content, entry.cut, locale)),
      ])];
    },
    leave: () => list.reset(),
  };
};

export const notesPart: SessionPartFactory = ({ page, session, detail }) => {
  const notes = (smart: boolean): Paged<Note, SessionNotes> => createPaged<Note, SessionNotes>({
    request: (offset) => page.get('/dashboard/sessions/notes', { session, offset: offset ?? '0', ...smart ? { smart: '1' } : {} }),
    parse: (body) => parseDto(sessionNotesSchema, body),
    items: (body) => body.notes,
    next: (body, loaded) => body.hasMore ? String(loaded) : null,
    truncated: (body) => body.truncated,
    pages: PAGES,
  }, () => page.render());
  const own = notes(false);
  const smart = notes(true);

  const ownCard = (entry: Note, locale: Locale): HTMLElement => append(textCard('card', entry.content, entry.cut, locale),
    node('div', 'card-meta', `#${entry.id} · ${age(entry.createdAt, locale)}`));

  const smartCard = (entry: Note, locale: Locale): HTMLElement => {
    const ready = entry.status === 'ready';
    return append(node('div', 'card mcp-smart'),
      node('div', 'card-meta', `#${entry.id}`),
      node('div', 'mcp-text', entry.content),
      entry.cut ? node('div', 'card-meta', copy[locale].textCut) : null,
      append(node('div', 'mcp-trigger'), node('span', 'mcp-trigger-label', copy[locale].noteTrigger), node('span', '', entry.surfaceCondition ?? '—')),
      append(node('div', 'mcp-row mcp-note-state'),
        node('span', ready ? 'pill mcp-status ready' : 'pill mcp-status', entry.status),
        ready && entry.readyReason ? node('span', 'mcp-reason', entry.readyReason) : null));
  };

  return {
    id: 'notes',
    label: () => {
      const counts = detail();
      const known = counts && counts.noteCount !== null && counts.smartNoteCount !== null;
      return fill(copy[page.locale()].sessionNotes, { count: known ? counts.noteCount! + counts.smartNoteCount! : '—' });
    },
    resources: () => [own, smart],
    render: () => {
      const locale = page.locale();
      const t = copy[locale];
      const before = waiting(own, locale);
      const session = before ?? (own.data!.items.length
        ? [...cutNotes(own, locale), ...own.data!.items.map((entry) => ownCard(entry, locale))]
        : [emptyState('📌', t.notesNone)]);
      // The smart notes follow only when there are some, or when they could not be read.
      const entries = smart.data?.items ?? [];
      const project = entries.length
        ? [node('h3', 'category-header', fill(t.notesSmart, { count: entries.length })), ...cutNotes(smart, locale), ...entries.map((entry) => smartCard(entry, locale))]
        : !smart.data && smart.failure && !before ? waiting(smart, locale)! : [];
      return [...session, ...project];
    },
    leave: () => {
      own.reset();
      smart.reset();
    },
  };
};
