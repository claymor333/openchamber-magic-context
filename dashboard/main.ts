// The dashboard page: a tab per view, the status line, and refreshing while the page is visible.
import { connectHost } from '@openchamber/sdk';
import { applyHostReady, mountTabs } from '@openchamber/sdk/ui';
import { localeFor, type Locale } from '../command-view.js';
import { parseDto, statusSchema } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { append, button, byteSize, clockTime, fill, node, useStyles } from './dom.js';
import { createResource, type Resource } from './resource.js';
import type { Page, View } from './view.js';
import { viewFactories } from './views.js';

const host = connectHost();
const root = document.querySelector<HTMLElement>('#root');
if (!root) throw new Error('Missing Magic Context page root');

let locale: Locale = 'en';
const get = (path: string, query: Record<string, string> = {}) => host.serviceRequest({ method: 'GET', path, query });

const status = createResource(() => get('/dashboard/status'), (body) => parseDto(statusSchema, body), () => renderStatus());

const page: Page = { get, locale: () => locale, render: () => renderActive(), load: (view) => loadView(view) };
const views = viewFactories.map((create) => create(page));
views.forEach((view) => useStyles(view.styles));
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
  active.leave?.();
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
