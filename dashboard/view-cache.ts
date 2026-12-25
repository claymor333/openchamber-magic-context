import type { Locale } from '../command-view.js';
import { barHeights, cardSummary, contextFill, groupTurns, isBust, modelSummary, prompt, segments } from '../dashboard-cache-model.js';
import type { CacheCard, CacheEvent, Severity } from '../dashboard-shared.js';
import { copy, type Copy } from './copy.js';
import { append, button, fill, node } from './dom.js';

export type CacheState = {
  selected: string;
  expanded: ReadonlySet<string>;
  /** The step chosen in the timeline. It also holds the one tab stop of the bars. */
  step: string;
};

export type CacheHandlers = {
  select: (sessionId: string) => void;
  toggle: (turnId: string) => void;
  /** Shows a step of the timeline in the turn list. */
  show: (event: CacheEvent) => void;
};

const SEVERITY_TEXT: Record<Severity, keyof Copy> = {
  stable: 'stable', warning: 'warning', bust: 'bust', full_bust: 'fullBust', info: 'coldStart', unknown: 'noCacheData',
};
const TONE: Record<Severity, string> = { stable: 'good', warning: 'fair', bust: 'bad', full_bust: 'bad', info: 'cold', unknown: 'none' };

/** A known cause in the user's language. Magic Context can record others, which show as recorded. */
export const causeText = (cause: string, t: Copy): string => (t as Record<string, string>)[`cause_${cause}`] ?? cause;

const formats = (locale: Locale) => {
  const whole = new Intl.NumberFormat(locale);
  const short = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 });
  const percent = new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const time = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return {
    number: (value: number) => whole.format(value),
    short: (value: number) => short.format(value),
    percent: (value: number) => percent.format(value),
    time: (value: number) => time.format(value),
  };
};

export const renderCacheCards = (cards: CacheCard[], selected: string, locale: Locale, onSelect: CacheHandlers['select']): HTMLElement => {
  const t = copy[locale];
  const format = formats(locale);
  if (!cards.length) return node('p', 'mc-empty', t.noSessions);
  const row = node('div', 'mc-cards');
  for (const card of cards) {
    const choice = button('mc-card', '', `cache-session-${card.id}`, () => onSelect(card.id));
    choice.setAttribute('aria-pressed', String(card.id === selected));
    choice.setAttribute('title', `${card.title}\n${card.id}`);
    const tone = card.ratio === null || card.neutral ? '' : card.ratio >= 0.9 ? 'good' : card.ratio >= 0.5 ? 'fair' : 'bad';
    append(choice,
      node('span', 'mc-card-name', card.title || card.id),
      node('span', 'mc-muted mc-card-id', card.subagent ? `${t.subagent} · ${card.id}` : card.id),
      node('span', `mc-figure ${tone}`, card.ratio === null ? '—' : format.percent(card.ratio)),
      node('span', 'mc-muted', [
        fill(t.eventCount, { count: format.number(card.events) }),
        card.ratio === null ? t.noCacheReads : '',
      ].filter(Boolean).join(' · ')),
      card.busts ? node('span', 'mc-bad', fill(t.bustCount, { count: format.number(card.busts) })) : null);
    row.append(choice);
  }
  return row;
};

const header = (title: string, events: CacheEvent[], locale: Locale): HTMLElement => {
  const t = copy[locale];
  const format = formats(locale);
  const model = modelSummary(events);
  const context = contextFill(events);
  const meter = context ? node('span', 'mc-meter') : null;
  if (meter && context) {
    const value = node('span', context.ratio > 1 ? 'mc-meter-value bad' : 'mc-meter-value');
    value.style.width = `${Math.min(100, context.ratio * 100)}%`;
    meter.append(value);
  }
  return append(node('div', 'mc-chart-head'),
    node('h2', 'mc-heading', title),
    node('div', 'mc-meta', [
      model ? `${model.provider ? `${model.provider} · ` : ''}${model.model}${model.others ? ` (+${model.others})` : ''}` : '',
      fill(t.stepCount, { count: format.number(events.length) }),
    ].filter(Boolean).join(' · ')),
    context ? append(node('div', 'mc-context'),
      node('span', '', t.context), meter,
      node('span', '', `${fill(t.contextFill, { prompt: format.short(context.prompt), limit: format.short(context.limit) })} · ${format.percent(context.ratio)}`),
    ) : null);
};

const barLabel = (event: CacheEvent, locale: Locale): string => {
  const t = copy[locale];
  const format = formats(locale);
  return [
    format.time(event.time),
    t[SEVERITY_TEXT[event.severity]],
    `${t.colPrompt}: ${format.number(prompt(event))}`,
    `${t.colCached}: ${format.number(event.read)}`,
    `${t.colNew}: ${format.number(event.write)}`,
    event.drop ? t.reclaimed : '',
    event.cause ? fill(t.causeLine, { cause: causeText(event.cause, t) }) : '',
  ].filter(Boolean).join('\n');
};

