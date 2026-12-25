// The Cache view: its reads, its choices and when it reads again.
import { toolEventsSchema, toolSessionsSchema, type Tool, type ToolEvents } from '../dashboard-records-shared.js';
import { cacheEventsSchema, cacheSessionsSchema, parseDto, type CacheEvent, type CacheEvents } from '../dashboard-shared.js';
import { cardsFitting } from './cache-format.js';
import { eventsDue, pollInterval } from './cache-poll.js';
import { copy } from './copy.js';
import { node, replaceKeepingFocus } from './dom.js';
import { askLater } from './request-queue.js';
import { createResource } from './resource.js';
import { cacheStyles } from './styles-cache.js';
import { renderCacheCards, renderCacheToolbar, renderChart, renderScanNotes, renderTurns, type CacheHarness, type ChartSession, type Harness, type ListedCard } from './view-cache.js';
import type { View, ViewFactory } from './view.js';

/** The key of the Show unmanaged choice among what OpenChamber keeps for the extension. */
const SHOW_UNMANAGED = 'cache.showUnmanaged';
/** How long the first list waits for that choice. A host that answers later is followed then. */
const STORAGE_WAIT = 1_000;

const isTool = (harness: CacheHarness): harness is Tool => harness === 'claude_code' || harness === 'codex';
/** Times are ISO strings, so they sort as text. A session without one goes last. */
const newestFirst = (a: ListedCard, b: ListedCard): number => (b.lastActivity ?? '').localeCompare(a.lastActivity ?? '');

