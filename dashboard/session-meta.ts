// The Meta part of a session: the stored meta values, the Magic Context overhead, and the context token
// breakdown, as in the dashboard's SessionViewer.tsx. It reads nothing but the session header.
import type { Locale } from '../command-view.js';
import { copy } from './copy.js';
import { append, fill, node } from './dom.js';
import { failureText, waiting, type Detail, type SessionPartFactory } from './session-part.js';
import { truncate } from './view-sessions.js';

const table = (rows: [string, HTMLElement | string, string?][]): HTMLElement =>
  append(node('table', 'kv-table'), append(node('tbody'), ...rows.map(([name, value, title]) => {
    const cell = typeof value === 'string' ? node('td', '', value) : append(node('td'), value);
    if (title) cell.setAttribute('title', title);
    return append(node('tr'), node('td', '', name), cell);
  })));

const metaTable = (detail: Detail, locale: Locale): HTMLElement => {
  const t = copy[locale];
  const meta = detail.meta!;
  const number = (value: number | null): string => value === null ? '—' : value.toLocaleString(locale);
  const yesNo = (value: boolean | null): string => value === null ? '—' : value ? t.metaYes : t.metaNo;
  const ttl = meta.cacheTtl?.trim() ?? '';
  const hash = node('span', 'id-text', meta.systemPromptHash ? truncate(meta.systemPromptHash, 16) : '—');
  hash.setAttribute('title', meta.systemPromptHash ?? '');
  return table([
    [t.metaSessionId, node('span', 'id-text selectable', detail.id)],
    [t.metaCounter, meta.counter === null ? '—' : String(meta.counter)],
    [t.metaContext, meta.contextPercentage === null ? '—' : `${meta.contextPercentage.toFixed(1)}%`],
    [t.metaInput, number(meta.inputTokens)],
    [t.metaNewWork, number(meta.newWorkTokens)],
    [t.metaTotalInput, number(meta.totalInputTokens)],
    [t.metaCacheTtl, !ttl ? '—' : ttl === '-1' || ttl.toLowerCase() === 'never' ? t.metaNever : ttl],
    [t.metaNudge, number(meta.nudgeTokens)],
    [t.metaHistorianRuns, number(detail.historianRuns)],
    [t.metaSubagent, yesNo(meta.isSubagent)],
    [t.metaCompartmentWip, yesNo(meta.compartmentInProgress)],
    [t.metaMemoryBlocks, number(meta.memoryBlocks)],
    [t.metaSystemHash, hash],
  ]);
};

const overheadCard = (detail: Detail, locale: Locale): HTMLElement => {
  const t = copy[locale];
  return append(node('div', 'card'),
    node('div', 'card-title', t.overheadTitle),
    table(detail.overhead!.map((row) => [
      row.subagent,
      fill(t.overheadRow, { input: row.input.toLocaleString(locale), output: row.output.toLocaleString(locale), calls: row.invocations }),
      `cache ${row.cacheRead.toLocaleString(locale)}/${row.cacheWrite.toLocaleString(locale)}`,
    ])));
};

const breakdownCard = (tokens: NonNullable<Detail['tokens']>, locale: Locale): HTMLElement => {
  const t = copy[locale];
  const total = tokens.totalInput;
  const share = (value: number): number => total > 0 ? (value / total) * 100 : 0;
  const parts = [
    ['system', t.tokenSystem, tokens.systemPrompt, null],
    ['compartments', t.tokenCompartments, tokens.compartments, tokens.compartmentCount],
    ['facts', t.tokenFacts, tokens.facts, tokens.factCount],
    ['memories', t.tokenMemories, tokens.memories, tokens.memoryCount],
    ['conversation', t.tokenConversation, tokens.conversation, null],
  ] as const;
  const bar = append(node('div', 'mcp-breakdown'), ...parts.filter(([, , value]) => value > 0).map(([name, , value]) => {
    const percent = share(value);
    const segment = node('div', `mcp-segment mcp-tone ${name}`, percent > 8 ? `${percent.toFixed(0)}%` : '');
    segment.style.width = `${Number(percent.toFixed(2))}%`;
    return segment;
  }));
  const line = (name: string | null, label: string, count: number | null, value: string, percent: string | null): HTMLElement =>
    append(node('div', name ? 'mcp-legend-row' : 'mcp-legend-row total'),
      name ? node('span', `mcp-swatch mcp-tone ${name}`) : null,
      append(node('span', 'mcp-legend-label'), node('span', '', label), count === null ? null : node('span', 'mcp-muted', `(${count})`)),
      append(node('span', 'num'), node('span', '', value), percent === null ? null : node('span', 'mcp-muted', `(${percent}%)`)));
  return append(node('div', 'card'),
    node('div', 'card-title', t.tokenTitle),
    bar,
    ...parts.map(([name, label, value, count]) => line(name, label, count, value.toLocaleString(locale), share(value).toFixed(1))),
    line(null, t.tokenTotal, null, total.toLocaleString(locale), null));
};

export const metaPart: SessionPartFactory = ({ page, detail, header }) => ({
  id: 'meta',
  label: () => copy[page.locale()].sessionMeta,
  resources: () => [],
  render: () => {
    const locale = page.locale();
    const t = copy[locale];
    const before = waiting(header, locale);
    if (before) return before;
    const session = detail()!;
    const unreadable = (): HTMLElement => node('div', 'empty-state', failureText('unsupported', locale));
    const meta = session.meta ? metaTable(session, locale) : session.unavailable.includes('meta') ? unreadable() : null;
    const overhead = session.overhead?.length ? overheadCard(session, locale) : null;
    const tokens = session.tokens ? breakdownCard(session.tokens, locale)
      : session.unavailable.includes('tokens') ? unreadable() : node('div', 'empty-state', t.tokenNone);
    return [meta, overhead, tokens].filter((part): part is HTMLElement => part !== null);
  },
  leave: () => {},
});
