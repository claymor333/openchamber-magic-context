import type { Locale } from '../command-view.js';
import type { LogEntry, Logs } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { append, fill, node } from './dom.js';

const MAX_ENTRIES = 500;

export type LogFilter = { search: string; session: string; component: string };

const inOrder = new Intl.Collator('en', { numeric: true }).compare;

/** Names an entry among all logs. */
export const logKey = (entry: LogEntry): string => entry.key ?? String(entry.id);

/** Adds a read to the entries on screen. A read that starts over replaces them. */
export const mergeLogs = (previous: Logs | null, next: Logs): Logs => {
  if (next.state !== 'ready' || next.reset || !previous) return next;
  const read = new Set(next.entries.map(logKey));
  return {
    ...next,
    skipped: previous.skipped || next.skipped,
    entries: [...previous.entries.filter((entry) => !read.has(logKey(entry))), ...next.entries]
      .sort((a, b) => inOrder(logKey(a), logKey(b))).slice(-MAX_ENTRIES),
  };
};

/** The entry at the top of the list, and how far its own top is from the top edge. */
export type Place = { id: string; offset: number };

const entryId = (element: Element): string | null => element.getAttribute('data-entry');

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
  const element = entries.find((candidate) => inOrder(entryId(candidate)!, place.id) >= 0) ?? entries.at(-1);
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

const pad = (value: number, width = 2): string => String(value).padStart(width, '0');

/** The dashboard's time: local, with milliseconds. Another form of time stays as it is. */
export const logStamp = (at: string): string => {
  const date = new Date(at);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(at) || Number.isNaN(date.getTime())) return at;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
};

const count = (text: string, name: 'read' | 'write'): number | null => {
  const found = (name === 'read' ? /(?:^|\s)cache\.read=(\d{1,15})(?=\s|$)/ : /(?:^|\s)cache\.write=(\d{1,15})(?=\s|$)/).exec(text);
  return found ? Number(found[1]) : null;
};

/** The share of a request that the cache served, when the line gives both numbers. */
export const logCacheRatio = (text: string): number | null => {
  const read = count(text, 'read');
  const write = count(text, 'write');
  if (read === null || write === null) return null;
  return read + write > 0 ? read / (read + write) : 0;
};

const cacheBar = (ratio: number): HTMLElement => {
  const fill = node('span', `mc-cache-fill ${ratio >= 0.9 ? 'green' : ratio >= 0.5 ? 'amber' : 'red'}`);
  fill.style.width = `${Math.round(ratio * 100)}%`;
  return append(node('span', 'mc-log-cache'),
    append(node('span', 'mc-cache-bar'), fill),
    node('span', 'mc-cache-share', `${(ratio * 100).toFixed(0)}%`));
};

export const renderLogEntries = (entries: LogEntry[], locale: Locale, path = ''): HTMLElement[] => {
  const t = copy[locale];
  if (!entries.length) {
    const icon = node('span', 'empty-state-icon', '📋');
    return [append(node('div', 'empty-state'), icon, node('span', '', t.noLogEntries),
      path ? node('span', 'mc-log-files', `${t.logFiles} ${path}`) : null)];
  }
  const draw = (entry: LogEntry): HTMLElement => {
    const session = entry.session
      ? node('span', 'mc-log-session', entry.session.length > 8 ? `${entry.session.slice(0, 7)}…` : entry.session)
      : null;
    session?.setAttribute('title', entry.session!);
    const component = node('span', 'mc-log-component', entry.component);
    component.setAttribute('data-component', entry.component);
    const ratio = logCacheRatio(entry.text);
    return append(node('div', 'mc-log'),
      entry.at ? node('span', 'mc-log-time', logStamp(entry.at)) : null,
      session,
      component,
      entry.level === 'warn' || entry.level === 'error' ? node('span', 'mc-warn', entry.level.toUpperCase()) : null,
      // Log text is shown as text only; markup in it stays visible.
      node('span', 'mc-log-text', entry.text),
      entry.truncated ? node('span', 'mc-warn', t.logEntryCut) : null,
      ratio === null ? null : cacheBar(ratio));
  };
  return entries.map((entry) => {
    const element = draw(entry);
    element.setAttribute('data-entry', logKey(entry));
    return element;
  });
};

export const logCaption = (shown: number, total: number, locale: Locale): string => {
  const number = new Intl.NumberFormat(locale);
  return fill(copy[locale].logShown, { count: number.format(shown), total: number.format(total) });
};
