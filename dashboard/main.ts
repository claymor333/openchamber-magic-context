// The dashboard page: its frame with a menu or tabs and a status bar, and refreshing while visible.
import { connectHost } from '@openchamber/sdk';
import { applyHostReady, mountTabs } from '@openchamber/sdk/ui';
import { localeFor, type Locale } from '../command-view.js';
import { parseDto, statusSchema } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { append, button, byteSize, clockTime, fill, node, replaceKeepingFocus, useStyles } from './dom.js';
import { createDrafts } from './drafts.js';
import { createEditing } from './editing.js';
import { icon } from './icons.js';
import { createRequestQueue } from './request-queue.js';
import { createResource, type Resource } from './resource.js';
import { frameStyles } from './styles-frame.js';
import { sharedStyles } from './styles-shared.js';
import type { Page, View } from './view.js';
import { viewFactories, viewIcons } from './views.js';

const host = connectHost();
const root = document.querySelector<HTMLElement>('#root');
if (!root) throw new Error('Missing Magic Context page root');

let locale: Locale = 'en';
const queue = createRequestQueue(
  (path, query) => host.serviceRequest({ method: 'GET', path, query }),
  (path, body) => host.serviceRequest({ method: 'POST', path, body }),
);
const get = queue.get;
const editing = createEditing({ get, post: queue.post, onChange: () => renderActive() });
const drafts = createDrafts((dirty) => host.reportPageDirty({ dirty, ...(dirty ? { reason: copy[locale].unsavedReason } : {}) }));

const status = createResource(() => get('/dashboard/status'), (body) => parseDto(statusSchema, body), () => renderStatus());

/** Whether the host can show its model picker. */
let hasPicker = false;
const pick = async (current: string): Promise<string | null> => {
  const [providerID = '', ...rest] = current.split('/');
  const modelID = rest.join('/');
  const model = await host.pickModel(providerID && modelID ? { current: { providerID, modelID } } : {});
  return model ? `${model.providerID}/${model.modelID}` : null;
};
const page: Page = { picker: () => hasPicker ? pick : null, get, storage: host.storage, locale: () => locale, openUrl: (url) => void host.openUrl(url).catch(() => undefined), render: () => renderActive(), load: (view) => loadView(view), editing, drafts };
const views = viewFactories.map((create) => create(page));
[sharedStyles, frameStyles, ...views.map((view) => view.styles)].forEach((styles) => useStyles(styles));
let active = views[0]!;
let loadedAt = 0;
let timer = 0;

const nav = node('nav', 'mc-nav');
const tabsRoot = node('div', 'mc-tabs');
const statusLine = node('div', 'mc-statusline');
const notice = node('div', 'mc-notice');
notice.setAttribute('role', 'status');
const refresh = button('mc-button', '', 'refresh', () => { void load(); });
const content = node('main', 'mc-content');
// A wide page shows the menu at the left and the status bar at the bottom. A narrow one shows the tabs.
const top = append(node('div', 'mc-top'), tabsRoot);
const info = append(node('div', 'mc-info'), statusLine, notice, refresh);
let tabs: ReturnType<typeof mountTabs> | null = null;
// The SDK reports another tab only. A new selection of the current one opens the view again, as the menu does.
// It listens on the way down, while the marks still say which tab was current before the tap.
tabsRoot.addEventListener('click', (event) => {
  const current = () => tabsRoot.querySelector<HTMLElement>('[aria-selected="true"]');
  const tab = current();
  if (!tab?.contains(event.target as Node)) return;
  const focused = tab.contains(document.activeElement);
  open(active.id);
  // The tabs were drawn again.
  if (focused) current()?.focus();
}, true);

const menuItem = (view: View): HTMLElement => {
  const item = button('mc-nav-item', '', `nav-${view.id}`, () => open(view.id));
  if (view === active) item.setAttribute('aria-current', 'page');
  const mark = viewIcons[view.id];
  return append(item, append(node('span', 'mc-nav-icon'), mark ? icon(mark, 17) : null), node('span', 'mc-nav-label', view.label()));
};

