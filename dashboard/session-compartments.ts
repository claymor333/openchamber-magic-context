// The Compartments part of a session: the timeline strip and one card for each compartment, as in the
// dashboard's SessionViewer.tsx.
import { compartmentsSchema, type Compartments } from '../dashboard-records-shared.js';
import { parseDto } from '../dashboard-shared.js';
import type { Locale } from '../command-view.js';
import { formatDateTime } from './cache-format.js';
import { copy } from './copy.js';
import { append, button, fill, node } from './dom.js';
import { createPaged, type Paged } from './paged.js';
import { emptyState, waiting, type SessionPartFactory } from './session-part.js';
import { truncate } from './view-sessions.js';
import type { Page } from './view.js';

export type Compartment = NonNullable<Compartments['compartments']>[number];

/** Pages of 100. Far more than the longest session of a live store. */
const PAGES = 20;

export const compartmentList = (page: Page, session: string): Paged<Compartment, Compartments> => createPaged<Compartment, Compartments>({
  request: (offset) => page.get('/dashboard/sessions/compartments', { session, offset: offset ?? '0' }),
  parse: (body) => parseDto(compartmentsSchema, body),
  items: (body) => body.compartments,
  next: (body, loaded) => body.hasMore ? String(loaded) : null,
  truncated: (body) => body.truncated,
  pages: PAGES,
}, () => page.render());
const TIERS = ['p1', 'p2', 'p3', 'p4'] as const;
type Tier = (typeof TIERS)[number];

const band = (importance: number) => importance >= 80 ? { key: 'importanceCritical', color: 'red', bar: '--chart-bad' } as const
  : importance >= 60 ? { key: 'importanceHigh', color: 'amber', bar: '--chart-warn' } as const
    : importance >= 40 ? { key: 'importanceMedium', color: 'blue', bar: '--chart-info' } as const
      : importance >= 20 ? { key: 'importanceLow', color: 'gray', bar: '--chart-neutral' } as const
        : { key: 'importanceMinimal', color: 'gray', bar: '--chart-neutral' } as const;

/** The tier's text, or the next denser one that has any, or the stored content. */
const tierBody = (entry: Compartment, tier: Tier): string => {
  for (let index = TIERS.indexOf(tier); index >= 0; index -= 1) {
    const text = entry[TIERS[index]!];
    if (text?.trim()) return text;
  }
  return entry.content;
};

const dateSpan = (entry: Compartment, locale: Locale): string | null => {
  const at = (value: string | null): string | null => value ? formatDateTime(Date.parse(value), locale) : null;
  const start = at(entry.startTime);
  const end = at(entry.endTime);
  if (start && end) return `${start} → ${end}`;
  const created = at(entry.createdAt);
  return created ? fill(copy[locale].compartmentCreated, { date: created }) : null;
};

