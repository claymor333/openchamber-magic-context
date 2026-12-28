// The Magic Context card of the Work Status section and the panel: its elements and its styles. Every value comes from the card model.
import type { CardExtras } from './card-extras.js';
import { cardText, countText } from './card-copy.js';
import type { Locale } from './command-view.js';
import { contextCard, type CardModel, type CardPartId } from './context-card.js';
import type { DiagnosticsResponse } from './shared.js';

const node = (className: string, text = '', ...children: Node[]): HTMLElement => {
  const element = document.createElement('div');
  element.className = className;
  element.textContent = text;
  element.append(...children);
  return element;
};

const ICONS = {
  context: ['M12 3a9 9 0 1 1 0 18a9 9 0 0 1 0-18', '4.2 2.9'],
  history: ['M3.5 12a8.5 8.5 0 1 0 2.6-6.1M5.5 2.5v4h4M12 7.5V12l3 2', ''],
  dreamer: ['M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z', ''],
  project: ['M3 6.5a1.5 1.5 0 0 1 1.5-1.5h4.6l2 2.2h8.4a1.5 1.5 0 0 1 1.5 1.5v9.3a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18z', ''],
  branch: ['M6 4v16M18 8.5c0 5-6 4.5-12 8.5M18 4.5a2 2 0 1 1 0 4a2 2 0 0 1 0-4', ''],
  changes: ['M13 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V9zM13 3v6h6M9.5 14.5h5M12 12v5', ''],
} as const;

const icon = (name: keyof typeof ICONS): Element => {
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  for (const [key, value] of Object.entries({ class: 'mc-icon', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) {
    svg.setAttribute(key, value);
  }
  const path = document.createElementNS(namespace, 'path');
  path.setAttribute('d', ICONS[name][0]);
  if (ICONS[name][1]) path.setAttribute('stroke-dasharray', ICONS[name][1]);
  svg.append(path);
  return svg;
};

const tokenText = (tokens: number | null, locale: Locale): string =>
  tokens === null ? '—' : new Intl.NumberFormat(locale, { notation: 'compact' }).format(tokens);

const percentText = (percent: number, locale: Locale): string =>
  new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(percent / 100);

const timeText = (value: string, locale: Locale): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const day: Intl.DateTimeFormatOptions = date.toDateString() === new Date().toDateString() ? {} : { month: 'short', day: 'numeric' };
  return new Intl.DateTimeFormat(locale, { ...day, hour: '2-digit', minute: '2-digit' }).format(date);
};

export const agoText = (at: number, locale: Locale, now = Date.now()): string => {
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'narrow' });
  const seconds = Math.max(0, Math.floor((now - at) / 1_000));
  if (seconds < 60) return format.format(0, 'second');
  if (seconds < 3_600) return format.format(-Math.floor(seconds / 60), 'minute');
  if (seconds < 172_800) return format.format(-Math.floor(seconds / 3_600), 'hour');
  return format.format(-Math.floor(seconds / 86_400), 'day');
};

const partLabel = (id: CardPartId, source: CardModel['source'], locale: Locale): string => {
  const text = cardText(locale);
  if (source === 'saved' && id === 'conversation') return text.conversationSaved;
  if (source === 'saved' && id === 'tools') return text.toolCalls;
  return text[id];
};

const segment = (name: string, share: number): HTMLElement => {
  const element = node(`mc-segment mc-part-${name}`);
  element.style.width = `${Math.min(100, share)}%`;
  return element;
};

const bar = (card: CardModel, label: string, locale: Locale): HTMLElement => {
  const drawn = card.parts.filter((part) => part.share !== null && part.share > 0);
  const track = node('mc-track', '', ...drawn.map((part) => segment(part.id, part.share!)));
  // Without parts that fit the total, the bar shows the total only.
  if (!drawn.length && card.percent !== null) track.append(segment('total', card.percent));
  const element = node('mc-bar', '', track);
  if (card.compactsAt !== null) {
    const mark = node('mc-mark');
    mark.style.left = `${Math.min(100, card.compactsAt)}%`;
    element.append(mark);
  }
  const text = cardText(locale);
  const spoken = [
    `${text.context}: ${label}`,
    card.parts.map((part) => `${partLabel(part.id, card.source, locale)} ${part.tokens === null ? '—' : tokenText(part.tokens, locale)}`).join(', '),
    card.compactsAt !== null ? text.compactsAt.replace('{percent}', percentText(card.compactsAt, locale)) : card.compactionOff ? text.compactionOff : text.compactionUnknown,
  ];
  element.setAttribute('role', 'img');
  element.setAttribute('aria-label', spoken.join('. '));
  return element;
};

