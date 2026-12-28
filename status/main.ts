import { connectHost } from '@openchamber/sdk';
import { applyHostReady } from '@openchamber/sdk/ui';
import {
  commandLines, commandNotice, commandSummary, commandText, emptyCommandState, loadCommandState, localeFor, type Locale,
} from '../command-view.js';
import { cardText } from '../card-copy.js';
import { contextCard } from '../context-card.js';
import { parseDiagnosticsResponse, type DiagnosticsResponse } from '../shared.js';
import { mergeSnapshot } from '../snapshot-merge.js';
import { cardElements } from './card.js';

const host = connectHost();
const root = document.querySelector<HTMLElement>('#root');
if (!root) throw new Error('Missing Magic Context status root');

let locale: Locale = 'en';
let sessionId: string | null = null;
let state = emptyCommandState(null);
let directory: string | null = null;
let snapshot: DiagnosticsResponse | null = null;
let readFailed = false;
let cardInFlight = false;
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

// The parts stay in the page and only their content changes, so that "Open details" keeps the focus.
const cardBox = node('div', 'mc-card');
const commandBox = node('div', 'mc-commands');
const footer = node('div', 'mc-footer');
const open = node('button', 'mc-open');
open.setAttribute('type', 'button');
open.addEventListener('click', () => { void openPanel(); });
const failure = node('div', 'mc-error');
failure.setAttribute('role', 'alert');
root.replaceChildren(cardBox, commandBox, footer);

const cardChildren = (): HTMLElement[] => {
  if (!sessionId) return [];
  const card = contextCard(snapshot, readFailed);
  if (card) return cardElements(card, locale);
  return [node('div', 'mc-note', snapshot || readFailed ? cardText(locale).unavailable : cardText(locale).loading)];
};

const fit = (): void => {
  void host.setHeight(Math.ceil(root.getBoundingClientRect().height))?.catch(() => {});
};

const render = (): void => {
  const notice = commandNotice(state, locale);
  const children = commandLines(state, locale).map((line) => {
    const row = node('div', 'mc-row');
    row.append(node('span', 'mc-label', line.label), node('span', `mc-value mc-${line.tone}`, line.value));
    return row;
  });
  if (notice) children.unshift(node('div', 'mc-note', notice));
  cardBox.replaceChildren(...cardChildren());
  commandBox.replaceChildren(...children);
  open.textContent = commandText(locale).openDetails;
  failure.textContent = commandText(locale).openFailed;
  if (!sessionId) footer.replaceChildren();
  else if (!footer.contains(open)) footer.append(open);
  if (sessionId && openFailed) footer.append(failure);
  else failure.remove();
  fit();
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

const refreshCard = async (): Promise<void> => {
  if (!ready || cardInFlight || !sessionId || document.visibilityState !== 'visible') return;
  cardInFlight = true;
  const requested = { sessionId, directory };
  let next: DiagnosticsResponse | null = null;
  try {
    const result = await host.serviceRequest({ method: 'GET', path: '/snapshot', query: { sessionId, ...(directory ? { directory } : {}) } });
    if (result.status >= 200 && result.status < 300) next = parseDiagnosticsResponse(result.body);
  } catch {
    // Counted as a failed read below.
  }
  cardInFlight = false;
  // A late answer belongs to a session or a directory that is no longer open.
  if (requested.sessionId !== sessionId || requested.directory !== directory) {
    void refreshCard();
    return;
  }
  readFailed = next?.sessionId !== requested.sessionId;
  if (next && !readFailed) snapshot = mergeSnapshot(snapshot, next);
  render();
};

const forgetCard = (): void => {
  snapshot = null;
  readFailed = false;
};

const showSession = (next: string | null): void => {
  if (next !== sessionId) {
    sessionId = next;
    openFailed = false;
    state = emptyCommandState(next);
    forgetCard();
    render();
  }
  void refresh();
  void refreshCard();
};

host.onReady((context) => {
  applyHostReady(context, document.documentElement);
  locale = localeFor(context.locale);
  ready = true;
  if ((context.session?.id ?? null) !== sessionId || context.directory !== directory) {
    openFailed = false;
    forgetCard();
  }
  sessionId = context.session?.id ?? null;
  directory = context.directory;
  state = state.sessionId === sessionId ? state : emptyCommandState(sessionId);
  render();
  void refresh();
  void refreshCard();
});

host.onSession((session) => { showSession(session?.id ?? null); });
host.onDirectory((next) => {
  if (next === directory) return;
  directory = next;
  forgetCard();
  render();
  void refreshCard();
});

const timer = window.setInterval(() => { void refresh(); }, 5_000);
// The card reads more than the command results, so it reads less often.
const cardTimer = window.setInterval(() => { void refreshCard(); }, 10_000);
document.addEventListener('visibilitychange', () => { void refresh(); void refreshCard(); });
window.addEventListener('resize', fit);
window.addEventListener('pagehide', () => {
  closing = true;
  window.clearInterval(timer);
  window.clearInterval(cardTimer);
  host.dispose();
}, { once: true });