const renderMenu = (): void => {
  const t = copy[locale];
  refresh.textContent = t.refresh;
  nav.setAttribute('aria-label', t.views);
  replaceKeepingFocus(nav, ...views.map(menuItem));
  const items = views.map((view) => ({ id: view.id, label: view.label() }));
  if (tabs) tabs.update({ items, activeId: active.id });
  else tabs = mountTabs(tabsRoot, { items, activeId: active.id, onChange: (id) => open(id) });
};

const renderStatus = (): void => {
  const t = copy[locale];
  const data = status.data;
  const missing = status.failure === 'missing';
  const number = (value: number | null) => value === null ? '—' : new Intl.NumberFormat(locale).format(value);
  const item = (...parts: Array<HTMLElement | null>): HTMLElement => append(node('span', 'mc-status-item'), ...parts);
  const color = missing || (status.failure && !data) ? 'red' : data ? 'green' : 'amber';
  statusLine.replaceChildren(item(
    node('span', `mc-dot ${color}`),
    icon('database', 13),
    node('span', '', missing ? t.statusNotFound : data || status.failure ? t.statusDatabase : t.loading),
    data && !missing ? node('span', 'mc-status-value', byteSize(data.databaseBytes, locale)) : null,
  ));
  if (data && !missing) {
    const counts = [[data.counts.memories, t.countMemories], [data.counts.compartments, t.countCompartments],
      [data.counts.facts, t.countFacts], [data.counts.notes, t.countNotes]] as const;
    statusLine.append(...counts.map(([value, label]) => item(node('span', 'mc-status-value', number(value)), node('span', '', label))));
  }
  if (status.failure && !missing) statusLine.append(node('span', 'mc-warn', status.readAt ? fill(t.stale, { time: clockTime(status.readAt, locale) }) : t.unavailable));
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

// The field in which an input method composes. A drawing that moves a field ends the composition.
// A search box (`data-live`) stays in place, and its results need the drawing.
let composing: HTMLElement | null = null;
let drawWaits = false;
document.addEventListener('compositionstart', (event) => { composing = event.target as HTMLElement; });
document.addEventListener('compositionend', () => {
  composing = null;
  if (drawWaits) queueMicrotask(renderActive);
});

const renderActive = (): void => {
  drawWaits = composing !== null && composing === document.activeElement && composing.getAttribute('data-live') === null;
  if (drawWaits) return;
  const { text, warn } = noticeFor(active.resources());
  if (notice.textContent !== text) notice.textContent = text;
  notice.className = warn ? 'mc-notice mc-warn' : 'mc-notice';
  content.setAttribute('aria-busy', String(active.resources().some((resource) => resource.loading && !resource.data)));
  active.render();
};

/** `returning` is for a user who comes back to the view: a list in pages, and a paused view, keep what they show. */
const loadView = async (view: View, returning = false): Promise<void> => {
  loadedAt = Date.now();
  const keep = returning && view.paused?.();
  await Promise.all(view.resources().filter((resource) => !resource.data || !(keep || (returning && resource.paged))).map((resource) => resource.reload()));
};

const load = async (returning = false): Promise<void> => {
  if (document.visibilityState !== 'visible') return;
  await Promise.all([status.reload(), loadView(active, returning)]);
};

const open = (id: string): void => {
  const next = views.find((view) => view.id === id) ?? active;
  active.leave?.();
  // The current view chosen again still waits for its reads. What it no longer shows is not wanted anyway.
  if (next !== active) queue.leaveView();
  // The field of a view that is left may never hear that its composition ended.
  composing = null;
  active = next;
  content.replaceChildren(active.element);
  document.documentElement.setAttribute('data-view', active.id);
  renderMenu();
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
  hasPicker = !!context.features?.modelPicker;
  applyHostReady(context, document.documentElement);
  // The Cache view has the dashboard's own dark and light colours.
  document.documentElement.setAttribute('data-theme', context.theme.mode);
  const next = localeFor(context.locale);
  const localeChanged = next !== locale;
  locale = next;
  document.documentElement.lang = next;
  if (initialized) {
    if (localeChanged) {
      renderMenu();
      renderStatus();
      renderActive();
    }
    return;
  }
  initialized = true;
  root.replaceChildren(nav, top, content, info);
  renderStatus();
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
