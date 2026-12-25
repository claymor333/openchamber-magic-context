// The Logs view: the tail of the log, its filters and the reading position.
import { logsSchema, parseDto, type Logs } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { append, button, node } from './dom.js';
import { createResource, type Resource } from './resource.js';
import { logsStyles } from './styles-logs.js';
import { filterLogs, logCaption, mergeLogs, readPlace, renderLogEntries, showPlace, type LogFilter, type Place } from './view-logs.js';
import type { View, ViewFactory } from './view.js';

export const logsView: ViewFactory = (page) => {
  const filter: LogFilter = { search: '', session: '', component: '' };
  let paused = false;
  let drawn = '';
  // The list follows the newest entry until the reader scrolls up.
  let follow = true;
  let place: Place | null = null;
  const element = node('div', 'mc-view');
  const search = node('input', 'mc-input') as HTMLInputElement;
  search.type = 'search';
  const sessionSelect = node('select', 'mc-input mc-select') as HTMLSelectElement;
  const componentSelect = node('select', 'mc-input mc-select') as HTMLSelectElement;
  const pause = button('mc-choice', '', 'logs-pause', () => {
    paused = !paused;
    page.render();
    if (!paused) void page.load(view);
  });
  const caption = node('div', 'mc-muted mc-path');
  const skipped = node('p', 'mc-note');
  const list = node('div', 'mc-logs');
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
  sessionSelect.addEventListener('change', () => { filter.session = sessionSelect.value; page.render(); });
  componentSelect.addEventListener('change', () => { filter.component = componentSelect.value; page.render(); });
  element.append(append(node('div', 'mc-toolbar mc-filters'), search, sessionSelect, componentSelect, pause), caption, skipped, list);

  /** Rebuilt only on a change, so that an open menu stays open. */
  const options = (select: HTMLSelectElement, all: string, values: string[], chosen: string): void => {
    const listed = [...new Set(chosen ? [...values, chosen] : values)].sort();
    const signature = JSON.stringify([all, listed]);
    if (select.getAttribute('data-options') === signature) return;
    select.setAttribute('data-options', signature);
    select.setAttribute('aria-label', all);
    select.replaceChildren(...['', ...listed].map((value) => {
      const option = node('option', '', value || all) as HTMLOptionElement;
      option.value = value;
      return option;
    }));
    select.value = chosen;
  };

  const render = (): void => {
    const t = copy[page.locale()];
    const data = resource.data;
    search.placeholder = t.searchLogs;
    search.setAttribute('aria-label', t.searchLogs);
    pause.textContent = paused ? t.resume : t.pause;
    pause.setAttribute('aria-pressed', String(paused));
    const entries = data?.entries ?? [];
    options(sessionSelect, t.allSessions, entries.flatMap((entry) => entry.session ?? []), filter.session);
    options(componentSelect, t.allComponents, entries.map((entry) => entry.component), filter.component);
    const shown = filterLogs(entries, filter);
    caption.textContent = data ? `${logCaption(shown.length, entries.length, page.locale())} · ${data.path}` : '';
    skipped.textContent = t.logSkipped;
    skipped.hidden = !data?.skipped;
    list.hidden = !data;
    const signature = JSON.stringify([page.locale(), shown.map((entry) => [entry.id, entry.text.length])]);
    if (signature !== drawn) {
      drawn = signature;
      list.replaceChildren(...renderLogEntries(shown, page.locale()));
    }
    if (follow) list.scrollTop = list.scrollHeight;
    else if (place) {
      showPlace(list, place);
      place = readPlace(list) ?? place;
    }
  };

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
