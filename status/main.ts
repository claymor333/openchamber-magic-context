import { connectHost } from '@openchamber/sdk';
import { applyHostReady } from '@openchamber/sdk/ui';
import {
  commandLines, commandNotice, commandSummary, commandText, emptyCommandState, loadCommandState, localeFor, type Locale,
} from '../command-view.js';

const host = connectHost();
const root = document.querySelector<HTMLElement>('#root');
if (!root) throw new Error('Missing Magic Context status root');

let locale: Locale = 'en';
let sessionId: string | null = null;
let state = emptyCommandState(null);
let inFlight = false;
let ready = false;
let openFailed = false;
let closing = false;

const node = (tag: 'div' | 'span' | 'button', className: string, text = ''): HTMLElement => {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
};

const render = (): void => {
  const notice = commandNotice(state, locale);
  const children = commandLines(state, locale).map((line) => {
    const row = node('div', 'mc-row');
    row.append(node('span', 'mc-label', line.label), node('span', `mc-value mc-${line.tone}`, line.value));
    return row;
  });
  if (notice) children.unshift(node('div', 'mc-note', notice));
  if (sessionId) {
    const open = node('button', 'mc-open', commandText(locale).openDetails);
    open.setAttribute('type', 'button');
    open.addEventListener('click', () => { void openPanel(); });
    children.push(open);
    if (openFailed) {
      const failure = node('div', 'mc-error', commandText(locale).openFailed);
      failure.setAttribute('role', 'alert');
      children.push(failure);
    }
  }
  root.replaceChildren(...children);
  void host.setHeight(Math.ceil(root.getBoundingClientRect().height))?.catch(() => {});
  void host.setStatusSummary?.(commandSummary(state, locale))?.catch(() => {});
};

const openPanel = async (): Promise<void> => {
  const requested = sessionId;
  let failed = false;
  try {
    await host.openSurface('plugin:magic-context-sidebar');
  } catch {
    failed = true;
  }
  // A phone unmounts this frame when it switches to the panel: that rejection is not a failure.
  if (closing || requested !== sessionId || failed === openFailed) return;
  openFailed = failed;
  render();
};

const refresh = async (): Promise<void> => {
  if (!ready || inFlight || document.visibilityState !== 'visible') return;
  inFlight = true;
  const requested = sessionId;
  const next = await loadCommandState(state, requested, (id) => host.serviceRequest({ method: 'GET', path: '/commands', query: { sessionId: id } }));
  inFlight = false;
  if (requested !== sessionId) {
    void refresh();
    return;
  }
  state = next;
  render();
};

const showSession = (next: string | null): void => {
  if (next !== sessionId) {
    sessionId = next;
    openFailed = false;
    state = emptyCommandState(next);
    render();
  }
  void refresh();
};

host.onReady((context) => {
  applyHostReady(context, document.documentElement);
  locale = localeFor(context.locale);
  ready = true;
  if ((context.session?.id ?? null) !== sessionId) openFailed = false;
  sessionId = context.session?.id ?? null;
  state = state.sessionId === sessionId ? state : emptyCommandState(sessionId);
  render();
  void refresh();
});

host.onSession((session) => { showSession(session?.id ?? null); });

const timer = window.setInterval(() => { void refresh(); }, 5_000);
document.addEventListener('visibilitychange', () => { void refresh(); });
window.addEventListener('pagehide', () => {
  closing = true;
  window.clearInterval(timer);
  host.dispose();
}, { once: true });
