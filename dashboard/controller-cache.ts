// The Cache view: its reads, its choices and when it reads again.
import { cacheEventsSchema, cacheSessionsSchema, parseDto, type CacheEvent, type CacheEvents, type CacheSessions } from '../dashboard-shared.js';
import { cardsFitting } from './cache-format.js';
import { eventsDue, pollInterval } from './cache-poll.js';
import { copy } from './copy.js';
import { node, replaceKeepingFocus } from './dom.js';
import { createResource } from './resource.js';
import { cacheStyles } from './styles-cache.js';
import { renderCacheCards, renderCacheToolbar, renderChart, renderTurns, type CacheHarness, type ChartSession } from './view-cache.js';
import type { View, ViewFactory } from './view.js';

export const cacheView: ViewFactory = (page) => {
  let selected = '';
  // The selected card stays named when newer sessions push it out of the list.
  let shown: ChartSession = { id: '', title: '', harness: 'opencode2' };
  let expanded = new Set<string>();
  let step = '';
  let limit = 200;
  let harness: CacheHarness = '';
  // The dashboard lists unmanaged sessions of other tools only. Every OpenCode session is managed.
  let unmanaged = false;
  let subagents = false;
  let paused = false;
  // After a filter change, the selection moves when the new list no longer holds it.
  let refiltered = false;
  let fits = 0;
  const drawn = new Map<HTMLElement, string>();
  const element = node('div', 'mcd');
  const toolbar = node('div');
  const cards = node('div');
  const chart = node('div');
  const turns = node('div', 'scroll-area');
  turns.setAttribute('data-scroll', 'turns');
  element.append(toolbar, cards, chart, turns);

  const sessions = createResource(
    () => page.get('/dashboard/cache/sessions', { limit: String(limit), ...subagents ? { subagents: '1' } : {}, ...harness ? { harness } : {} }),
    (body) => parseDto(cacheSessionsSchema, body),
    () => onSessions(),
  );
  const events = createResource(
    () => page.get('/dashboard/cache/events', { session: selected, limit: String(limit) }),
    (body) => parseDto(cacheEventsSchema, body),
    () => page.render(),
  );

  const select = (sessionId: string): void => {
    if (sessionId === selected) return;
    selected = sessionId;
    expanded = new Set();
    step = '';
    events.reset();
    page.render();
    if (selected) void events.reload();
  };
  const onSessions = (): void => {
    const list = (sessions.data as CacheSessions | null)?.sessions;
    if (list && !sessions.loading) {
      const top = (list.find((card) => !card.subagent) ?? list[0])?.id ?? '';
      const gone = refiltered && !list.some((card) => card.id === selected);
      refiltered = false;
      // With no session to select, the view still has to say what the read found.
      if ((!selected || gone) && top !== selected) return select(top);
    }
    page.render();
  };
  const refilter = (): void => {
    refiltered = true;
    sessions.reset();
    page.render();
    void sessions.reload();
  };

  const handlers = {
    limit: (next: number) => {
      limit = next;
      sessions.reset();
      events.reset();
      page.render();
      void page.load(view);
    },
    harness: (next: CacheHarness) => { harness = next; refilter(); },
    unmanaged: () => { unmanaged = !unmanaged; page.render(); },
    subagents: () => { subagents = !subagents; refilter(); },
    pause: () => {
      paused = !paused;
      page.render();
    },
  };

  const show = (event: CacheEvent): void => {
    step = event.id;
    expanded = new Set(expanded).add(event.turn);
    page.render();
    const target = turns.querySelector<HTMLElement>(`[data-step="${CSS.escape(event.id)}"]`)
      ?? turns.querySelector<HTMLElement>(`[data-turn="${CSS.escape(event.turn)}"]`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const toggle = (turn: string): void => {
    expanded = new Set(expanded);
    if (!expanded.delete(turn)) expanded.add(turn);
    page.render();
  };

  /**
   * Redraws a part only when what it shows changed, so that a read each second does not close a
   * menu or a tooltip. Sideways scrolling is kept, and a timeline at its newest end stays there.
   */
  const redraw = (part: HTMLElement, signature: unknown, child: () => HTMLElement): void => {
    const next = JSON.stringify([page.locale(), signature]);
    if (drawn.get(part) === next) return;
    drawn.set(part, next);
    const before = part.querySelector<HTMLElement>('[data-scroll]');
    const left = before && before.scrollLeft + before.clientWidth < before.scrollWidth - 2 ? before.scrollLeft : null;
    replaceKeepingFocus(part, child());
    const after = part.querySelector<HTMLElement>('[data-scroll]');
    if (after) after.scrollLeft = left ?? (after.getAttribute('data-scroll') === 'timeline' ? after.scrollWidth : 0);
  };

  const render = (): void => {
    const list = (sessions.data as CacheSessions | null)?.sessions;
    const loaded = (events.data as CacheEvents | null)?.events;
    const card = list?.find((candidate) => candidate.id === selected);
    if (card) shown = { id: card.id, title: card.title, harness: card.harness };
    else if (shown.id !== selected) shown = { ...shown, id: selected, title: '' };
    const state = { limit, harness, unmanaged, subagents, paused };
    redraw(toolbar, state, () => renderCacheToolbar(state, page.locale(), handlers));
    const count = cardsFitting(fits);
    redraw(cards, [list, selected, count], () => renderCacheCards(list?.slice(0, count) ?? [], selected, page.locale(), select));
    redraw(chart, [shown, loaded, step], () => renderChart(shown, loaded ?? [], step, page.locale(), show));
    // "No cache events" is a claim about a read, so it waits for one. The notice reports a failed read.
    const table = loaded || (list && !selected) ? 'read' : (selected ? events : sessions).failure ? 'failed' : 'reading';
    redraw(turns, [loaded, [...expanded], step, table], () => {
      if (table === 'read') return renderTurns(loaded ?? [], { expanded, step }, page.locale(), toggle);
      return node('div', table === 'reading' ? 'empty-state' : '', table === 'reading' ? copy[page.locale()].loadingEvents : '');
    });
  };

  new ResizeObserver(([entry]) => {
    const width = Math.round(entry!.contentRect.width);
    if (width === fits || !width) return;
    fits = width;
    page.render();
  }).observe(cards);

  /** Events are read again only when the selected session moved, as the dashboard does. */
  let seen = '';
  const poll = async (): Promise<void> => {
    await sessions.reload();
    if (!selected) return;
    const card = (sessions.data as CacheSessions | null)?.sessions.find((candidate) => candidate.id === selected);
    const activity = card ? `${selected} ${limit} ${card.lastActivity}` : '';
    const sinceRead = Date.now() - (events.readAt?.getTime() ?? 0);
    if (!eventsDue({ loading: events.loading, hasData: Boolean(events.data), activity, seen, sinceRead })) return;
    const readAt = events.readAt;
    await events.reload();
    // A read that was never sent fails nothing and brings nothing.
    if (!events.failure && events.readAt !== readAt) seen = activity;
  };

  const view: View = {
    id: 'cache',
    label: () => copy[page.locale()].tabCache,
    element,
    resources: () => selected ? [sessions, events] : [sessions],
    get refreshMs() { return pollInterval(document.hasFocus()); },
    paused: () => paused,
    poll,
    render,
    styles: cacheStyles,
  };
  return view;
};
