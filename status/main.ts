import { connectHost } from '@openchamber/sdk';
import { applyHostReady } from '@openchamber/sdk/ui';
import {
  commandLines, commandNotice, commandSummary, commandText, emptyCommandState, loadCommandState, localeFor, type Locale,
} from '../command-view.js';
import { createCardExtras } from '../card-extras.js';
import { cardContents, installCardStyles, updateCard, type CardSurface } from '../card-view.js';
import { loadReplies, newestReply } from '../reply-view.js';
import { parseDiagnosticsResponse, type CommandReplies, type DiagnosticsResponse } from '../shared.js';
import { mergeSnapshot } from '../snapshot-merge.js';
import { hasOldValues } from '../context-card.js';
import { readCheck } from '../read-check.js';
import { whenShown } from '../when-shown.js';
import { followTextSize, readDevice } from '../text-size.js';

const textSize = followTextSize(() => ({ ...readDevice(), sectionWidth: window.innerWidth }));
let fontSize: string | undefined;
const host = connectHost();
const root = document.querySelector<HTMLElement>('#root');
if (!root) throw new Error('Missing Magic Context status root');

// Old values are called old only when one more read, a short time later, does not make them current.
const cardCheck = readCheck(10_000, () => { cardTick(); }, () => render());
// Cost and repository are read with the card, each on its own.
const extras = createCardExtras(10_000, (path, id) => host.serviceRequest({ method: 'GET', path, query: { sessionId: id } }), () => render());
const commandCheck = readCheck(5_000, () => { commandTick(); }, () => render());

// A section that is not drawn, such as one behind a page, reads nothing until it is drawn again.
const commandTick = whenShown(() => { void refresh(); });
const replyTick = whenShown(() => { void refreshReplies(); });
const cardTick = whenShown(() => { void refreshCard(); });

let locale: Locale = 'en';
let sessionId: string | null = null;
let state = emptyCommandState(null);
let directory: string | null = null;
let snapshot: DiagnosticsResponse | null = null;
let readFailed = false;
let cardInFlight = false;
let replies: CommandReplies | null = null;
let repliesInFlight = false;
let latest: (ReturnType<typeof newestReply> & { id: string; longer: boolean }) | null = null;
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
const cardBox = node('div', 'mc-card mc-context');
const latestBox = node('div', 'mc-latest');
const commandBox = node('div', 'mc-commands');
const footer = node('div', 'mc-footer');
const open = node('button', 'mc-open');
open.setAttribute('type', 'button');
open.addEventListener('click', () => { void openPanel(); });
const failure = node('div', 'mc-error');
failure.setAttribute('role', 'alert');
installCardStyles();
root.replaceChildren(cardBox, latestBox, commandBox, footer);

// OpenChamber shows at most this much of a section and scrolls the rest.
const MAX_HEIGHT = 480;
let rows: Array<{ row: HTMLElement; request: boolean; empty: boolean }> = [];

/**
 * Fits the section into the height limit. It gives up, in this order and only as far as needed: the rows
 * that say that a command was asked for, the rows without a run, two of the four reply lines, and the other
 * rows from the bottom. The panel has all of them. The style clamps the reply text, so only the page knows
 * whether it was cut.
 */
const fit = (): void => {
  const markCut = (): void => {
    if (latest) latest.more.hidden = !latest.longer && !(latest.text.scrollHeight > latest.text.clientHeight + 1);
  };
  const leave = (row: HTMLElement) => (): void => {
    row.hidden = true;
    commandBox.hidden = Array.from(commandBox.children).every((child) => (child as HTMLElement).hidden);
  };
  const clamp = (lines: number) => (): void => {
    if (!latest) return;
    latest.text.style.webkitLineClamp = String(lines);
    markCut();
  };
  for (const { row } of rows) row.hidden = false;
  commandBox.hidden = false;
  latestBox.hidden = false;
  if (latest) latest.text.style.webkitLineClamp = '';
  markCut();
  const bottomUp = [...rows].reverse();
  const steps = [
    ...bottomUp.filter((line) => line.request).map((line) => leave(line.row)),
    ...bottomUp.filter((line) => line.empty).map((line) => leave(line.row)),
    clamp(3), clamp(2),
    ...bottomUp.filter((line) => !line.request && !line.empty).map((line) => leave(line.row)),
    // The card never gives up a row, so the reply does; "Open details" then shows it in the panel.
    clamp(1),
    () => {
      if (!latest) return;
      latestBox.hidden = true;
      latest.more.hidden = false;
    },
  ];
  for (const step of steps) {
    if (root.getBoundingClientRect().height <= MAX_HEIGHT) break;
    step();
  }
  void host.setHeight(Math.ceil(root.getBoundingClientRect().height))?.catch(() => {});
};

