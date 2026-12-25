// The Historian part of a session: the table of runs of the dashboard's SessionViewer.tsx. The number
// and time formats are those of its historian-format.ts. It reads nothing but the session header.
import type { Locale } from '../command-view.js';
import { formatDateTime } from './cache-format.js';
import { copy } from './copy.js';
import { append, button, fill, node } from './dom.js';
import { emptyState, failureText, waiting, type Detail, type SessionPartFactory } from './session-part.js';

type Run = NonNullable<Detail['historian']>[number];

const short = (tokens: number): string => {
  if (Math.abs(tokens) < 1000) return Math.round(tokens).toLocaleString('en');
  const [value, unit] = Math.abs(tokens) < 1_000_000 ? [tokens / 1000, 'k'] : [tokens / 1_000_000, 'm'];
  return `${value.toFixed(1).replace(/\.0$/, '')}${unit}`;
};

const duration = (run: Run): string => run.startedAt && run.endedAt
  ? `${(Math.max(0, Date.parse(run.endedAt) - Date.parse(run.startedAt)) / 1000).toFixed(1)} s`
  : '—';

export const historianPart: SessionPartFactory = ({ page, detail, header }) => {
  /** The run whose error is shown. */
  let open: number | null = null;

  const row = (run: Run, locale: Locale): HTMLElement[] => {
    const t = copy[locale];
    const name = node('td', '', run.parent ? `↳ ${run.subagent}` : run.subagent);
    if (run.task === 'fallback' || run.task === 'fallback-session') {
      const fallback = node('span', 'pill gray historian-fallback', t.historianFallback);
      fallback.setAttribute('title', run.task === 'fallback-session' ? t.historianFallbackSession : t.historianFallbackConfigured);
      name.append(fallback);
    }
    const tokens = node('td', 'historian-tokens', fill(t.historianInOut, { input: short(run.input), output: short(run.output) }));
    tokens.setAttribute('title', fill(t.historianTokenTitle, {
      input: run.input.toLocaleString(locale), output: run.output.toLocaleString(locale),
      read: run.cacheRead.toLocaleString(locale), write: run.cacheWrite.toLocaleString(locale),
    }));
    const error = node('td', 'historian-error-cell', run.error ? undefined : '—');
    const expanded = open === run.id;
    if (run.error) {
      const show = button('historian-error-icon', '!', `run-error:${run.id}`, () => {
        open = expanded ? null : run.id;
        page.render();
      });
      show.setAttribute('title', run.error);
      show.setAttribute('aria-label', `${t.historianError}: ${run.error}`);
      show.setAttribute('aria-expanded', String(expanded));
      error.append(show);
    }
    const line = append(node('tr'),
      node('td', '', run.startedAt ? formatDateTime(Date.parse(run.startedAt), locale) : '—'),
      name,
      node('td', '', `${run.provider || '—'} / ${run.model || '—'}`),
      node('td', '', run.status === 'timed_out' ? t.historianTimedOut : run.status === 'empty' ? t.historianEmpty : run.status),
      node('td', '', duration(run)),
      tokens,
      error);
    if (!expanded || !run.error) return [line];
    // A row below the run, so that touch and keyboard can read the error without a hover card.
    const cell = append(node('td'), node('div', 'historian-error-text', run.error));
    cell.setAttribute('colspan', '7');
    return [line, append(node('tr'), cell)];
  };

  return {
    id: 'historian',
    label: () => fill(copy[page.locale()].sessionHistorian, { count: detail()?.historian?.length ?? '—' }),
    resources: () => [],
    render: () => {
      const locale = page.locale();
      const t = copy[locale];
      const before = waiting(header, locale);
      if (before) return before;
      const runs = detail()!.historian;
      if (!runs) return [node('div', 'empty-state', failureText('unsupported', locale))];
      if (!runs.length) return [emptyState('📜', t.historianNone)];
      const head = append(node('tr'), ...[t.historianStarted, t.historianSubagent, t.historianModel, t.historianStatus, t.historianDuration,
        t.historianTokens, t.historianError].map((text) => node('th', '', text)));
      const table = append(node('table', 'kv-table historian-table'),
        append(node('thead'), head),
        append(node('tbody'), ...runs.flatMap((run) => row(run, locale))));
      return [
        ...detail()!.historianTruncated ? [node('p', 'mcp-note', t.truncated)] : [],
        append(node('div', 'mcp-scroll'), table),
      ];
    },
    leave: () => {
      open = null;
    },
  };
};
