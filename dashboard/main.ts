// The dashboard page: a tab per view, the status line, and refreshing while the page is visible.
import { connectHost } from '@openchamber/sdk';
import { applyHostReady, mountTabs } from '@openchamber/sdk/ui';
import { localeFor, type Locale } from '../command-view.js';
import { cacheEventsSchema, cacheSessionsSchema, configSchema, projectConfigSchema, type ConfigOverview, type ProjectConfig, logsSchema, type Logs, directivesSchema, parseDto, projectsSchema, statusSchema, type CacheEvent, type CacheEvents, type CacheSessions, type Directives, type Projects } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { append, button, byteSize, clockTime, fill, node, replaceKeepingFocus } from './dom.js';
import { createResource, type Resource } from './resource.js';
import { renderConfigFile, renderConfigProjects } from './view-config.js';
import { renderCacheCards, renderCacheToolbar, renderChart, renderTurns, type CacheHarness, type ChartSession } from './view-cache.js';
import { cardsFitting } from './cache-format.js';
import { eventsDue, pollInterval } from './cache-poll.js';
import { renderDirectives, type DirectiveFilter } from './view-directives.js';
import { filterLogs, logCaption, mergeLogs, readPlace, renderLogEntries, showPlace, type LogFilter, type Place } from './view-logs.js';
import { renderProjects } from './view-projects.js';
import type { View } from './view.js';

const host = connectHost();
const root = document.querySelector<HTMLElement>('#root');
if (!root) throw new Error('Missing Magic Context page root');

let locale: Locale = 'en';
const get = (path: string, query: Record<string, string> = {}) => host.serviceRequest({ method: 'GET', path, query });

const status = createResource(() => get('/dashboard/status'), (body) => parseDto(statusSchema, body), () => renderStatus());

const projectsView = (): View => {
  const element = node('div', 'mc-view');
  // The search box stays in place, so typing keeps the focus and the caret.
  const search = node('input', 'mc-input') as HTMLInputElement;
  search.type = 'search';
  const results = node('div', 'mc-view');
  const resource = createResource(() => get('/dashboard/projects'), (body) => parseDto(projectsSchema, body), () => renderActive());
  const render = (): void => {
    search.placeholder = copy[locale].searchProjects;
    search.setAttribute('aria-label', copy[locale].searchProjects);
    search.hidden = !resource.data;
    if (resource.data) renderProjects(results, resource.data as Projects, search.value, locale);
  };
  search.addEventListener('input', render);
  element.append(search, results);
  return { id: 'projects', label: () => copy[locale].tabProjects, element, resources: () => [resource], refreshMs: null, render };
};