const render = (): void => {
  extras.show(sessionId, directory);
  // One failed read says nothing yet.
  const notice = commandNotice({ ...state, failed: commandCheck.due && (state.failed || commandCheck.overdue) }, locale);
  // The card shows the queued drops.
  const lines = commandLines(state, locale).filter((line) => line.label !== commandText(locale).drops);
  rows = lines.map((line) => {
    const row = node('div', 'mc-row');
    row.append(node('span', 'mc-label', line.label), node('span', `mc-value mc-${line.tone}`, line.value));
    return { row, request: line.request === true, empty: line.tone === 'muted' };
  });
  const children = rows.map((line) => line.row);
  if (notice) children.unshift(node('div', 'mc-note', notice));
  updateCard(cardBox, cardContents(sessionId, snapshot, readFailed || cardCheck.overdue, locale, cardCheck.due, extras.values(), openFromCard));
  const reply = sessionId ? replies?.replies[0] : undefined;
  const view = reply ? newestReply(reply, locale) : null;
  latest = view && reply ? { ...view, id: reply.id, longer: !view.more.hidden } : null;
  latestBox.replaceChildren(...(view ? [view.element] : []));
  commandBox.replaceChildren(...children);
  open.textContent = commandText(locale).openDetails;
  if (!sessionId) footer.replaceChildren();
  else if (!footer.contains(open)) footer.append(open);
  // A screen reader reads an alert again when its text is set or the element is inserted again.
  const failedText = commandText(locale).openFailed;
  if (failure.textContent !== failedText) failure.textContent = failedText;
  if (!sessionId || !openFailed) failure.remove();
  else if (!footer.contains(failure)) footer.append(failure);
  fit();
  void host.setStatusSummary?.(commandSummary(state, locale))?.catch(() => {});
};

/** Runs one of the openings of a row or of "Open details", and says when the host refuses it. */
const attempt = async (opening: () => Promise<unknown>): Promise<void> => {
  const requested = sessionId;
  let failed = false;
  try {
    await opening();
  } catch {
    failed = true;
  }
  // A phone unmounts this frame when it switches to the panel: that rejection is not a failure.
  if (closing || requested !== sessionId || failed === openFailed) return;
  openFailed = failed;
  render();
};

const openFromCard = (surface: CardSurface): void => { void attempt(() => host.openSurface(surface)); };

// The panel shows a reply that is cut here fully open. The time tells two presses apart.
const openPanel = (): Promise<void> => attempt(() => latest && !latest.more.hidden
  ? host.openSurface('plugin:magic-context-sidebar', { item: { kind: 'link', identifier: `reply-${latest.id}-${Date.now()}` } })
  : host.openSurface('plugin:magic-context-sidebar'));

const refresh = async (): Promise<void> => {
  if (!ready || inFlight || document.visibilityState !== 'visible') return;
  inFlight = true;
  commandCheck.started();
  const requested = sessionId;
  const next = await loadCommandState(state, requested, (id) => host.serviceRequest({ method: 'GET', path: '/commands', query: { sessionId: id } }));
  inFlight = false;
  if (requested !== sessionId) {
    void refresh();
    return;
  }
  state = next;
  if (next.failed) commandCheck.failed();
  else commandCheck.good();
  render();
};

const refreshCard = async (): Promise<void> => {
  if (!ready || !sessionId || document.visibilityState !== 'visible') return;
  extras.show(sessionId, directory);
  extras.read();
  if (cardInFlight) return;
  cardInFlight = true;
  cardCheck.started();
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
  if (readFailed || (snapshot && hasOldValues(snapshot, false))) cardCheck.failed();
  else cardCheck.good();
  render();
};

const refreshReplies = async (): Promise<void> => {
  if (!ready || repliesInFlight || !sessionId || document.visibilityState !== 'visible') return;
  repliesInFlight = true;
  const requested = sessionId;
  const next = await loadReplies(replies, requested, (id) => host.serviceRequest({ method: 'GET', path: '/replies', query: { sessionId: id } }));
  repliesInFlight = false;
  if (requested !== sessionId) {
    void refreshReplies();
    return;
  }
  replies = next;
  render();
};

const forgetCard = (): void => {
  snapshot = null;
  readFailed = false;
  cardCheck.reset();
};

const showSession = (next: string | null): void => {
  if (next !== sessionId) {
    sessionId = next;
    openFailed = false;
    state = emptyCommandState(next);
    commandCheck.reset();
    replies = null;
    forgetCard();
    render();
  }
  void refresh();
  void refreshReplies();
  void refreshCard();
};

host.onReady((context) => {
  applyHostReady(context, document.documentElement);
  fontSize = context.theme?.tokens.fontSize;
  textSize(fontSize, document.documentElement);
  locale = localeFor(context.locale);
  ready = true;
  if ((context.session?.id ?? null) !== sessionId || context.directory !== directory) {
    openFailed = false;
    forgetCard();
  }
  sessionId = context.session?.id ?? null;
  directory = context.directory;
  if (state.sessionId !== sessionId) {
    state = emptyCommandState(sessionId);
    commandCheck.reset();
  }
  replies = replies?.sessionId === sessionId ? replies : null;
  render();
  void refresh();
  void refreshReplies();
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

const timer = window.setInterval(() => { commandTick(); replyTick(); }, 5_000);
// The card reads more than the command results, so it reads less often.
const cardTimer = window.setInterval(() => { cardTick(); }, 10_000);
document.addEventListener('visibilitychange', () => { void refresh(); void refreshReplies(); void refreshCard(); });
// A turned screen can change the layout of Work Status.
window.addEventListener('resize', () => { textSize(fontSize, document.documentElement); fit(); });
window.addEventListener('pagehide', () => {
  closing = true;
  window.clearInterval(timer);
  window.clearInterval(cardTimer);
  host.dispose();
}, { once: true });