/** One bar per model request, oldest first. The arrow keys move between bars. */
export const renderTimeline = (events: CacheEvent[], step: string, locale: Locale, onShow: CacheHandlers['show']): HTMLElement => {
  const t = copy[locale];
  const format = formats(locale);
  const chart = node('div', 'mc-chart');
  chart.setAttribute('role', 'group');
  chart.setAttribute('aria-label', t.timeline);
  chart.setAttribute('data-scroll', 'timeline');
  const bars: HTMLElement[] = [];
  const stop = events.some((event) => event.id === step) ? step : events.at(-1)?.id;
  for (const segment of segments(events)) {
    const box = node('div', 'mc-segment');
    box.style.flexGrow = String(segment.events.length);
    const estimated = segment.events[0]!.estimated;
    const caption = !segment.limit ? t.windowUnknown
      : estimated ? t.windowEstimated
      : fill(t.windowCaption, { limit: format.short(segment.limit) });
    // The top of the axis is named only when it is not the window.
    const top = segment.axis.windowInRange && !estimated ? '' : ` · ↑ ${format.short(segment.axis.max)}`;
    const plot = node('div', segment.axis.windowInRange && !estimated ? 'mc-bars window' : 'mc-bars');
    for (const event of segment.events) {
      const heights = barHeights(event, segment.axis.max);
      const bar = button(['mc-bar', TONE[event.severity], isBust(event.severity) ? 'bust' : '', event.drop ? 'drop' : '', event.id === step ? 'chosen' : ''].filter(Boolean).join(' '),
        '', `cache-bar-${event.id}`, () => onShow(event));
      const label = barLabel(event, locale);
      bar.setAttribute('title', label);
      bar.setAttribute('aria-label', label);
      bar.setAttribute('tabindex', event.id === stop ? '0' : '-1');
      const column = node('span', 'mc-bar-column');
      column.style.height = `${heights.outer}%`;
      const cached = node('span', 'mc-bar-cached');
      cached.style.height = `${event.severity === 'unknown' ? 0 : heights.cached}%`;
      column.append(cached);
      bar.append(column);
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
      plot.append(bar);
    }
    append(box, node('div', 'mc-muted mc-caption', `${caption}${top}`), plot);
    chart.append(box);
  }
  const legend = node('div', 'mc-legend');
  for (const [tone, text] of [['good', t.cachedLegend], ['uncached', t.uncachedLegend], ['bad', t.bustLegend], ['reclaim', t.reclaimed]] as const) {
    legend.append(append(node('span'), node('span', `mc-swatch ${tone}`), node('span', '', text)));
  }
  return append(node('div', 'mc-view'), chart, legend);
};

const cells = (first: HTMLElement, event: CacheEvent, written: number, steps: string, locale: Locale): HTMLElement[] => {
  const t = copy[locale];
  const format = formats(locale);
  const cell = (label: string, value: string) => {
    const element = node('span', 'mc-cell', value);
    element.setAttribute('data-label', label);
    return element;
  };
  return [
    first,
    cell(t.colStatus, t[SEVERITY_TEXT[event.severity]]),
    cell(t.colHit, event.severity === 'unknown' ? t.noData : format.percent(event.hit)),
    cell(t.colPrompt, format.number(prompt(event))),
    cell(t.colCached, format.number(event.read)),
    cell(t.colNew, format.number(written)),
    cell(t.colSteps, steps),
  ];
};

/** Newest turn first. A turn shows its last step, which is the prompt that was sent last. */
export const renderTurns = (events: CacheEvent[], state: CacheState, locale: Locale, handlers: CacheHandlers): HTMLElement => {
  const t = copy[locale];
  const format = formats(locale);
  const list = node('div', 'mc-turns');
  const head = node('div', 'mc-row mc-row-head');
  head.setAttribute('aria-hidden', 'true');
  append(head, ...[t.colTime, t.colStatus, t.colHit, t.colPrompt, t.colCached, t.colNew, t.colSteps].map((text) => node('span', '', text)));
  list.append(head);
  for (const turn of groupTurns(events).reverse()) {
    const last = turn.events.at(-1)!;
    const several = turn.events.length > 1;
    const open = several && state.expanded.has(turn.id);
    const row = several ? button('mc-row', '', `cache-turn-${turn.id}`, () => handlers.toggle(turn.id)) : node('div', 'mc-row');
    if (several) row.setAttribute('aria-expanded', String(open));
    // The row's tone and status come from its worst step, the figures from its last one.
    append(row, ...cells(node('span', 'mc-cell mc-time', format.time(turn.events[0]!.time)), { ...last, severity: turn.worst.severity },
      turn.events.reduce((sum, event) => sum + event.write, 0), several ? `${open ? '▾' : '▸'} ${format.number(turn.events.length)}` : '1', locale));
    const item = node('div', `mc-turn ${TONE[turn.worst.severity]}`);
    item.setAttribute('data-turn', turn.id);
    append(item, row, turn.worst.cause ? node('div', 'mc-cause', fill(t.causeLine, { cause: causeText(turn.worst.cause, t) })) : null);
    if (open) {
      for (const event of [...turn.events].reverse()) {
        const step = node('div', `mc-row mc-step ${TONE[event.severity]}${event.id === state.step ? ' chosen' : ''}`);
        step.setAttribute('data-step', event.id);
        append(step, ...cells(node('span', 'mc-cell mc-time', format.time(event.time)), event, event.write, '', locale));
        item.append(step);
        if (event.cause) item.append(node('div', 'mc-cause', fill(t.causeLine, { cause: causeText(event.cause, t) })));
      }
    } else if (!several && last.id === state.step) {
      item.className += ' chosen';
    }
    list.append(item);
  }
  return list;
};

export const sessionTitle = (cards: CacheCard[] | undefined, sessionId: string): string =>
  cards?.find((card) => card.id === sessionId)?.title || sessionId;

/** The selected session: its header, timeline and turns. */
export const renderSession = (title: string, events: CacheEvent[], state: CacheState, locale: Locale, handlers: CacheHandlers): HTMLElement => {
  const t = copy[locale];
  if (!events.length) return node('p', 'mc-empty', t.noCacheEvents);
  const summary = cardSummary(events);
  return append(node('div', 'mc-view'),
    header(title, events, locale),
    summary.ratio === null ? node('p', 'mc-note', t.noCacheReads) : null,
    renderTimeline(events, state.step, locale, handlers.show),
    node('h2', 'mc-heading', t.turns),
    renderTurns(events, state, locale, handlers));
};