const cacheView = (): View => {
  let selected = '';
  // The selected card stays named when newer sessions push it out of the list.
  let shown: ChartSession = { id: '', title: '', harness: 'opencode2' };
  let expanded = new Set<string>();
  let step = '';
  let limit = 200;
  let harness: CacheHarness = '';
  // The dashboard lists unmanaged sessions of other tools only. Every OpenCode session is managed.
  let unmanaged = false;
  let subagents = false;
  let paused = false;
  // After a filter change, the selection moves when the new list no longer holds it.
  let refiltered = false;
  let fits = 0;
  const drawn = new Map<HTMLElement, string>();
  const element = node('div', 'mcd');
  const toolbar = node('div');
  const cards = node('div');
  const chart = node('div');
  const turns = node('div', 'scroll-area');
  turns.setAttribute('data-scroll', 'turns');
  element.append(toolbar, cards, chart, turns);

  const sessions = createResource(
    () => get('/dashboard/cache/sessions', { limit: String(limit), ...subagents ? { subagents: '1' } : {}, ...harness ? { harness } : {} }),
    (body) => parseDto(cacheSessionsSchema, body),
    () => onSessions(),
  );
  const events = createResource(
    () => get('/dashboard/cache/events', { session: selected, limit: String(limit) }),
    (body) => parseDto(cacheEventsSchema, body),
    () => renderActive(),
  );

  const select = (sessionId: string): void => {
    if (sessionId === selected) return;
    selected = sessionId;
    expanded = new Set();
    step = '';
    events.reset();
    renderActive();
    if (selected) void events.reload();
  };
  const onSessions = (): void => {
    const list = (sessions.data as CacheSessions | null)?.sessions;
    if (list && !sessions.loading) {
      const top = (list.find((card) => !card.subagent) ?? list[0])?.id ?? '';
      const gone = refiltered && !list.some((card) => card.id === selected);
      refiltered = false;
      // With no session to select, the view still has to say what the read found.
      if ((!selected || gone) && top !== selected) return select(top);
    }
    renderActive();
  };
  const refilter = (): void => {
    refiltered = true;
    sessions.reset();
    renderActive();
    void sessions.reload();
  };

  const handlers = {
    limit: (next: number) => {
      limit = next;
      sessions.reset();
      events.reset();
      renderActive();
      void loadView(view);
    },
    harness: (next: CacheHarness) => { harness = next; refilter(); },
    unmanaged: () => { unmanaged = !unmanaged; renderActive(); },
    subagents: () => { subagents = !subagents; refilter(); },
    pause: () => {
      paused = !paused;
      renderActive();
    },
  };

  const show = (event: CacheEvent): void => {
    step = event.id;
    expanded = new Set(expanded).add(event.turn);
    renderActive();
    const target = turns.querySelector<HTMLElement>(`[data-step="${CSS.escape(event.id)}"]`)
      ?? turns.querySelector<HTMLElement>(`[data-turn="${CSS.escape(event.turn)}"]`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const toggle = (turn: string): void => {
    expanded = new Set(expanded);
    if (!expanded.delete(turn)) expanded.add(turn);
    renderActive();
  };

  /**
   * Redraws a part only when what it shows changed, so that a read each second does not close a
   * menu or a tooltip. Sideways scrolling is kept, and a timeline at its newest end stays there.
   */
  const redraw = (part: HTMLElement, signature: unknown, child: () => HTMLElement): void => {
    const next = JSON.stringify([locale, signature]);
    if (drawn.get(part) === next) return;
    drawn.set(part, next);
    const before = part.querySelector<HTMLElement>('[data-scroll]');
    const left = before && before.scrollLeft + before.clientWidth < before.scrollWidth - 2 ? before.scrollLeft : null;
    replaceKeepingFocus(part, child());
    const after = part.querySelector<HTMLElement>('[data-scroll]');
    if (after) after.scrollLeft = left ?? (after.getAttribute('data-scroll') === 'timeline' ? after.scrollWidth : 0);
  };

  const render = (): void => {
    const list = (sessions.data as CacheSessions | null)?.sessions;
    const loaded = (events.data as CacheEvents | null)?.events;
    const card = list?.find((candidate) => candidate.id === selected);
    if (card) shown = { id: card.id, title: card.title, harness: card.harness };
    else if (shown.id !== selected) shown = { ...shown, id: selected, title: '' };
    const state = { limit, harness, unmanaged, subagents, paused };
    redraw(toolbar, state, () => renderCacheToolbar(state, locale, handlers));
    const count = cardsFitting(fits);
    redraw(cards, [list, selected, count], () => renderCacheCards(list?.slice(0, count) ?? [], selected, locale, select));
    redraw(chart, [shown, loaded, step], () => renderChart(shown, loaded ?? [], step, locale, show));
    // "No cache events" is a claim about a read, so it waits for one. The notice reports a failed read.
    const table = loaded || (list && !selected) ? 'read' : (selected ? events : sessions).failure ? 'failed' : 'reading';
    redraw(turns, [loaded, [...expanded], step, table], () => {
      if (table === 'read') return renderTurns(loaded ?? [], { expanded, step }, locale, toggle);
      return node('div', table === 'reading' ? 'empty-state' : '', table === 'reading' ? copy[locale].loadingEvents : '');
    });
  };

  new ResizeObserver(([entry]) => {
    const width = Math.round(entry!.contentRect.width);
    if (width === fits || !width) return;
    fits = width;
    renderActive();
  }).observe(cards);

  /** Events are read again only when the selected session moved, as the dashboard does. */
  let seen = '';
  const poll = async (): Promise<void> => {
    await sessions.reload();
    if (!selected) return;
    const card = (sessions.data as CacheSessions | null)?.sessions.find((candidate) => candidate.id === selected);
    const activity = card ? `${selected} ${limit} ${card.lastActivity}` : '';
    const sinceRead = Date.now() - (events.readAt?.getTime() ?? 0);
    if (!eventsDue({ loading: events.loading, hasData: Boolean(events.data), activity, seen, sinceRead })) return;
    await events.reload();
    if (!events.failure) seen = activity;
  };

  const view: View = {
    id: 'cache',
    label: () => copy[locale].tabCache,
    element,
    resources: () => selected ? [sessions, events] : [sessions],
    get refreshMs() { return pollInterval(document.hasFocus()); },
    paused: () => paused,
    poll,
    render,
  };
  return view;
};

const configView = (): View => {
  let target: 'user' | 'projects' = 'user';
  let selected = '';
  let drawn = '';
  const element = node('div', 'mc-view');
  const content = node('div', 'mc-view');
  const overview = createResource(() => get('/dashboard/config'), (body) => parseDto(configSchema, body), () => renderActive());
  const project = createResource(
    () => get('/dashboard/config/project', { id: selected }),
    (body) => parseDto(projectConfigSchema, body),
    () => renderActive(),
  );

  const choose = (next: 'user' | 'projects') => {
    target = next;
    renderActive();
  };
  const userChoice = button('mc-choice', '', 'config-user', () => choose('user'));
  const projectsChoice = button('mc-choice', '', 'config-projects', () => choose('projects'));
  element.append(append(node('div', 'mc-choices'), userChoice, projectsChoice), content);

  const select = (id: string): void => {
    if (id === selected) return;
    selected = id;
    project.reset();
    renderActive();
    void project.reload();
  };

  const render = (): void => {
    const t = copy[locale];
    userChoice.textContent = t.configUser;
    projectsChoice.textContent = t.configProjects;
    userChoice.setAttribute('aria-pressed', String(target === 'user'));
    projectsChoice.setAttribute('aria-pressed', String(target === 'projects'));
    const data = overview.data as ConfigOverview | null;
    const file = (project.data as ProjectConfig | null)?.file;
    // Redrawn only on a change, so that an open description stays open.
    const signature = JSON.stringify([locale, target, selected, data && { ...data, observedAt: '' }, file ?? null]);
    if (signature === drawn) return;
    drawn = signature;
    if (!data) return replaceKeepingFocus(content);
    if (target === 'user') return replaceKeepingFocus(content, renderConfigFile(data.user, locale));
    replaceKeepingFocus(content, renderConfigProjects(data, selected, locale, select), ...selected && file ? [renderConfigFile(file, locale)] : []);
  };

  return {
    id: 'config',
    label: () => copy[locale].tabConfig,
    element,
    resources: () => target === 'projects' && selected ? [overview, project] : [overview],
    refreshMs: null,
    render,
  };
};

const directivesView = (): View => {
  let filter: DirectiveFilter = 'all';
  const element = node('div', 'mc-view');
  const resource = createResource(() => get('/dashboard/directives'), (body) => parseDto(directivesSchema, body), () => renderActive());
  const render = (): void => {
    if (!resource.data) return element.replaceChildren();
    renderDirectives(element, resource.data as Directives, filter, locale, (next) => {
      filter = next;
      render();
    });
  };
  return { id: 'directives', label: () => copy[locale].tabDirectives, element, resources: () => [resource], refreshMs: null, render };
};

const logsView = (): View => {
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
    renderActive();
    if (!paused) void loadView(view);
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
      return get('/dashboard/logs', cursor ? { cursor } : {});
    },
    (body) => {
      const next = parseDto(logsSchema, body);
      return next && mergeLogs(resource.data, next);
    },
    () => renderActive(),
  );

  search.addEventListener('input', () => { filter.search = search.value; renderActive(); });
  sessionSelect.addEventListener('change', () => { filter.session = sessionSelect.value; renderActive(); });
  componentSelect.addEventListener('change', () => { filter.component = componentSelect.value; renderActive(); });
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
    const t = copy[locale];
    const data = resource.data;
    search.placeholder = t.searchLogs;
    search.setAttribute('aria-label', t.searchLogs);
    pause.textContent = paused ? t.resume : t.pause;
    pause.setAttribute('aria-pressed', String(paused));
    const entries = data?.entries ?? [];
    options(sessionSelect, t.allSessions, entries.flatMap((entry) => entry.session ?? []), filter.session);
    options(componentSelect, t.allComponents, entries.map((entry) => entry.component), filter.component);
    const shown = filterLogs(entries, filter);
    caption.textContent = data ? `${logCaption(shown.length, entries.length, locale)} · ${data.path}` : '';
    skipped.textContent = t.logSkipped;
    skipped.hidden = !data?.skipped;
    list.hidden = !data;
    const signature = JSON.stringify([locale, shown.map((entry) => [entry.id, entry.text.length])]);
    if (signature !== drawn) {
      drawn = signature;
      list.replaceChildren(...renderLogEntries(shown, locale));
    }
    if (follow) list.scrollTop = list.scrollHeight;
    else if (place) {
      showPlace(list, place);
      place = readPlace(list) ?? place;
    }
  };

  const view: View = {
    id: 'logs',
    label: () => copy[locale].tabLogs,
    element,
    resources: () => [resource],
    refreshMs: 3_000,
    paused: () => paused,
    render,
  };
  return view;
};

