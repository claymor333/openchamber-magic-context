// The cards of the Primers tab, as in the dashboard's Primers.tsx.
import type { Locale } from '../command-view.js';
import type { Primers } from '../dashboard-records-shared.js';
import { copy, type Copy } from './copy.js';
import { append, fill, node } from './dom.js';

export type Primer = NonNullable<Primers['primers']>[number];
export type PrimerCandidate = NonNullable<Primers['candidates']>[number];

const day = (value: string | null, locale: Locale, t: Copy): string => value ? new Date(value).toLocaleDateString(locale) : t.primerNever;

const titled = (className: string, text: string, title: string): HTMLElement => {
  const element = node('span', className, text);
  element.setAttribute('title', title);
  return element;
};

const card = (question: string, meta: Array<HTMLElement | false>, more: HTMLElement | null = null): HTMLElement => append(
  node('div', 'card memory-card'),
  append(node('div', 'memory-card-body'), node('div', 'card-title', question), append(node('div', 'card-meta'), ...meta), more));

export const primerCard = (primer: Primer, locale: Locale): HTMLElement => {
  const t = copy[locale];
  return card(primer.question, [
    node('span', primer.status === 'active' ? 'pill green' : 'pill', primer.status),
    node('span', 'pill', fill(t.primerSupport, { count: primer.totalSupport === null ? '—' : new Intl.NumberFormat(locale).format(primer.totalSupport) })),
    titled('pill', fill(t.primerSeen, { date: day(primer.lastObservedAt, locale, t) }), t.primerSeenTitle),
    titled('pill', fill(t.primerRefreshed, { date: day(primer.answerRefreshedAt, locale, t) }), t.primerRefreshedTitle),
  ], node('div', 'primer-answer', primer.answer || t.primerNoAnswer));
};

export const candidateCard = (candidate: PrimerCandidate, locale: Locale): HTMLElement => {
  const t = copy[locale];
  const session = candidate.sessionId;
  const short = session === null ? '—' : session.length > 14 ? `${session.slice(0, 8)}…${session.slice(-4)}` : session;
  const { compartmentStart: start, compartmentEnd: end } = candidate;
  return card(candidate.question, [
    node('span', 'pill blue', t.primerCandidate),
    titled('pill', fill(t.primerSeen, { date: day(candidate.sourceMessageTime, locale, t) }), t.primerObservedTitle),
    titled('', fill(t.primerSession, { session: short }), session ?? ''),
    // As in the dashboard, a range that starts at 0 is not shown.
    Boolean(start && end) && node('span', 'primer-range', fill(t.primerCompartments, { start: start!, end: end! })),
  ]);
};