export const compartmentsPart: SessionPartFactory = ({ page, detail, compartments: list }) => {
  let open: number | null = null;
  const tiers = new Map<number, Tier>();
  const toggle = (id: number): void => {
    open = open === id ? null : id;
    page.render();
    if (open !== null) document.querySelector?.<HTMLElement>(`[data-focus="compartment:${open}"]`)?.scrollIntoView?.({ block: 'nearest' });
  };

  const card = (entry: Compartment, locale: Locale): HTMLElement => {
    const t = copy[locale];
    const importance = band(entry.importance);
    const label = t[importance.key];
    const pill = node('span', `pill ${importance.color}`, fill(t.compartmentImportance, { value: entry.importance, label }));
    pill.setAttribute('title', fill(t.compartmentImportanceTitle, { value: entry.importance, label }));
    const tags = (entry.episodeType ?? '').split(',').map((tag) => tag.trim()).filter(Boolean).map((tag) => {
      const element = node('span', 'pill gray', tag);
      element.setAttribute('title', fill(t.compartmentEpisode, { tag }));
      return element;
    });
    const legacy = entry.legacy ? node('span', 'pill amber', t.compartmentLegacy) : null;
    legacy?.setAttribute('title', t.compartmentLegacyTitle);
    const dates = dateSpan(entry, locale);
    const expanded = open === entry.id;
    const head = button('mcp-comp-toggle', '', `compartment:${entry.id}`, () => toggle(entry.id));
    head.setAttribute('aria-expanded', String(expanded));
    append(head,
      append(node('span', 'mcp-comp-head'),
        append(node('span', 'card-title mcp-comp-title'),
          node('span', 'num mcp-seq', `#${entry.sequence}`),
          node('span', '', fill(t.compartmentMessages, { start: entry.startMessage ?? '—', end: entry.endMessage ?? '—' })),
          pill, ...tags, legacy, dates ? node('span', 'mcp-dates', dates) : null),
        node('span', 'mcp-arrow', expanded ? '▲' : '▼')),
      node('span', 'card-meta', truncate(entry.title, 120)));
    const element = append(node('div', 'card'), head);
    if (!expanded) return element;

    const selected = tiers.get(entry.id) ?? 'p1';
    if (TIERS.some((tier) => entry[tier]?.trim())) {
      element.append(append(node('div', 'mcp-tiers'), node('span', 'mcp-tier-label', t.compartmentTier), ...TIERS.map((tier) => {
        const empty = !entry[tier]?.trim();
        const choice = button(`pill mcp-tier ${tier === selected ? 'blue' : 'gray'}${empty ? ' empty' : ''}`, tier.toUpperCase(), `tier:${entry.id}:${tier}`, () => {
          tiers.set(entry.id, tier);
          page.render();
        });
        choice.setAttribute('aria-pressed', String(tier === selected));
        choice.setAttribute('title', fill(empty ? t.compartmentTierEmpty : t.compartmentTierShow, { tier: tier.toUpperCase() }));
        return choice;
      })));
    }
    element.append(append(node('div', 'mcp-comp-body'), ...tierBody(entry, selected).split('\n').map((line) => node('div', line.startsWith('U:') ? 'mcp-line user' : 'mcp-line', line))));
    if (entry.cut) element.append(node('div', 'card-meta', t.textCut));
    return element;
  };

  const timeline = (entries: Compartment[], locale: Locale): HTMLElement => {
    const t = copy[locale];
    const starts = entries.map((entry) => entry.startMessage ?? 0);
    const ends = entries.map((entry) => entry.endMessage ?? 0);
    const range = Math.max(1, Math.max(...ends) - Math.min(...starts));
    return append(node('div', 'mcp-timeline'), append(node('div', 'timeline-bar'), ...entries.map((entry) => {
      const importance = band(entry.importance);
      const bar = button('timeline-segment', '', `bar:${entry.id}`, () => toggle(entry.id));
      const title = fill(t.compartmentTimeline, { sequence: entry.sequence, title: entry.title, value: entry.importance, label: t[importance.key] })
        + (entry.legacy ? ` · ${t.compartmentLegacy}` : '');
      bar.setAttribute('title', title);
      bar.setAttribute('aria-label', title);
      bar.style.width = `${Math.max(0.5, (((entry.endMessage ?? 0) - (entry.startMessage ?? 0)) / range) * 100)}%`;
      const mix = open === entry.id ? 100 : importance.color === 'gray' ? 55 : 78;
      bar.style.background = `color-mix(in srgb, var(${importance.bar}) ${mix}%, var(--bg-card))`;
      if (open === entry.id) bar.style.outline = '2px solid var(--accent)';
      return bar;
    })));
  };

  return {
    id: 'compartments',
    label: () => fill(copy[page.locale()].sessionCompartments, { count: detail()?.compartmentCount ?? '—' }),
    resources: () => [list],
    strip: () => list.data?.items.length ? timeline(list.data.items, page.locale()) : null,
    render: () => {
      const locale = page.locale();
      const t = copy[locale];
      const before = waiting(list, locale);
      if (before) return before;
      const { items, next, truncated } = list.data!;
      if (!items.length) return [emptyState('📜', t.compartmentsNone)];
      return [...truncated || next ? [node('p', 'mcp-note', t.truncated)] : [], ...items.map((entry) => card(entry, locale))];
    },
    leave: () => {
      open = null;
      tiers.clear();
    },
  };
};
