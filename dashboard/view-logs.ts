import type { Locale } from '../command-view.js';
import type { LogEntry, Logs } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { append, clockTime, fill, node } from './dom.js';

const MAX_ENTRIES = 500;

export type LogFilter = { search: string; session: string; component: string };

/** Adds a read to the entries on screen. A read that reaches back replaces them. */
export const mergeLogs = (previous: Logs | null, next: Logs): Logs => {
  if (next.state !== 'ready' || next.reset || !previous || previous.path !== next.path) return next;
  const first = next.entries[0]?.id ?? Number.POSITIVE_INFINITY;
  return {
    ...next,
    skipped: previous.skipped || next.skipped,
    entries: [...previous.entries.filter((entry) => entry.id < first), ...next.entries].slice(-MAX_ENTRIES),
  };
};

/** The entry at the top of the list, and how far its own top is from the top edge. */
export type Place = { id: number; offset: number };

const entryId = (element: Element): number | null => {
  const id = element.getAttribute('data-entry');
  return id === null ? null : Number(id);
};

/** Null when no entry is on screen, for example when the list is not shown. */
export const readPlace = (list: HTMLElement): Place | null => {
  const edge = list.getBoundingClientRect().top;
  for (const element of Array.from(list.children)) {
    const box = element.getBoundingClientRect();
    const id = entryId(element);
    if (id !== null && box.bottom > edge) return { id, offset: box.top - edge };
  }
  return null;
};

/**
 * Scrolls a redrawn list so that the entry being read sits where it sat. A pixel position would
 * not do: old entries leave the top while new ones arrive. An entry that is gone gives way to
 * the next one that is left, at the top edge.
 */
export const showPlace = (list: HTMLElement, place: Place): void => {
  const entries = Array.from(list.children).filter((element) => entryId(element) !== null);
  const element = entries.find((candidate) => entryId(candidate)! >= place.id) ?? entries.at(-1);
  if (!element) return;
  const offset = entryId(element) === place.id ? place.offset : 0;
  list.scrollTop += element.getBoundingClientRect().top - list.getBoundingClientRect().top - offset;
};

export const filterLogs = (entries: LogEntry[], filter: LogFilter): LogEntry[] => {
  const search = filter.search.trim().toLowerCase();
  return entries.filter((entry) => (!filter.session || entry.session === filter.session)
    && (!filter.component || entry.component === filter.component)
    && (!search || entry.text.toLowerCase().includes(search)));
};

export const renderLogEntries = (entries: LogEntry[], locale: Locale): HTMLElement[] => {
  const t = copy[locale];
  if (!entries.length) return [node('p', 'mc-empty', t.noLogEntries)];
  const draw = (entry: LogEntry): HTMLElement => append(node('div', 'mc-log'),
    append(node('div', 'mc-meta'),
      entry.at && Number.isFinite(Date.parse(entry.at)) ? node('span', '', clockTime(new Date(entry.at), locale)) : null,
      entry.level ? node('span', entry.level === 'warn' || entry.level === 'error' ? 'mc-warn' : '', entry.level.toUpperCase()) : null,
      node('span', 'mc-tag', entry.component),
      entry.session ? node('span', '', entry.session) : null,
      entry.truncated ? node('span', 'mc-warn', t.logEntryCut) : null),
    // Log text is shown as text only; markup in it stays visible.
    node('div', 'mc-log-text', entry.text));
  return entries.map((entry) => {
    const element = draw(entry);
    element.setAttribute('data-entry', String(entry.id));
    return element;
  });
};

export const logCaption = (shown: number, total: number, locale: Locale): string => {
  const number = new Intl.NumberFormat(locale);
  return fill(copy[locale].logShown, { count: number.format(shown), total: number.format(total) });
};
