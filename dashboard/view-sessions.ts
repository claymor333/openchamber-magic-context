// The rows of the session list, as in the dashboard's SessionViewer.tsx.
import type { Sessions } from '../dashboard-records-shared.js';
import type { Locale } from '../command-view.js';
import type { Session } from './controller-sessions.js';
import { copy } from './copy.js';
import { append, fill, node, relativeTime } from './dom.js';
import type { Paged } from './paged.js';
import { harnessBadge } from './view-badges.js';

export const truncate = (value: string, most: number): string => value.length <= most ? value : `${value.slice(0, most - 1)}…`;

const row = (session: Session, locale: Locale): HTMLElement => {
  const t = copy[locale];
  const item = node('div', 'card mcp-session');
  return append(item,
    append(node('div', 'card-title mcp-row'),
      harnessBadge(session.harness),
      node('span', 'mcp-session-title', session.title || truncate(session.id, 20)),
      session.subagent ? node('span', 'pill gray', t.sessionSubagent) : null,
      session.title ? null : node('span', 'id-text', truncate(session.id, 16))),
    node('div', 'card-meta', `${session.projectName} · ${fill(t.sessionLastActive, { age: relativeTime(session.lastActivity, locale) })}`));
};

export const renderSessionList = (list: Paged<Session, Sessions>, locale: Locale): HTMLElement[] => {
  const t = copy[locale];
  if (!list.data) return list.loading ? [node('div', 'empty-state', t.sessionsLoading)] : [];
  return [
    ...list.data.truncated ? [node('p', 'mcp-note', t.truncated)] : [],
    ...list.data.items.length ? list.data.items.map((session) => row(session, locale)) : [node('div', 'empty-state', t.sessionsNone)],
  ];
};
