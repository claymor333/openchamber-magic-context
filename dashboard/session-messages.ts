// The Messages part of a session, as in the dashboard's SessionViewer.tsx: the messages that a
// compartment covers are closed under it, and the rest follow. This is the only place that shows the
// messages of a session. They are read only when the part is opened and forgotten when the user leaves it.
import { sessionMessagesSchema, type SessionMessages } from '../dashboard-records-shared.js';
import { parseDto } from '../dashboard-shared.js';
import type { Locale } from '../command-view.js';
import { formatDateTime } from './cache-format.js';
import { copy } from './copy.js';
import { append, button, fill, node } from './dom.js';
import { createPaged } from './paged.js';
import { emptyState, failureText, waiting, type SessionPartFactory } from './session-part.js';
import { truncate } from './view-sessions.js';

type Message = NonNullable<SessionMessages['messages']>[number];

/** What scrolls the page: the content beside the menu on a wide page, the document on a narrow one. */
const pageScroller = (): Element | null => {
  const content = document.querySelector?.('.mc-content');
  return content && /auto|scroll/.test(getComputedStyle(content).overflowY) ? content : document.scrollingElement;
};

const ROLES: Record<string, string> = { user: 'blue', assistant: 'green', system: 'gray' };

/** Runs of messages under one compartment, or under none, in order. */
const segments = (messages: Message[]): { compartment: number | null; messages: Message[] }[] => {
  const runs: { compartment: number | null; messages: Message[] }[] = [];
  for (const message of messages) {
    const last = runs.at(-1);
    if (last && last.compartment === message.compartment) last.messages.push(message);
    else runs.push({ compartment: message.compartment, messages: [message] });
  }
  return runs;
};

export const messagesPart: SessionPartFactory = ({ page, session, detail, compartments }) => {
  const open = new Set<number>();
  /** The first page shows its newest message, as the dashboard does. */
  let atEnd = false;
  /** While older messages are asked for: how many were on screen. */
  let asked: number | null = null;
  /**
   * Older messages go in above the rest, so the page scrolls by their height and what was on screen
   * stays. The height is measured when they are drawn, because the user can open a group before that.
   */
  const draw = (): void => {
    const scrolled = pageScroller();
    const height = scrolled && asked !== null && (list.data?.items.length ?? 0) > asked ? scrolled.scrollHeight : null;
    page.render();
    if (scrolled && height !== null) scrolled.scrollTop += scrolled.scrollHeight - height;
  };
  const list = createPaged<Message, SessionMessages>({
    request: (before) => page.get('/dashboard/sessions/messages', { session, ...before ? { before } : {} }),
    parse: (body) => parseDto(sessionMessagesSchema, body),
    items: (body) => body.messages,
    next: (body) => body.older,
    prepend: true,
    loaded: () => {
      if (atEnd) return;
      atEnd = true;
      document.querySelector?.<HTMLElement>('[data-focus="messages-end"]')?.scrollIntoView?.({ block: 'end' });
    },
  }, draw);

  const older = async (): Promise<void> => {
    if (list.loading) return;
    asked = list.data?.items.length ?? 0;
    await list.more();
    asked = null;
  };

  const card = (message: Message, locale: Locale): HTMLElement => {
    const role = message.role.toLowerCase();
    const id = node('span', 'id-text', truncate(message.id, 16));
    id.setAttribute('title', message.id);
    return append(node('div', 'card'),
      append(node('div', 'mcp-row mcp-message-head'),
        node('span', `pill mcp-role ${ROLES[role] ?? 'purple'}`, message.role),
        node('span', 'mcp-time', message.time ? formatDateTime(Date.parse(message.time), locale) : '—'),
        id),
      node('div', role in ROLES ? 'mcp-message-text' : 'mcp-message-text other', message.text),
      message.cut ? node('div', 'card-meta', copy[locale].textCut) : null);
  };

  const group = (sequence: number, messages: Message[], locale: Locale): HTMLElement[] => {
    const t = copy[locale];
    const entry = compartments.data?.items.find((compartment) => compartment.sequence === sequence);
    const expanded = open.has(sequence);
    const head = button('card mcp-group', '', `message-compartment:${sequence}`, () => {
      if (!open.delete(sequence)) open.add(sequence);
      page.render();
    });
    head.setAttribute('aria-expanded', String(expanded));
    append(head,
      append(node('span', 'mcp-row'),
        node('span', 'pill gray', `#${sequence}`),
        node('span', 'mcp-session-title', entry?.title ?? ''),
        node('span', 'mcp-dates', fill(t.messagesGroup, { count: messages.length, start: entry?.startMessage ?? '—', end: entry?.endMessage ?? '—' }))),
      node('span', 'mcp-group-hint', expanded ? `▼ ${t.messagesGroupHide}` : `▶ ${t.messagesGroupShow}`));
    return [head, ...expanded ? messages.map((message) => card(message, locale)) : []];
  };

  return {
    id: 'messages',
    label: () => fill(copy[page.locale()].sessionMessages, { count: detail()?.messagesCount ?? '—' }),
    // The compartments give the covered messages their headings.
    resources: () => [list, compartments],
    render: () => {
      const locale = page.locale();
      const t = copy[locale];
      const before = waiting(list, locale);
      if (before) return before;
      const { items, next } = list.data!;
      if (!items.length) return [emptyState('💬', t.messagesNone)];
      const load = next ? button('btn sm mcp-older', list.loading ? t.sessionsLoadingMore : t.messagesOlder, 'messages-older', () => void older()) : null;
      const end = node('div', 'mcp-end');
      end.setAttribute('data-focus', 'messages-end');
      return [
        ...list.failure ? [node('p', 'mcp-note', failureText(list.failure, locale))] : [],
        ...load ? [load] : [],
        ...segments(items).flatMap((run) => run.compartment === null
          ? run.messages.map((message) => card(message, locale))
          : group(run.compartment, run.messages, locale)),
        end,
      ];
    },
    hide: () => {
      open.clear();
      atEnd = false;
      list.reset();
    },
    leave: () => {
      open.clear();
      atEnd = false;
      list.reset();
    },
  };
};