const line = (className: string, left: string, right: string): HTMLElement =>
  node(`mc-line ${className}`, '', node('mc-left', left), node('mc-right', right));

const row = (name: 'history' | 'dreamer', label: string, value: string): HTMLElement =>
  node('mc-item', '', icon(name) as unknown as Node, node('mc-name', label), node('mc-figure', value));

/** The panel of OpenChamber that a row opens, as the row of the built-in card does. */
export type CardSurface = 'git' | 'diff';

// As the built-in card writes it.
const costText = (cost: number): string => `$${cost.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')}`;

const fact = (name: 'project' | 'branch' | 'changes', label: string, values: Array<[string, string]>, surface: CardSurface | null, open: ((surface: CardSurface) => void) | undefined, locale: Locale): HTMLElement => {
  const figure = node('mc-figure', '', ...values.map(([className, value]) => node(className, value)));
  const parts = [icon(name) as unknown as Node, node('mc-label', label), figure];
  if (!surface || !open) return node('mc-item', '', ...parts);
  const button = document.createElement('button');
  button.className = 'mc-item mc-link';
  button.setAttribute('type', 'button');
  button.setAttribute('data-surface', surface);
  const action = cardText(locale)[surface === 'git' ? 'openGit' : 'openChanges'];
  button.setAttribute('aria-label', `${[label, ...values.map(([, value]) => value)].join(' ')}. ${action}`);
  button.addEventListener('click', () => { open(surface); });
  button.append(...parts);
  return button;
};

/** The rows of the repository. A value that does not exist has no row. */
const repositoryElements = (extras: CardExtras | undefined, locale: Locale, open: ((surface: CardSurface) => void) | undefined): HTMLElement[] => {
  const repository = extras?.repository;
  if (!repository?.repository) return [];
  const { operation, project, branch, ahead, behind, changes } = repository;
  const text = cardText(locale);
  const counts: Array<[string, string]> = [];
  if (ahead) counts.push(['mc-count', `↑${ahead}`]);
  if (behind) counts.push(['mc-count', `↓${behind}`]);
  const lines: Array<[string, string]> = [];
  if (changes?.additions || changes?.deletions) lines.push(['mc-added', `+${changes.additions ?? 0}`], ['mc-removed', `−${changes.deletions ?? 0}`]);
  return [
    ...(operation ? [node('mc-warning', text.operations[operation])] : []),
    ...(project ? [fact('project', project, [], null, open, locale)] : []),
    ...(branch ? [fact('branch', branch, counts, 'git', open, locale)] : []),
    ...(changes?.files ? [fact('changes', countText(locale, 'changedFiles', changes.files), lines, 'diff', open, locale)] : []),
  ];
};