const views: View[] = [projectsView(), cacheView(), directivesView(), configView(), logsView()];
let active = views[0]!;
let loadedAt = 0;
let timer = 0;

const header = node('header', 'mc-header');
const tabsRoot = node('div', 'mc-tabs');
const statusLine = node('div', 'mc-statusline');
const notice = node('div', 'mc-notice');
notice.setAttribute('role', 'status');
const content = node('main', 'mc-content');
// The Cache view puts these on one line each, to leave its room to the dashboard layout.
const top = append(node('div', 'mc-top'), header, tabsRoot);
const info = append(node('div', 'mc-info'), statusLine, notice);
let tabs: ReturnType<typeof mountTabs> | null = null;

const renderHeader = (): void => {
  const t = copy[locale];
  header.replaceChildren(
    append(node('div'), node('h1', 'mc-title', 'Magic Context'), node('div', 'mc-muted', t.subtitle)),
    button('mc-button', t.refresh, 'refresh', () => { void load(); }),
  );
  const items = views.map((view) => ({ id: view.id, label: view.label() }));
  if (tabs) tabs.update({ items, activeId: active.id });
  else tabs = mountTabs(tabsRoot, { items, activeId: active.id, onChange: (id) => open(id) });
};

const renderStatus = (): void => {
  const t = copy[locale];
  const data = status.data;
  const number = (value: number | null) => value === null ? '—' : new Intl.NumberFormat(locale).format(value);
  statusLine.replaceChildren(...data ? [
    node('span', '', fill(t.statusSize, { size: byteSize(data.databaseBytes, locale) })),
    node('span', '', fill(t.statusCounts, {
      memories: number(data.counts.memories), compartments: number(data.counts.compartments),
      facts: number(data.counts.facts), notes: number(data.counts.notes),
    })),
  ] : []);
  if (status.failure) statusLine.append(node('span', 'mc-warn', status.readAt ? fill(t.stale, { time: clockTime(status.readAt, locale) }) : t.unavailable));
};