export const cacheView: ViewFactory = (page) => {
  let selected = '';
  let selectedHarness: Harness = 'opencode2';
  // The selected card stays named when newer sessions push it out of the list.
  let shown: ChartSession = { id: '', title: '', harness: 'opencode2' };
  let expanded = new Set<string>();
  let step = '';
  let limit = 200;
  let harness: CacheHarness = '';
  // Only sessions of other tools can be unmanaged. Every OpenCode session is managed.
  let unmanaged = false;
  let chosen = false;
  let recalled: Promise<void> | undefined;
  let subagents = false;
  let paused = false;
  // After a filter change, the selection moves when the new list no longer holds it.
  let refiltered = false;
  let fits = 0;
  // The user opened another view. Drawing this one again ends that.
  let left = false;
  const drawn = new Map<HTMLElement, string>();
  const element = node('div', 'mcd');
  const toolbar = node('div');
  const cards = node('div');
  const scan = node('div');
  const chart = node('div');
  const turns = node('div', 'scroll-area');
  turns.setAttribute('data-scroll', 'turns');
  element.append(toolbar, cards, scan, chart, turns);

  // The OpenCode sessions, and those of Claude Code and Codex, which are read from their session files.
  const sessions = createResource(
    () => page.get('/dashboard/cache/sessions', { limit: String(limit), ...subagents ? { subagents: '1' } : {}, ...harness ? { harness } : {} }),
    (body) => parseDto(cacheSessionsSchema, body),
    () => onSessions(),
  );
  /**
   * Reads the kept Show unmanaged choice once, before the first list that it changes, and does not
   * hold that list longer than `STORAGE_WAIT`. A choice made in the meantime stands, and a host that
   * keeps nothing leaves it off.
   */
  const recall = (): Promise<void> => recalled ??= new Promise((done) => {
    let late = false;
    const giveUp = setTimeout(() => { late = true; done(); }, STORAGE_WAIT);
    const answered = (value: unknown): void => {
      clearTimeout(giveUp);
      if (!chosen && value === true) {
        unmanaged = true;
        // The list was asked for with the choice off. A view that was left reads it on return.
        if (late) {
          tools.reset();
          if (!left && lists().includes(tools)) void tools.reload();
        }
        page.render();
      }
      done();
    };
    void page.storage.get(SHOW_UNMANAGED).then(answered, () => answered(undefined));
  });
  const tools = createResource(
    async () => {
      const ask = askLater();
      await recall();
      return ask(() => page.get('/dashboard/cache/tools', { window: String(limit), ...unmanaged ? { unmanaged: '1' } : {}, ...isTool(harness) ? { harness } : {} }));
    },
    (body) => {
      const read = parseDto(toolSessionsSchema, body);
      // Neither tool keeps sessions here. That is no failed read, and the view says nothing about it.
      return read?.state === 'missing' ? { ...read, state: 'ready' as const, sessions: [] } : read;
    },
    () => onSessions(),
  );
  const events = createResource<CacheEvents | ToolEvents>(
    () => isTool(selectedHarness)
      ? page.get('/dashboard/cache/tools/events', { harness: selectedHarness, session: selected, limit: String(limit) })
      : page.get('/dashboard/cache/events', { session: selected, limit: String(limit) }),
    (body) => {
      if (!isTool(selectedHarness)) return parseDto(cacheEventsSchema, body);
      const read = parseDto(toolEventsSchema, body);
      // The session folder of the tool was removed. As for its list, that is no failed read.
      return read?.state === 'missing' ? { ...read, state: 'ready' as const, events: [] } : read;
    },
    () => onSessions(),
  );

  /** The lists that the Harness choice can show. */
  const lists = () => isTool(harness) ? [tools] : harness ? [sessions] : [sessions, tools];

  /** Both lists as one, newest activity first. Null until one of them was read. */
  const listed = (): ListedCard[] | null => {
    const read = lists();
    if (!read.some((resource) => resource.data)) return null;
    const openCode: ListedCard[] = read.includes(sessions) ? sessions.data?.sessions ?? [] : [];
    const others: ListedCard[] = (read.includes(tools) ? tools.data?.sessions ?? [] : []).map((card) => ({
      id: card.id, harness: card.harness, title: card.folder, subagent: false, lastActivity: card.lastActivity,
      events: card.events, busts: card.busts, ratio: card.ratio, neutral: card.neutral, managed: card.managed,
    }));
    return [...openCode, ...others].sort(newestFirst);
  };

  /** Two tools can use the same session ID, so a session is named by both. */
  const isSelected = (card: ListedCard): boolean => card.id === selected && card.harness === selectedHarness;
  const select = (sessionId: string, of: Harness): void => {
    if (sessionId === selected && of === selectedHarness) return;
    selected = sessionId;
    selectedHarness = of;
    expanded = new Set();
    step = '';
    events.reset();
    page.render();
    if (selected) void events.reload();
  };
  /**
   * Whether the selected session is gone: each list is complete and lacks it, and its steps were
   * read and there are none. One that newer sessions pushed out of a list has its steps, and stays.
   */
  const gone = (list: ListedCard[]): boolean => selected !== '' && !list.some(isSelected)
    && lists().every((resource) => resource.data && !resource.failure)
    && !(lists().includes(tools) && tools.data?.pendingFiles)
    && !events.loading && !events.failure && events.data?.events.length === 0;
  /** After a read of a list or of the steps: selects the newest session where one is due. */
  const onSessions = (): void => {
    const list = listed();
    // The newest session of all is known only when no list is still being read.
    if (list && !lists().some((resource) => resource.loading)) {
      const top = list.find((card) => !card.subagent) ?? list[0];
      const failed = lists().some((resource) => resource.failure);
      const replaced = refiltered && !failed && !list.some(isSelected);
      if (!failed) refiltered = false;
      // With no session to select, the view still has to say what the read found.
      // `select` does nothing when the newest session is the selected one.
      if (!selected || replaced || gone(list)) {
        if (top || selected) return select(top?.id ?? '', top?.harness ?? 'opencode2');
      }
    }
    page.render();
  };
  // One storage write at a time, since two that are open together can end in either order.
  let storing: Promise<unknown> = Promise.resolve();
  /** Keeps the choice as dashboard v0.21.7 does. Where OpenChamber refuses, it lasts until the page closes. */
  const keepUnmanaged = (on: boolean): void => {
    storing = storing
      .then(() => on ? page.storage.set(SHOW_UNMANAGED, true) : page.storage.delete(SHOW_UNMANAGED))
      .catch(() => undefined);
  };
  const refilter = (): void => {
    refiltered = true;
    sessions.reset();
    tools.reset();
    page.render();
    for (const resource of lists()) void resource.reload();
  };

  const handlers = {
    limit: (next: number) => {
      limit = next;
      sessions.reset();
      tools.reset();
      events.reset();
      page.render();
      void page.load(view);
    },
    harness: (next: CacheHarness) => { harness = next; refilter(); },
    unmanaged: () => {
      chosen = true;
      unmanaged = !unmanaged;
      keepUnmanaged(unmanaged);
      refilter();
    },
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
    left = false;
    const list = listed();
    const loaded = events.data?.events;
    const card = list?.find(isSelected);
    if (card) shown = { id: card.id, title: card.title, harness: card.harness };
    else if (shown.id !== selected || shown.harness !== selectedHarness) shown = { id: selected, harness: selectedHarness, title: '' };
    const state = { limit, harness, unmanaged, subagents, paused };
    redraw(toolbar, state, () => renderCacheToolbar(state, page.locale(), handlers));
    const count = cardsFitting(fits);
    redraw(cards, [list, selected, selectedHarness, count], () =>
      renderCacheCards(list?.slice(0, count) ?? [], { id: selected, harness: selectedHarness }, page.locale(), select));
    const read = lists().includes(tools) ? tools.data : null;
    const pending = Boolean(read?.pendingFiles);
    const truncated = Boolean(read?.truncated);
    redraw(scan, [pending, truncated], () => renderScanNotes(pending, truncated, page.locale()));
    redraw(chart, [shown, loaded, step], () => renderChart(shown, loaded ?? [], step, page.locale(), show));
    // "No cache events" is a claim about a read, so it waits for one. The notice reports a failed read.
    // With no session selected, the claim needs every list that the Harness choice can show.
    const table = loaded || (!selected && lists().every((resource) => resource.data)) ? 'read'
      : (selected ? events.failure : lists().some((resource) => resource.failure)) ? 'failed' : 'reading';
    // While files are unread, a session without steps may only not be read yet.
    const unread = table === 'read' && pending && !loaded?.length && (!selected || isTool(selectedHarness));
    redraw(turns, [loaded, [...expanded], step, table, unread], () => {
      if (unread) return node('div');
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
    await Promise.all(lists().map((resource) => resource.reload()));
    if (!selected) return;
    const card = listed()?.find(isSelected);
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
    resources: () => selected ? [...lists(), events] : lists(),
    get refreshMs() { return pollInterval(document.hasFocus()); },
    paused: () => paused,
    leave: () => { left = true; },
    poll,
    render,
    styles: cacheStyles,
  };
  return view;
};
