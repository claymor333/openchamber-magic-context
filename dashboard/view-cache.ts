// The Cache view, ported from the Magic Context dashboard v0.20.0
// (components/CacheDiagnostics/CacheDiagnostics.tsx, components/shared/CacheTimeline.tsx and Icon.tsx).
// MIT License, Copyright (c) 2025 Ufuk Altinok. See THIRD_PARTY_NOTICES.md.
import type { Locale } from '../command-view.js';
import { barHeights, contextFill, groupTurns, isBust, modelSummary, prompt, segments } from '../dashboard-cache-model.js';
import type { Tool } from '../dashboard-records-shared.js';
import type { CacheCard, CacheEvent, Severity } from '../dashboard-shared.js';
import { formatDateTime, formatTokensShort } from './cache-format.js';
import { copy, type Copy } from './copy.js';
import { append, button, fill, node } from './dom.js';

export type Harness = CacheCard['harness'] | Tool;
export type CacheHarness = '' | Harness;

/** A card of an OpenCode session, or of a session of Claude Code or Codex. */
export type ListedCard = Omit<CacheCard, 'harness'> & { harness: Harness; managed?: boolean };

export type ToolbarState = { limit: number; harness: CacheHarness; unmanaged: boolean; subagents: boolean; paused: boolean };

export type ToolbarHandlers = {
  limit: (limit: number) => void;
  harness: (harness: CacheHarness) => void;
  unmanaged: () => void;
  subagents: () => void;
  pause: () => void;
};

export type TurnsState = {
  expanded: ReadonlySet<string>;
  /** The step chosen in the timeline. It also holds the one tab stop of the bars. */
  step: string;
};

const WINDOWS = [200, 400, 600, 800, 1000];
// components/HarnessBadge.tsx: the short name, the full name and the color.
const HARNESS_BADGE: Record<Harness, [string, string, string]> = {
  opencode: ['OC', 'OpenCode', 'amber'], opencode2: ['OC2', 'OpenCode 2', 'amber'],
  claude_code: ['CC', 'Claude Code', 'blue'], codex: ['Codex', 'Codex', 'green'],
};

const SEVERITY_TEXT: Record<Severity, keyof Copy> = {
  stable: 'stable', warning: 'warning', bust: 'bust', full_bust: 'fullBust', info: 'coldStart', unknown: 'noCacheData',
};
const COLOR: Record<Severity, string> = { stable: 'green', warning: 'amber', bust: 'red', full_bust: 'red', info: 'blue', unknown: 'gray' };

const ICONS = {
  check: ['m5.5 12.5 4 4 9-9'],
  pause: ['M9 5.5v13', 'M15 5.5v13'],
  play: ['M7.5 5.5v13l11-6.5z'],
  'chevron-right': ['m9.5 6 6 6-6 6'],
  'chevron-down': ['m6 9.5 6 6 6-6'],
  gauge: ['M4 19.5V11', 'M9.33 19.5V5', 'M14.67 19.5v-6', 'M20 19.5V8.5'],
};