/** When the data was read, or that it is old or unavailable. */
const noticeFor = (resources: Resource<{ state: string }>[]): { text: string; warn: boolean } => {
  const t = copy[locale];
  const failed = resources.find((resource) => resource.failure);
  if (failed) {
    const reason = failed.failure === 'missing' ? t.missing : failed.failure === 'unsupported' ? t.unsupported : t.unavailable;
    return { text: failed.readAt ? `${fill(t.stale, { time: clockTime(failed.readAt, locale) })} ${reason}` : reason, warn: true };
  }
  const readAt = resources[0]?.readAt;
  return { text: readAt ? fill(t.readAt, { time: clockTime(readAt, locale) }) : t.loading, warn: false };
};

const renderActive = (): void => {
  const { text, warn } = noticeFor(active.resources());
  if (notice.textContent !== text) notice.textContent = text;
  notice.className = warn ? 'mc-notice mc-warn' : 'mc-notice';
  content.setAttribute('aria-busy', String(active.resources().some((resource) => resource.loading && !resource.data)));
  active.render();
};

/** `returning` is for a user who comes back to the view: a paused one then keeps what it shows. */
const loadView = async (view: View, returning = false): Promise<void> => {
  loadedAt = Date.now();
  const keep = returning && view.paused?.();
  await Promise.all(view.resources().filter((resource) => !keep || !resource.data).map((resource) => resource.reload()));
};

const load = async (returning = false): Promise<void> => {
  if (document.visibilityState !== 'visible') return;
  await Promise.all([status.reload(), loadView(active, returning)]);
};

const open = (id: string): void => {
  active = views.find((view) => view.id === id) ?? active;
  content.replaceChildren(active.element);
  document.documentElement.setAttribute('data-view', active.id);
  renderHeader();
  renderActive();
  void load(true);
};

const stop = (): void => {
  window.clearInterval(timer);
  timer = 0;
};

const start = (): void => {
  stop();
  if (document.visibilityState !== 'visible') return;
  timer = window.setInterval(() => {
    if (!active.refreshMs || Date.now() - loadedAt < active.refreshMs || active.paused?.()) return;
    if (!active.poll) return void loadView(active);
    loadedAt = Date.now();
    void active.poll();
  }, 500);
};

let initialized = false;
host.onReady((context) => {
  applyHostReady(context, document.documentElement);
  // The Cache view has the dashboard's own dark and light colours.
  document.documentElement.setAttribute('data-theme', context.theme.mode);
  const next = localeFor(context.locale);
  const localeChanged = next !== locale;
  locale = next;
  document.documentElement.lang = next;
  if (initialized) {
    if (localeChanged) {
      renderHeader();
      renderStatus();
      renderActive();
    }
    return;
  }
  initialized = true;
  root.replaceChildren(top, info, content);
  open(active.id);
  start();
});

document.addEventListener('visibilitychange', () => {
  if (!initialized) return;
  if (document.visibilityState !== 'visible') return stop();
  void load(true);
  start();
});

window.addEventListener('pagehide', () => {
  stop();
  host.dispose();
}, { once: true });
