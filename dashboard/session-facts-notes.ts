// The Facts and Notes parts of a session, as in the dashboard's SessionViewer.tsx. A note has the
// dashboard's Edit, Delete, and Dismiss buttons while editing is allowed; a fact has none.
import { sessionFactsSchema, sessionNotesSchema, type SessionFacts, type SessionNotes } from '../dashboard-records-shared.js';
import { parseDto } from '../dashboard-shared.js';
import type { Locale } from '../command-view.js';
import { copy } from './copy.js';
import { age } from './age.js';
import { append, button, fill, node } from './dom.js';
import { unsavedNotice } from './editing.js';
import { createEntryWrites, type EditorLabels } from './entry-writes.js';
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

export const notesPart: SessionPartFactory = ({ page, session, header, detail }) => {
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
  // The counts in the header and in the tab change with a delete and a dismiss.
  const writes = createEntryWrites(page, () => {
    // A save does not wait for the header, which only holds the counts.
    void header.reloadFresh();
    return Promise.all([own.reloadFresh(), smart.reloadFresh()]);
  });
  const keys = `note:${session}:`;

  const editLabels = (locale: Locale): EditorLabels => {
    const t = copy[locale];
    return { field: t.noteField, save: t.directiveSave, empty: t.noteEmpty, stored: t.directiveStored, gone: t.directiveGone, effect: t.noteEditEffect };
  };
  /** As typed, as the dashboard saves it. Null: there is nothing to save. */
  const saved = (id: number) => (text: string, version: string) =>
    text.trim() === '' ? null : { name: 'note-edit', body: { id, version, content: text } };

  const editButton = (key: string, entry: Note, version: string, locale: Locale): HTMLElement => {
    const control = button('btn sm', copy[locale].directiveEdit, `edit:${key}`, () => {
      if (entry.editable !== false && !writes.busy(key)) writes.edit(key, version, entry.content);
    });
    if (entry.editable === false || writes.busy(key)) control.setAttribute('aria-disabled', 'true');
    return control;
  };

  const deleteButton = (key: string, id: number, version: string, locale: Locale): HTMLElement => {
    const t = copy[locale];
    return writes.ask(key, {
      className: 'btn sm mc-note-delete', label: t.directiveDelete, focusKey: `delete:${key}`, title: fill(t.noteDeleteTitle, { id }),
      lines: [t.noteNoUndo, t.noteNextRead], name: 'note-delete', body: { id, version },
    });
  };

  /** As in the dashboard, the buttons stand at the end of the last line of the card. */
  const foot = (line: HTMLElement, ...controls: HTMLElement[]): HTMLElement =>
    append(node('div', 'mc-note-foot'), line, append(node('div', 'card-actions'), ...controls));

  const ownCard = (entry: Note, locale: Locale): HTMLElement => {
    const key = `${keys}${entry.id}`;
    const { version } = entry;
    const meta = node('div', 'card-meta', `#${entry.id} · ${age(entry.createdAt, locale)}`);
    if (writes.isOpen(key) && version) {
      // As in the dashboard, the field stands in the place of the text.
      const { field, actions: row } = writes.editor(key, { version, content: entry.content }, editLabels(locale), saved(entry.id));
      return append(node('div', 'card'), ...field, meta, row);
    }
    const edit = page.editing.allowed() && version ? editButton(key, entry, version, locale) : null;
    const why = edit && entry.editable === false ? node('p', 'mc-hint', copy[locale].textNotEditable) : null;
    why?.setAttribute('id', `why:${key}`);
    if (why) edit!.setAttribute('aria-describedby', `why:${key}`);
    return append(textCard('card', entry.content, entry.cut, locale),
      edit ? foot(meta, edit, deleteButton(key, entry.id, version!, locale)) : meta,
      why,
      writes.message(key));
  };

  const smartControls = (line: HTMLElement, key: string, entry: Note, version: string, locale: Locale): HTMLElement[] => {
    const t = copy[locale];
    const [dismiss, hint] = writes.twice(key, {
      className: 'btn sm', label: t.directiveDismiss, focusKey: `dismiss:${entry.id}`, hint: t.noteDismissEffect,
      name: 'note-dismiss', body: { id: entry.id, version },
    });
    return [foot(line, dismiss!, deleteButton(key, entry.id, version, locale)), hint!];
  };

  const smartCard = (entry: Note, locale: Locale): HTMLElement => {
    const ready = entry.status === 'ready';
    const key = `${keys}${entry.id}`;
    const state = append(node('div', 'mcp-row mcp-note-state'),
      node('span', ready ? 'pill mcp-status ready' : 'pill mcp-status', entry.status),
      ready && entry.readyReason ? node('span', 'mcp-reason', entry.readyReason) : null);
    return append(node('div', 'card mcp-smart'),
      node('div', 'card-meta', `#${entry.id}`),
      node('div', 'mcp-text', entry.content),
      entry.cut ? node('div', 'card-meta', copy[locale].textCut) : null,
      append(node('div', 'mcp-trigger'), node('span', 'mcp-trigger-label', copy[locale].noteTrigger), node('span', '', entry.surfaceCondition ?? '—')),
      ...page.editing.allowed() && entry.version ? smartControls(state, key, entry, entry.version, locale) : [state],
      writes.message(key));
  };

  /** Open texts and messages of notes that are no longer listed. Only known once both lists are read. */
  const orphans = (locale: Locale): HTMLElement[] => {
    if (!own.data || !smart.data) return [];
    const listed = new Set([...own.data.items, ...smart.data.items].map((entry) => `${keys}${entry.id}`));
    return writes.orphans(keys, listed).map((key) => {
      const id = Number(key.slice(keys.length));
      const heading = node('div', 'card-meta', `#${id}`);
      if (!writes.isOpen(key)) return append(node('div', 'card mc-orphan'), heading, ...writes.closable(key));
      const { field, actions: row } = writes.editor(key, null, editLabels(locale), saved(id));
      return append(node('div', 'card mc-orphan'), heading, ...field, row);
    });
  };

  return {
    id: 'notes',
    label: () => {
      const counts = detail();
      const known = counts && counts.noteCount !== null && counts.smartNoteCount !== null;
      return fill(copy[page.locale()].sessionNotes, { count: known ? counts.noteCount! + counts.smartNoteCount! : '—' });
    },
    resources: () => [own, smart, page.editing.state],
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
      // The open field of a session note stands in its card, and without the notes there is none.
      const kept = !own.data && own.failure && writes.unsaved(keys) ? [unsavedNotice(locale, 'part:notes', () => {
        writes.discard(keys);
        page.render();
      })] : [];
      return [...orphans(locale), ...session, ...kept, ...project];
    },
    leave: () => {
      writes.leave(keys);
      own.reset();
      smart.reset();
    },
  };
};