const icon = (name: keyof typeof ICONS, size: number): HTMLElement => {
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  for (const [key, value] of Object.entries({
    class: 'icon', width: String(size), height: String(size), viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': '1.75', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
  })) svg.setAttribute(key, value);
  for (const d of ICONS[name]) {
    const path = document.createElementNS(namespace, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg as unknown as HTMLElement;
};

/** A known cause in the user's language. Magic Context can record others, which show as recorded. */
export const causeText = (cause: string, t: Copy, idle = 0): string => cause === 'cache_expired'
  ? fill(t.cause_cache_expired, { gap: idleGap(idle, t) })
  : (t as Record<string, string>)[`cause_${cause}`] ?? cause;

/** Minutes below two hours, hours and minutes from there. */
const idleGap = (minutes: number, t: Copy): string => {
  if (minutes < 120) return fill(t.gapMinutes, { minutes });
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? fill(t.gapHoursMinutes, { hours, minutes: minutes % 60 }) : fill(t.gapHours, { hours });
};

const PROVIDER_SIDE = new Set(['provider_miss', 'cache_expired']);

/** What the cause means, for the causes that need it. */
const causeNote = (cause: string | null, t: Copy): string | null => cause === 'transform_failed' ? t.failedNote
  : cause === 'provider_miss' ? t.providerMissNote
    : cause === 'cache_expired' ? t.expiredNote : null;

const formats = (locale: Locale) => {
  const whole = new Intl.NumberFormat(locale);
  const fixed = (digits: number) => new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const one = fixed(1);
  const none = fixed(0);
  return {
    number: (value: number) => whole.format(value),
    /** A share as a percentage with one decimal: `91.5%`. */
    percent: (share: number) => `${one.format(share * 100)}%`,
    one: (value: number) => one.format(value),
    none: (value: number) => none.format(value),
    time: (value: number) => formatDateTime(value, locale),
    counted: (count: number, single: string, many: string) => fill(count === 1 ? single : many, { count: whole.format(count) }),
  };
};

const badge = (harness: Harness): HTMLElement => {
  const [short, name, color] = HARNESS_BADGE[harness];
  const element = node('span', `pill ${color} harness`, short);
  element.setAttribute('title', name);
  return element;
};

const titled = (element: HTMLElement, title: string): HTMLElement => {
  element.setAttribute('title', title);
  return element;
};

/** The picker of the dashboard (components/shared/FilterSelect.tsx), with arrow keys and Escape. */
const select = (label: string, focusKey: string, options: [string, string][], value: string, onChange: (value: string) => void): HTMLElement => {
  const root = node('div', 'fsel');
  const list = node('div', 'fsel-dropdown');
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', label);
  list.hidden = true;
  const outside = (event: Event): void => {
    if (!root.contains(event.target as Node)) show(false);
  };
  const show = (open: boolean): void => {
    list.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (open) document.addEventListener?.('mousedown', outside);
    else document.removeEventListener?.('mousedown', outside);
  };
  const trigger = button('fsel-trigger', '', focusKey, () => show(list.hidden));
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  append(trigger,
    node('span', 'fsel-value', options.find(([optionValue]) => optionValue === value)?.[1] ?? value),
    node('span', 'fsel-chevron', '▾'));
  const items = options.map(([optionValue, text]) => {
    const active = optionValue === value;
    const item = button(active ? 'fsel-option active' : 'fsel-option', text, `${focusKey}-option`, () => {
      show(false);
      // The redraw that a change causes keeps the focus on the trigger.
      trigger.focus();
      onChange(optionValue);
    });
    item.removeAttribute?.('data-focus');
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', String(active));
    return item;
  });
  list.append(...items);
  root.addEventListener('keydown', (raw) => {
    const key = raw as KeyboardEvent;
    if (key.key === 'Escape' && !list.hidden) {
      key.preventDefault();
      show(false);
      trigger.focus();
    }
    if (key.key !== 'ArrowDown' && key.key !== 'ArrowUp') return;
    key.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = at < 0 ? Math.max(0, options.findIndex(([optionValue]) => optionValue === value))
      : (at + (key.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
    show(true);
    items[next]!.focus();
  });
  root.addEventListener('focusout', (raw) => {
    const next = (raw as FocusEvent).relatedTarget;
    if (next && !root.contains(next as Node)) show(false);
  });
  return append(root, trigger, list);
};

/** The title and the controls, in the order of the dashboard. */
export const renderCacheToolbar = (state: ToolbarState, locale: Locale, handlers: ToolbarHandlers): HTMLElement => {
  const t = copy[locale];
  const chip = (text: string, pressed: boolean, focusKey: string, onClick: () => void) => {
    const element = button('toggle-chip', '', focusKey, onClick);
    element.setAttribute('aria-pressed', String(pressed));
    return append(element, pressed && icon('check', 13), node('span', '', text));
  };
  const live = node('span', state.paused ? 'live-status paused' : 'live-status');
  live.setAttribute('aria-live', 'polite');
  const pause = button('btn toolbar-btn', '', 'cache-pause', handlers.pause);
  return append(node('div', 'section-header'),
    node('h1', 'section-title', t.cacheTitle),
    append(node('div', 'toolbar'),
      append(node('div', 'toolbar-group'),
        select(t.recentLabel, 'cache-window', WINDOWS.map((count) => [String(count), fill(t.recentWindow, { count })]), String(state.limit), (value) => handlers.limit(Number(value))),
        select(t.harnessLabel, 'cache-harness', [['', t.harnessAll], ...(['opencode', 'opencode2', 'claude_code', 'codex'] as const).map((id): [string, string] => [id, HARNESS_BADGE[id][1]])], state.harness, (value) => handlers.harness(value as CacheHarness))),
      append(node('div', 'toolbar-group'),
        chip(t.showUnmanaged, state.unmanaged, 'cache-unmanaged', handlers.unmanaged),
        chip(t.showSubagents, state.subagents, 'cache-subagents', handlers.subagents)),
      append(node('div', 'toolbar-group'),
        append(live, node('span', 'live-dot'), node('span', '', state.paused ? t.paused : t.live)),
        append(pause, icon(state.paused ? 'play' : 'pause', 13), node('span', '', state.paused ? t.resume : t.pause)))));
};

const figureTone = (card: ListedCard): string => card.ratio === null ? 'muted' : card.neutral ? 'neutral' : card.ratio >= 0.9 ? 'green' : card.ratio >= 0.5 ? 'amber' : 'red';

export const renderCacheCards = (cards: ListedCard[], selected: { id: string; harness: Harness }, locale: Locale, onSelect: (sessionId: string, harness: Harness) => void): HTMLElement => {
  const t = copy[locale];
  const format = formats(locale);
  const section = node('div', 'cache-section');
  if (!cards.length) return section;
  const row = node('div', 'cache-card-row');
  row.setAttribute('data-scroll', 'cards');
  for (const card of cards) {
    // Two tools can use the same session ID.
    const active = card.id === selected.id && card.harness === selected.harness;
    const choice = button(active ? 'cache-card active' : 'cache-card', '', `cache-session-${card.harness}:${card.id}`, () => onSelect(card.id, card.harness));
    choice.setAttribute('aria-pressed', String(active));
    const tooltip = card.title ? `${card.title}\n${card.id}` : card.id;
    const summary = card.ratio === null ? t.cardNoReads : card.neutral ? t.cardCold : t.cardRatio;
    append(choice,
      titled(card.title ? node('span', 'cache-card-name', card.title) : append(node('span', 'cache-card-name'), node('span', 'id-text', card.id)), tooltip),
      titled(append(node('span', 'cache-card-meta'), badge(card.harness), card.title ? node('span', 'id-text', card.id) : null,
        // Only a session of another tool can be one that Magic Context does not manage.
        card.managed === false ? node('span', 'cache-card-unmanaged', t.unmanagedLabel) : null), tooltip),
      titled(node('span', `cache-card-figure ${figureTone(card)}`, card.ratio === null ? '—' : format.percent(card.ratio)), summary),
      titled(append(node('span', 'cache-card-foot'),
        node('span', '', format.counted(card.events, t.eventOne, t.eventCount)),
        card.ratio === null ? node('span', 'cache-card-note', t.noCacheReads) : null,
        card.busts ? node('span', 'cache-card-busts', format.counted(card.busts, t.bustOne, t.bustCount)) : null), summary));
    row.append(choice);
  }
  return append(section, node('div', 'section-eyebrow', t.recentSessions), row);
};

/** Why the list of the Claude Code and Codex sessions is short: files not read yet, or left out by a limit. */
export const renderScanNotes = (pending: boolean, truncated: boolean, locale: Locale): HTMLElement => {
  const t = copy[locale];
  const section = node('div', pending || truncated ? 'cache-section' : '');
  if (pending) section.append(node('div', 'cache-scan-note', t.scanPending));
  if (truncated) section.append(node('div', 'cache-scan-note', t.scanLimited));
  return section;
};

export type ChartSession = { id: string; title: string; harness: Harness };

const chartHead = (session: ChartSession, events: CacheEvent[], locale: Locale): HTMLElement => {
  const t = copy[locale];
  const format = formats(locale);
  const model = modelSummary(events);
  const context = contextFill(events);
  let meter: HTMLElement | null = null;
  if (context) {
    const value = node('span', context.ratio > 1 ? 'context-fill-value over' : 'context-fill-value');
    value.style.width = `${Math.min(100, context.ratio * 100)}%`;
    meter = append(node('span', 'context-fill-meter'), value);
    meter.setAttribute('aria-hidden', 'true');
  }
  return append(node('div', 'cache-chart-head'),
    titled(append(node('div', 'cache-chart-title'),
      badge(session.harness),
      session.title ? node('span', 'cache-chart-name', session.title) : node('span', 'cache-chart-name id-text selectable', session.id),
      session.title ? node('span', 'id-text selectable', session.id) : null), session.title ? `${session.title}\n${session.id}` : session.id),
    node('span', 'cache-chart-steps', format.counted(events.length, t.stepOne, t.stepCount)),
    append(node('div', 'cache-chart-sub'), model ? titled(
      node('span', '', `${model.provider ? `${model.provider} · ` : ''}${model.model}${model.others ? ` (+${model.others})` : ''}`),
      model.all.join('\n')) : null),
    context ? titled(append(node('div', 'context-fill'),
      node('span', 'context-fill-label', t.context),
      meter,
      node('span', 'num', fill(t.contextFill, { prompt: formatTokensShort(context.prompt), limit: formatTokensShort(context.limit) })),
      node('span', 'num context-fill-pct', `${Math.round(context.ratio * 100)}%`),
    ), fill(t.contextTitle, { prompt: format.number(context.prompt), limit: format.number(context.limit) })) : null);
};

const barTitle = (event: CacheEvent, locale: Locale): string => {
  const t = copy[locale];
  const format = formats(locale);
  const total = prompt(event);
  const limit = event.limit > 0 ? event.limit : total;
  const overflow = limit > 0 && total > limit ? ` · ${t.overflow}` : '';
  return [
    format.time(event.time),
    `${t[SEVERITY_TEXT[event.severity]].toLocaleUpperCase(locale)}${overflow}`,
    fill(t.tipPrompt, { prompt: format.number(total), window: limit > 0 ? format.number(limit) : t.windowNone, percent: format.one(limit > 0 ? total / limit * 100 : 0) }),
    event.severity === 'unknown' ? t.tipNotReported : fill(t.tipCached, { cached: format.number(event.read), percent: format.none(total > 0 ? event.read / total * 100 : 0) }),
    fill(t.tipUncached, { count: format.number(event.input + event.write) }),
    fill(t.tipWrites, { count: format.number(event.write) }),
    event.drop ? dropText(event, t).line : null,
    !event.drop && event.cause ? fill(t.causeLine, { cause: causeText(event.cause, t, event.idle) }) : null,
    causeNote(event.cause, t),
    t.tipClick,
  ].filter((line) => line !== null).join('\n');
};

/** Only Magic Context's own sessions credit it with a smaller prompt (lib/cache-format.ts, cacheDropText). */
const dropText = (event: CacheEvent, t: Copy): { title: string; detail: string; line: string; aria: string } => {
  if (event.managed === false) {
    const title = `⬇ ${t.unmanagedTitle}`;
    return { title, detail: t.unmanagedDetail, line: `${title} — ${t.unmanagedDetail}`, aria: t.unmanagedDropAria };
  }
  const cause = event.cause ? causeText(event.cause, t, event.idle) : null;
  return { title: t.reclaimTitle, detail: cause ? fill(t.causeLine, { cause }) : t.causeMissing,
    line: cause ? `${t.tipDrop} — ${cause}` : t.tipDrop, aria: t.dropAria };
};

/** The card that appears at once over a reclaim line. It is placed on the screen, so nothing clips it. */
const dropTip = (event: CacheEvent, locale: Locale): HTMLElement => {
  const t = copy[locale];
  const tip = append(node('div', 'ctx-drop-tip'),
    node('div', 'ctx-drop-tip-title', dropText(event, t).title),
    node('div', 'ctx-drop-tip-row', formatDateTime(event.time, locale)),
    node('div', 'ctx-drop-tip-row', dropText(event, t).detail),
    node('div', 'ctx-drop-tip-hint', t.clickStep));
  tip.hidden = true;
  return tip;
};

/** One bar per model request, oldest first. The arrow keys move between bars. */
const timeline = (events: CacheEvent[], step: string, locale: Locale, onShow: (event: CacheEvent) => void): HTMLElement => {
  const t = copy[locale];
  const wrap = node('div', 'ctx-chart-wrap');
  const chart = node('div', 'ctx-chart');
  chart.setAttribute('role', 'group');
  chart.setAttribute('aria-label', t.timeline);
  const row = node('div', 'ctx-segments');
  // A very dense window scrolls sideways instead of losing its newest bars.
  row.style.minWidth = `${events.length * 2 + 60}px`;
  const scroll = append(node('div', 'ctx-scroll'), row);
  scroll.setAttribute('data-scroll', 'timeline');
  const bars: HTMLElement[] = [];
  const stop = events.some((event) => event.id === step) ? step : events.at(-1)?.id;
  const limitLabel = (limit: number) => limit > 0 ? formatTokensShort(limit) : '—';
  const groups = segments(events);
  groups.forEach((segment, position) => {
    if (position > 0) {
      const from = limitLabel(groups[position - 1]!.limit);
      row.append(titled(append(node('div', 'ctx-model-divider'), node('span', 'ctx-model-divider-label', `${from} → ${limitLabel(segment.limit)}`)),
        fill(t.windowChanged, { from, to: limitLabel(segment.limit) })));
    }
    const box = node('div', 'ctx-segment');
    box.style.flexGrow = String(segment.events.length);
    const number = formats(locale).number;
    const caption = node('div', 'ctx-segment-caption');
    if (segment.limit > 0) {
      append(caption,
        segment.axis.windowInRange && node('span', 'ctx-window-swatch'),
        node('span', '', `${fill(t.windowCaption, { limit: formatTokensShort(segment.limit) })}${segment.axis.windowInRange ? '' : ' ↑'}`));
    } else {
      caption.textContent = t.windowUnknown;
    }
    // An unrecorded window is stood in for by the largest prompt. The tooltip says so.
    titled(caption, segment.limit <= 0 ? t.windowUnreported
      : segment.events[0]!.estimated ? t.windowEstimated
      : fill(segment.axis.windowInRange ? t.windowDashed : t.windowAbove, { limit: number(segment.limit) }));
    const axis = titled(append(node('div', 'ctx-axis'),
      ...[segment.axis.max, segment.axis.max / 2, 0].map((value) => node('span', '', formatTokensShort(value)))), t.axisTitle);
    const plot = node('div', 'ctx-bars');
    for (const share of ['25%', '50%', '75%']) {
      const line = node('div', 'ctx-gridline');
      line.style.bottom = share;
      plot.append(line);
    }
    if (segment.limit > 0 && segment.axis.windowInRange) plot.append(node('div', 'ctx-window-line'));
    for (const event of segment.events) {
      const heights = barHeights(event, segment.axis.max);
      const unknown = event.severity === 'unknown';
      const slot = node('div', 'ctx-bar-slot');
      if (isBust(event.severity)) slot.append(node('span', 'ctx-bust-mark'));
      if (event.drop) {
        const tip = dropTip(event, locale);
        const line = button('ctx-drop-line', '', `cache-drop-${event.id}`, () => onShow(event));
        line.setAttribute('aria-label', dropText(event, t).aria);
        line.setAttribute('tabindex', '-1');
        line.addEventListener('mouseenter', () => {
          const at = line.getBoundingClientRect();
          tip.hidden = false;
          const half = tip.offsetWidth / 2;
          // The width of the body: `innerWidth` also counts the gutter that the page keeps for its
          // scrollbar, and nothing is painted there.
          tip.style.left = `${Math.min(document.body.clientWidth - half - 4, Math.max(half + 4, at.left + at.width / 2))}px`;
          tip.style.top = `${Math.max(4, at.top - tip.offsetHeight - 6)}px`;
        });
        line.addEventListener('mouseleave', () => { tip.hidden = true; });
        append(slot, line, tip);
      }
      const classes = ['ctx-bar', unknown ? 'unknown' : '', isBust(event.severity) ? event.severity === 'full_bust' ? 'bust full_bust' : 'bust' : '',
        event.limit > 0 && prompt(event) > event.limit ? 'overflow' : '', event.id === step ? 'selected' : ''];
      const bar = button(classes.filter(Boolean).join(' '), '', `cache-bar-${event.id}`, () => onShow(event));
      const title = barTitle(event, locale);
      bar.setAttribute('title', title);
      bar.setAttribute('aria-label', title);
      bar.setAttribute('tabindex', event.id === stop ? '0' : '-1');
      bar.style.height = `${heights.outer}%`;
      if (!unknown && heights.cached > 0) {
        const cached = node('span', `ctx-bar-cached ${COLOR[event.severity]}`);
        cached.style.height = `${heights.cached}%`;
        bar.append(cached);
      }
      const index = bars.push(bar) - 1;
      bar.addEventListener('keydown', (raw) => {
        const key = raw as KeyboardEvent;
        const next = key.key === 'ArrowLeft' ? index - 1 : key.key === 'ArrowRight' ? index + 1
          : key.key === 'Home' ? 0 : key.key === 'End' ? bars.length - 1 : null;
        if (next === null || !bars[next]) return;
        key.preventDefault();
        bar.setAttribute('tabindex', '-1');
        bars[next].setAttribute('tabindex', '0');
        bars[next].focus();
      });
      slot.append(bar);
      plot.append(slot);
    }
    append(box, caption, append(node('div', 'ctx-segment-body'), axis, append(node('div', 'ctx-segment-box'), plot)));
    row.append(box);
  });
  const legend = node('div', 'ctx-legend');
  for (const [swatch, text] of [['cached', t.cachedLegend], ['uncached', t.uncachedLegend], ['bust', t.bustLegend], ['reclaim', t.reclaimed]] as const) {
    legend.append(append(node('span', 'ctx-legend-item'), node('span', `ctx-legend-swatch ${swatch}`), node('span', '', text)));
  }
  return append(wrap, append(chart, scroll), legend);
};

/** The timeline of the selected session, with its header. */
export const renderChart = (session: ChartSession, events: CacheEvent[], step: string, locale: Locale, onShow: (event: CacheEvent) => void): HTMLElement => {
  const section = node('div', 'cache-section');
  if (!events.length) return section;
  return append(section,
    node('div', 'section-eyebrow', copy[locale].timeline),
    append(node('div', 'chart-container cache-chart'), chartHead(session, events, locale), timeline(events, step, locale, onShow)));
};

const status = (severity: Severity, t: Copy): HTMLElement => {
  const color = COLOR[severity];
  return color === 'red' || color === 'amber'
    ? node('span', `pill ${color}`, t[SEVERITY_TEXT[severity]])
    : node('span', 'cache-status-text', t[SEVERITY_TEXT[severity]]);
};

const causeLine = (cause: string, idle: number | undefined, t: Copy): HTMLElement => {
  // A loss on the provider's side is context, not something that Magic Context did.
  const color = cause === 'transform_failed' ? 'red' : PROVIDER_SIDE.has(cause) ? 'secondary' : 'amber';
  const line = node('div', `cache-turn-cause ${color}`, fill(t.causeLine, { cause: causeText(cause, t, idle) }));
  const note = causeNote(cause, t);
  return note ? titled(line, note) : line;
};

/** The six figure columns that a turn row and a step row share. */
const cells = (time: number, shown: CacheEvent, figures: CacheEvent, written: number, locale: Locale): HTMLElement[] => {
  const t = copy[locale];
  const format = formats(locale);
  const hit = shown.severity === 'unknown'
    ? node('span', 'num cache-cell-muted', t.noData)
    : titled(node('span', 'num cache-cell-hit', format.percent(figures.hit)), figures.severity === 'info' ? t.ratioCold : t.ratioRetention);
  return [
    node('span', 'num cache-cell-time', format.time(time)),
    append(node('span', 'cache-cell-status'), status(shown.severity, t)),
    hit,
    node('span', 'num', format.number(prompt(figures))),
    node('span', 'num', format.number(figures.read)),
    node('span', 'num', format.number(written)),
  ];
};

const toneOf = (severity: Severity): string => `tone-${COLOR[severity]}`;

/** Newest turn first. A turn shows the figures of its last step and the status of its worst one. */
export const renderTurns = (events: CacheEvent[], state: TurnsState, locale: Locale, onToggle: (turnId: string) => void): HTMLElement => {
  const t = copy[locale];
  const format = formats(locale);
  if (!events.length) {
    return append(node('div', 'empty-state'),
      append(node('span', 'empty-state-icon'), icon('gauge', 28)),
      node('span', '', t.noCacheEvents),
      node('span', 'empty-state-small', t.cacheSource));
  }
  const table = node('div', 'cache-turns');
  const head = node('div', 'cache-turn-grid cache-turns-head');
  append(head, ...[t.colTime, t.colStatus, t.colHit, t.colPrompt, t.colCached, t.colNew, t.colSteps].map((text, index) =>
    node('span', index >= 2 && index <= 5 ? 'num' : index === 6 ? 'cache-cell-steps-head' : '', text)));
  table.append(head);
  for (const turn of groupTurns(events).reverse()) {
    const last = turn.events.at(-1)!;
    const several = turn.events.length > 1;
    const open = state.expanded.has(turn.id);
    const main = node('div', several ? 'cache-turn-grid cache-turn-main expandable' : 'cache-turn-grid cache-turn-main');
    if (several) {
      main.setAttribute('role', 'button');
      main.setAttribute('tabindex', '0');
      main.setAttribute('aria-expanded', String(open));
      main.setAttribute('data-focus', `cache-turn-${turn.id}`);
      main.addEventListener('click', () => onToggle(turn.id));
      main.addEventListener('keydown', (raw) => {
        const key = raw as KeyboardEvent;
        if (key.key !== 'Enter' && key.key !== ' ') return;
        key.preventDefault();
        onToggle(turn.id);
      });
    }
    const steps = node('span', 'cache-cell-steps');
    if (several) append(steps, icon(open ? 'chevron-down' : 'chevron-right', 13), node('span', '', format.counted(turn.events.length, t.stepOne, t.stepCount)));
    // The row's status comes from its worst step, the figures from its last one.
    append(main, ...cells(turn.events[0]!.time, { ...last, severity: turn.worst.severity }, last,
      turn.events.reduce((sum, event) => sum + event.write, 0), locale), steps);
    const item = append(node('div', `cache-turn ${toneOf(turn.worst.severity)}`), main, turn.worst.cause ? causeLine(turn.worst.cause, turn.worst.idle, t) : null);
    item.setAttribute('data-turn', turn.id);
    if (open) {
      const list = node('div', 'cache-steps');
      for (const event of [...turn.events].reverse()) {
        const step = node('div', `cache-step-row ${toneOf(event.severity)}${event.id === state.step ? ' selected' : ''}`);
        step.setAttribute('data-step', event.id);
        append(step, append(node('div', 'cache-turn-grid'), ...cells(event.time, event, event, event.write, locale), node('span')),
          event.cause ? causeLine(event.cause, event.idle, t) : null);
        list.append(step);
      }
      item.append(list);
    }
    table.append(item);
  }
  return append(node('div'), node('div', 'section-eyebrow', t.turns), table);
};