/** `wide`: the side panel, which has the width for the longer name of the history line. */
export const cardElements = (card: CardModel, locale: Locale, extras?: CardExtras, open?: (surface: CardSurface) => void, wide = false): HTMLElement[] => {
  const text = cardText(locale);
  const cost = extras?.cost?.total ? extras.cost : null;
  const usage = [card.percent === null ? null : percentText(card.percent, locale), card.tokens === null ? null : tokenText(card.tokens, locale)]
    .filter(Boolean).join(' · ') || (card.noResponse ? text.noResponse : '—');
  const figures = cost ? `${usage} · ${costText(cost.total!)}` : usage;
  const split = cost && cost.subagentCount > 0 && cost.subagents
    ? text.costSplit.replace('{session}', costText(cost.own ?? 0)).replace('{subagents}', costText(cost.subagents))
    : '';
  const old = card.stale || extras?.old === true;
  const notes = [
    card.source === 'saved' ? [text.saved, card.savedAt ? timeText(card.savedAt, locale) : ''].filter(Boolean).join(' · ') : '',
    old ? text.old : '',
  ].filter(Boolean);

  const context = node(`mc-item mc-usage${cost ? ' mc-stacked' : ''}`, '', icon('context') as unknown as Node, node('mc-name', text.context), bar(card, figures, locale), node('mc-figure', figures));
  const legend = node('mc-legend', '', ...card.parts.map((part) => node(
    `mc-key${card.source === 'saved' && part.id === 'conversation' ? ' mc-wide' : ''}`, '',
    node(`mc-dot mc-part-${part.id}${part.tokens === null ? ' mc-absent' : ''}`),
    node('mc-key-name', partLabel(part.id, card.source, locale)),
    node('mc-key-value', tokenText(part.tokens, locale)),
  )));
  const compacting = card.compactsAt !== null ? text.compactsAt.replace('{percent}', percentText(card.compactsAt, locale))
    : card.compactionOff ? text.compactionOff : text.compactionUnknown;
  const counted = (kind: 'sections' | 'memories' | 'notes', count: number | null): string => count === null ? '—' : countText(locale, kind, count);

  return [
    ...notes.map((note) => node(old && note === text.old ? 'mc-old' : 'mc-note', note)),
    ...repositoryElements(extras, locale, open),
    context,
    legend,
    line('mc-sub', `${text.cache} ${card.cacheRate === null ? '—' : percentText(card.cacheRate * 100, locale)}`, compacting),
    ...(split ? [line('mc-sub', split, '')] : []),
    row('history', wide ? text.storedHistory : text.history, [
      counted('sections', card.sections),
      card.queued === null ? '—' : text.queued.replace('{count}', String(card.queued)),
    ].join(' · ')),
    row('dreamer', text.dreamer, card.dreamerRunning ? text.running : card.dreamerRanAt ? agoText(card.dreamerRanAt, locale) : '—'),
    line('mc-sub', `${counted('memories', card.memories)} · ${counted('notes', card.notes)}`,
      card.historian === 'running' ? text.historianRunning : card.historian === 'idle' ? text.historianIdle : '—'),
  ];
};

/** What a page puts in its card box: nothing without a session. Without data of Magic Context, one line says so. */
export const cardContents = (
  sessionId: string | null, snapshot: DiagnosticsResponse | null, readFailed: boolean, locale: Locale, confirmed = true,
  extras?: CardExtras, open?: (surface: CardSurface) => void, wide = false,
): HTMLElement[] => {
  if (!sessionId) return [];
  const card = contextCard(snapshot, readFailed, confirmed);
  if (card) return cardElements(card, locale, extras, open, wide);
  const text = cardText(locale);
  return [
    ...(extras?.old ? [node('mc-old', text.old)] : []),
    ...repositoryElements(extras, locale, open),
    node('mc-note', snapshot || readFailed ? text.unavailable : text.loading),
  ];
};

/** Puts `next` into the card box line by line. A line that did not change stays, with a text selected in it. */
export const updateCard = (box: HTMLElement, next: HTMLElement[]): void => {
  const focused = document.activeElement;
  const surface = focused && box.contains(focused) ? focused.getAttribute('data-surface') : null;
  next.forEach((element, index) => {
    const old = box.children[index];
    if (!old) box.append(element);
    else if (!old.isEqualNode(element)) old.replaceWith(element);
  });
  while (box.children.length > next.length) box.lastElementChild!.remove();
  // A row that changed is a new element; the focus stays on the row that opens the same panel.
  if (!surface || !document.hasFocus()) return;
  const again = Array.from(box.children).find((child) => child.getAttribute('data-surface') === surface) as HTMLElement | undefined;
  if (again && again !== document.activeElement) again.focus({ preventScroll: true });
};

const muted = 'var(--surface-muted-foreground, var(--oc-muted))';
const border = 'var(--interactive-border, var(--oc-border))';

