// The Logs view: the tail of the log, its filters and the reading position.
import { logsSchema, parseDto, type Logs } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { append, button, node, replaceKeepingFocus } from './dom.js';
import { filterSelect } from './filter-select.js';
import { createResource, type Resource } from './resource.js';
import { logsStyles } from './styles-logs.js';
import { filterLogs, logCaptionLine, logKey, mergeLogs, readPlace, renderLogEntries, showPlace, type LogFilter, type Place } from './view-logs.js';
import type { View, ViewFactory } from './view.js';

export const logsView: ViewFactory = (page) => {
  const filter: LogFilter = { search: '', session: '', component: '' };
  let paused = false;
  let drawn = '';
  // The list follows the newest entry until the reader scrolls up.
  let follow = true;
  let place: Place | null = null;
  const element = node('div', 'mc-view mcs mc-logs-view');
  const title = node('h1', 'section-title');
  const live = node('span', 'mc-live');
  const search = node('input', 'search-input') as HTMLInputElement;
  search.type = 'search';
  search.setAttribute('data-live', '');
  const sessionSlot = node('div');
  const componentSlot = node('div');
  const pause = button('btn sm', '', 'logs-pause', () => {
    paused = !paused;
    page.render();
    if (!paused) void page.load(view);
  });
  const caption = logCaptionLine();
  const skipped = node('p', 'note');
  const list = node('div', 'scroll-area mc-logs');
  list.tabIndex = 0;
  list.setAttribute('role', 'log');
  list.setAttribute('aria-live', 'off');
  list.addEventListener('scroll', () => {
    place = readPlace(list) ?? place;
    follow = list.scrollHeight - list.scrollTop - list.clientHeight < 24;
  });

  const resource: Resource<Logs> = createResource<Logs>(
    () => {
      const cursor: string | null = resource.data?.cursor ?? null;
      return page.get('/dashboard/logs', cursor ? { cursor } : {});
    },
    (body) => {
      const next = parseDto(logsSchema, body);
      return next && mergeLogs(resource.data, next);
    },
    () => page.render(),
  );

  search.addEventListener('input', () => { filter.search = search.value; page.render(); });
  element.append(
    append(node('div', 'section-header'), title, append(node('div', 'section-actions'), live, pause)),
    append(node('div', 'filter-bar'), search, sessionSlot, componentSlot),
    caption.element, skipped, list);

  /** Drawn again only on a change, so that an open list stays open. */
  const options = (slot: HTMLElement, all: string, key: 'session' | 'component', values: string[]): void => {
    const chosen = filter[key];
    const listed = [...new Set(chosen ? [...values, chosen] : values)];
    if (key === 'component') listed.sort();
    const signature = JSON.stringify([all, listed, chosen]);
    if (slot.getAttribute('data-options') === signature) return;
    slot.setAttribute('data-options', signature);
    replaceKeepingFocus(slot, filterSelect({
      label: all,
      focusKey: `logs-${key}`,
      value: chosen,
      align: key === 'session' ? 'left' : 'right',
      options: [['', all], ...listed.map((value) => [value, key === 'session' && value.length > 16 ? `${value.slice(0, 15)}…` : value] as const)],
      onChange: (value) => { filter[key] = value; page.render(); },
    }));
  };

  const render = (): void => {
    const t = copy[page.locale()];
    const data = resource.data;
    search.placeholder = t.searchLogs;
    search.setAttribute('aria-label', t.searchLogs);
    title.textContent = t.tabLogs;
    live.textContent = paused ? '' : `● ${t.live}`;
    pause.className = paused ? 'btn sm primary' : 'btn sm';
    pause.textContent = paused ? `▶ ${t.resume}` : `⏸ ${t.pause}`;
    pause.setAttribute('aria-pressed', String(paused));
    const entries = data?.entries ?? [];
    options(sessionSlot, t.allSessions, 'session', entries.flatMap((entry) => entry.session ?? []));
    options(componentSlot, t.allComponents, 'component', entries.map((entry) => entry.component));
    const shown = filterLogs(entries, filter);
    caption.update(shown.length, entries.length, data?.path ?? null, page.locale());
    skipped.textContent = t.logSkipped;
    skipped.hidden = !data?.skipped;
    const signature = JSON.stringify([page.locale(), data?.path ?? null, Boolean(resource.failure), shown.map((entry) => [logKey(entry), entry.text.length])]);
    if (signature !== drawn) {
      drawn = signature;
      const read = new Map([...textBoxes()].map(([key, box]) => [key, box.scrollTop]));
      // A first read that failed shows no list; the page says why.
      list.replaceChildren(...data ? renderLogEntries(shown, page.locale(), data.path) : resource.failure ? [] : [node('div', 'empty-state', t.logLoading)]);
      for (const [key, box] of textBoxes()) {
        const top = read.get(key);
        if (top) box.scrollTop = top;
      }
    }
    if (follow) list.scrollTop = list.scrollHeight;
    else if (place) {
      showPlace(list, place);
      place = readPlace(list) ?? place;
    }
  };

  /** A long entry scrolls in its own box, and a new drawing makes the box anew. */
  const textBoxes = (): Map<string, HTMLElement> => new Map(Array.from(list.querySelectorAll?.<HTMLElement>('[data-entry]') ?? []).flatMap((entry) => {
    const box = (Array.from(entry.children) as HTMLElement[]).find((child) => child.className === 'mc-log-text');
    return box ? [[entry.getAttribute('data-entry')!, box] as const] : [];
  }));

  const view: View = {
    id: 'logs',
    label: () => copy[page.locale()].tabLogs,
    element,
    resources: () => [resource],
    refreshMs: 3_000,
    paused: () => paused,
    render,
    styles: logsStyles,
  };
  return view;
};
