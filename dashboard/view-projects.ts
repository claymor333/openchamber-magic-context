import type { Locale } from '../command-view.js';
import type { ProjectCard, Projects } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { age } from './age.js';
import { append, button, fill, node, replaceKeepingFocus } from './dom.js';

type ProjectData = Pick<Projects, 'cards' | 'truncated'>;

const HARNESS: Record<string, string> = { opencode: 'OC', opencode2: 'OC2' };

const matches = (card: ProjectCard, query: string): boolean => !query
  || [card.name, card.path, card.identity, card.workspace ?? ''].some((value) => value.toLowerCase().includes(query));

export const renderProjects = (
  container: HTMLElement, data: ProjectData, query: string, locale: Locale,
  onOpen?: (card: ProjectCard) => void, onCard?: (card: ProjectCard, item: HTMLElement) => void,
): void => {
  const t = copy[locale];
  const number = (value: number | null) => value === null ? '—' : new Intl.NumberFormat(locale).format(value);
  const shown = data.cards.filter((card) => matches(card, query.trim().toLowerCase()));
  const grid = node('div', 'mc-grid');
  for (const card of shown) {
    const head = append(node('div', 'mc-item-head'), node('h3', 'mc-name', card.name),
      append(node('span'), ...card.harnesses.map((harness) => node('span', 'mc-tag', HARNESS[harness] ?? harness))));
    const item = append(node('article', 'mc-item'),
      head,
      card.workspace ? append(node('div', 'mc-meta'), node('span', 'mc-tag', card.workspace)) : null,
      append(node('div', 'mc-stats'),
        node('span', '', fill(t.sessionCount, { count: number(card.sessions) })),
        node('span', '', fill(t.memoryCount, { count: number(card.memories) }))),
      node('div', 'mc-meta', card.lastActivity ? fill(t.lastActive, { age: age(card.lastActivity, locale) }) : t.noActivity));
    item.setAttribute('title', card.path || card.identity);
    if (onOpen) {
      // One button over the whole card, so the card opens the project and its text stays text.
      const open = button('mc-open', '', `project:${card.identity}`, () => onOpen(card));
      open.setAttribute('aria-label', card.name);
      item.className = 'mc-item mc-card';
      item.append(open);
    }
    onCard?.(card, item);
    grid.append(item);
  }
  const empty = data.cards.length ? t.noProjectMatch : t.noProjects;
  replaceKeepingFocus(container, ...[
    node('div', 'mc-muted', fill(t.projectCount, { shown: number(shown.length), total: number(data.cards.length) })),
    data.truncated ? node('p', 'mc-note', t.truncated) : null,
    shown.length ? grid : node('p', 'mc-empty', empty),
  ].filter((part): part is HTMLElement => part !== null));
};
