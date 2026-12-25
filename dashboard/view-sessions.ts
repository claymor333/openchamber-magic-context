// The rows of the session list, as in the dashboard's SessionViewer.tsx.
import type { Sessions } from '../dashboard-records-shared.js';
import type { Locale } from '../command-view.js';
import type { Session } from './controller-sessions.js';
import { copy } from './copy.js';
import { age } from './age.js';
import { append, button, fill, node } from './dom.js';
import type { Paged } from './paged.js';
import { harnessBadge } from './view-badges.js';

export const truncate = (value: string, most: number): string => value.length <= most ? value : `${value.slice(0, most - 1)}…`;

const row = (session: Session, locale: Locale, onOpen: (session: Session) => void): HTMLElement => {
  const t = copy[locale];
  const item = button('card mcp-session', '', `session:${session.id}`, () => onOpen(session));
  return append(item,
    append(node('span', 'card-title mcp-row'),
      harnessBadge(session.harness),
      node('span', 'mcp-session-title', session.title || truncate(session.id, 20)),
      session.subagent ? node('span', 'pill gray', t.sessionSubagent) : null,
      session.title ? null : node('span', 'id-text', truncate(session.id, 16))),
    node('span', 'card-meta', `${session.projectName} · ${fill(t.sessionLastActive, { age: age(session.lastActivity, locale) })}`));
};

export const renderSessionList = (list: Paged<Session, Sessions>, locale: Locale, onOpen: (session: Session) => void): HTMLElement[] => {
  const t = copy[locale];
  if (!list.data) return list.loading ? [node('div', 'empty-state', t.sessionsLoading)] : [];
  return [
    ...list.data.truncated ? [node('p', 'mcp-note', t.truncated)] : [],
    ...list.data.items.length ? list.data.items.map((session) => row(session, locale, onOpen)) : [node('div', 'empty-state', t.sessionsNone)],
  ];
};