// Every rule is under .mc-context, the class of the card box: the pages use some of these names for their own rows.
const STYLES = `
  .mc-context {
    display: grid; gap: 4px; min-width: 0;
    /* The theme's status colours are apart in every theme. Purple is a mix of two of them. */
    --mc-system: color-mix(in oklch, var(--oc-info) 50%, var(--oc-error));
    --mc-history: var(--oc-info);
    --mc-memories: var(--oc-success);
    --mc-conversation: var(--oc-warning);
    --mc-tools: var(--oc-error);
    --mc-other: ${muted};
  }
  .mc-context:empty { display: none; }
  .mc-context .mc-item { display: flex; flex-wrap: wrap; align-items: center; gap: 0 8px; min-width: 0; min-height: calc(20px * var(--mc-scale, 1)); }
  .mc-context .mc-icon { flex: 0 0 auto; width: var(--mc-icon, 14px); height: var(--mc-icon, 14px); color: ${muted}; }
  .mc-context .mc-name { flex: 0 0 auto; color: ${muted}; }
  .mc-context .mc-figure { flex: 0 1 auto; margin-left: auto; min-width: 0; text-align: right; font-variant-numeric: tabular-nums; }
  .mc-context .mc-bar { position: relative; flex: 1 1 40px; min-width: 40px; height: calc(9px * var(--mc-scale, 1)); display: flex; align-items: center; }
  .mc-context .mc-bar + .mc-figure { flex: 0 0 auto; margin-left: 0; white-space: nowrap; }
  .mc-context .mc-stacked { flex-wrap: wrap; }
  .mc-context .mc-stacked .mc-bar { order: 1; flex-basis: 100%; }
  .mc-context .mc-stacked .mc-bar + .mc-figure { margin-left: auto; white-space: normal; }
  .mc-context .mc-track { display: flex; width: 100%; height: calc(5px * var(--mc-scale, 1)); overflow: hidden; border-radius: 3px; background: ${border}; }
  .mc-context .mc-segment { flex: 0 0 auto; height: 100%; }
  .mc-context .mc-mark { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: var(--surface-foreground, var(--oc-fg)); }
  .mc-context .mc-part-system { background: var(--mc-system); }
  .mc-context .mc-part-history { background: var(--mc-history); }
  .mc-context .mc-part-memories { background: var(--mc-memories); }
  .mc-context .mc-part-conversation { background: var(--mc-conversation); }
  .mc-context .mc-part-tools { background: var(--mc-tools); }
  .mc-context .mc-part-other, .mc-context .mc-part-total { background: var(--mc-other); }
  /* Two columns, or one where a part and its tokens do not fit in half the width. */
  .mc-context .mc-legend { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, max(8em, 40%)), 1fr)); gap: 2px 14px; }
  .mc-context .mc-key { display: flex; flex-wrap: wrap; align-content: flex-start; align-items: baseline; gap: 0 6px; min-width: 0; }
  .mc-context .mc-wide { grid-column: 1 / -1; }
  .mc-context .mc-dot { flex: 0 0 auto; align-self: center; width: calc(7px * var(--mc-scale, 1)); height: calc(7px * var(--mc-scale, 1)); border-radius: 50%; }
  .mc-context .mc-absent { background: transparent; box-shadow: inset 0 0 0 1px var(--mc-other); }
  .mc-context .mc-key-name { min-width: 0; max-width: calc(100% - 1.2em); overflow-wrap: anywhere; color: ${muted}; }
  .mc-context .mc-key-value { margin-left: auto; font-variant-numeric: tabular-nums; }
  .mc-context .mc-line { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 0 12px; min-width: 0; }
  .mc-context .mc-sub { font-size: var(--mc-small, 11px); color: ${muted}; }
  .mc-context .mc-right { margin-left: auto; min-width: 0; text-align: right; }
  .mc-context .mc-label { flex: 1 1 0; min-width: 0; overflow-wrap: anywhere; }
  .mc-context .mc-figure > div { display: inline-block; margin-left: 6px; }
  .mc-context .mc-count { color: ${muted}; }
  .mc-context .mc-added { color: var(--status-success, var(--oc-success)); }
  .mc-context .mc-removed { color: var(--status-error, var(--oc-error)); }
  .mc-context .mc-link { width: 100%; margin: 0; padding: 0; border: 0; border-radius: 4px; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .mc-context .mc-link:hover { background: var(--interactive-hover, transparent); }
  @media (pointer: coarse) { .mc-context .mc-link { min-height: 40px; } }
  .mc-context .mc-warning { color: var(--status-warning-text, var(--oc-warning-text, var(--oc-warning))); }
  .mc-context .mc-note { color: ${muted}; line-height: 1.4; }
  .mc-context .mc-old { color: var(--status-warning-text, var(--oc-warning-text, var(--oc-warning))); }
`;

export const installCardStyles = (): void => {
  const style = document.createElement('style');
  style.textContent = STYLES;
  document.head.append(style);
};
