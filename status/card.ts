// Draws the Work Status card. Every value comes from the card model.
import { cardText, countText } from '../card-copy.js';
import type { Locale } from '../command-view.js';
import type { CardModel, CardPartId } from '../context-card.js';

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

export const cardElements = (card: CardModel, locale: Locale): HTMLElement[] => {
  const text = cardText(locale);
  const figures = [card.percent === null ? null : percentText(card.percent, locale), card.tokens === null ? null : tokenText(card.tokens, locale)]
    .filter(Boolean).join(' · ') || (card.noResponse ? text.noResponse : '—');
  const notes = [
    card.source === 'saved' ? [text.saved, card.savedAt ? timeText(card.savedAt, locale) : ''].filter(Boolean).join(' · ') : '',
    card.stale ? text.old : '',
  ].filter(Boolean);

  const context = node('mc-item', '', icon('context') as unknown as Node, node('mc-name', text.context), bar(card, figures, locale), node('mc-figure', figures));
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
    ...notes.map((note) => node(card.stale && note === text.old ? 'mc-old' : 'mc-note', note)),
    context,
    legend,
    line('mc-sub', `${text.cache} ${card.cacheRate === null ? '—' : percentText(card.cacheRate * 100, locale)}`, compacting),
    row('history', text.history, [
      counted('sections', card.sections),
      card.queued === null ? '—' : text.queued.replace('{count}', String(card.queued)),
    ].join(' · ')),
    row('dreamer', text.dreamer, card.dreamerRunning ? text.running : card.dreamerRanAt ? agoText(card.dreamerRanAt, locale) : '—'),
    line('mc-sub', `${counted('memories', card.memories)} · ${counted('notes', card.notes)}`,
      card.historian === 'running' ? text.historianRunning : card.historian === 'idle' ? text.historianIdle : '—'),
  ];
};
