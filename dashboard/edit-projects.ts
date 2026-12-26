// The workspace menu on a project card, with editing on: ProjectCardMenu.tsx and
// workspace-menu-options.ts of dashboard v0.21.7 (MIT License, see THIRD_PARTY_NOTICES.md). The
// dashboard's submenu is one list here, which also fits a narrow page, and a move is one write.
import type { ProjectCard, Projects } from '../dashboard-shared.js';
import { parseDto } from '../dashboard-base-shared.js';
import { workspacesSchema, type Workspaces } from '../dashboard-records-shared.js';
import type { Locale } from '../command-view.js';
import { confirmDialog } from './confirm.js';
import { copy } from './copy.js';
import { append, button, fill, node } from './dom.js';
import { writeMessage, type WriteResult } from './editing.js';
import { createResource, type Resource } from './resource.js';
import type { Page } from './view.js';

type Workspace = NonNullable<Workspaces['workspaces']>[number];

/** `root` is the element of the view, and `cards` what the cards show. */
export const createCardMenus = (page: Page, root: HTMLElement, cards: Resource<Projects>) => {
  const workspaces = createResource(() => page.get('/dashboard/workspaces'), (body) => parseDto(workspacesSchema, body), () => page.render());
  /** The card whose menu is open. */
  let menu: ProjectCard | null = null;
  let refused: { result: WriteResult; identity: string } | null = null;
  let busy = false;
  /** How often the user left the view. */
  let left = 0;
  /** The open menu and its button, as drawn last. */
  let drawn: HTMLElement | null = null;
  let opener: HTMLElement | null = null;

  const triggerKey = (identity: string): string => `project-menu:${identity}`;
  const find = (key: string): HTMLElement | null => root.querySelector<HTMLElement>(`[data-focus="${CSS.escape(key)}"]`);
  const focusOn = (key: string): void => find(key)?.focus({ preventScroll: true });
  const items = (): HTMLElement[] => drawn ? [...drawn.children as unknown as HTMLElement[]].filter((item) => item.getAttribute('role')?.startsWith('menuitem')) : [];

  const outside = (event: Event): void => {
    const target = event.target as Node;
    if (!drawn?.contains(target) && !opener?.contains(target)) close();
  };
  /** Forgets the list that was read, with its names. */
  const drop = (): void => {
    if (!menu) return;
    menu = null;
    // Also off the page, so that no name of a workspace stays in a view that is not open.
    drawn?.remove();
    drawn = null;
    opener = null;
    workspaces.reset();
    document.removeEventListener?.('mousedown', outside);
  };
  const close = (): void => {
    drop();
    page.render();
  };
  const open = (card: ProjectCard): void => {
    if (busy) return;
    drop();
    menu = card;
    document.addEventListener?.('mousedown', outside);
    if (!card.home) void workspaces.reload();
    page.render();
    items()[0]?.focus();
  };

  const currentOf = (card: ProjectCard, list: Workspace[]): Workspace | undefined =>
    list.find((workspace) => workspace.members.some((member) => member.identity === card.identity));

  const move = async (card: ProjectCard, target: Workspace, current: Workspace | undefined): Promise<void> => {
    const t = copy[page.locale()];
    const key = triggerKey(card.identity);
    close();
    focusOn(key);
    const names = { project: card.name, name: target.name };
    if (!await confirmDialog(current ? {
      title: fill(t.pwMoveTitle, names),
      lines: [fill(t.pwMoveLeave, { from: current.name, to: target.name }), t.wsDeleteSessions, t.pwMoveUndo],
      confirm: t.pwMoveConfirm, cancel: t.wsCancel,
    } : {
      title: fill(t.pwAddTitle, names),
      lines: [fill(t.pwAddShare, names), t.wsDeleteSessions, t.pwAddUndo],
      confirm: t.wsAdd, cancel: t.wsCancel,
    })) return;
    if (busy) return;
    busy = true;
    refused = null;
    page.render();
    const visit = left;
    const result = await page.editing.write('workspace-move', {
      identity: card.identity,
      to: { id: target.id, version: target.version },
      ...current ? { from: { id: current.id, version: current.version } } : {},
    });
    busy = false;
    if (result.kind !== 'done') refused = { result, identity: card.identity };
    page.render();
    // A closed view reads nothing; the next visit reads. It is closed when nothing was read since the user left.
    if (left !== visit && !cards.data && !cards.loading) return;
    await cards.reloadFresh();
    if (left !== visit) return;
    // The changed card may be hidden by the search now.
    const focused = document.activeElement as HTMLElement | null;
    if (!focused || focused === document.body || (focused.getAttribute('data-focus') === key && !root.contains(focused))) {
      focusOn(find(key) ? key : 'project-search');
    }
  };

  const onMenuKey = (event: KeyboardEvent): void => {
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const to = event.key === 'ArrowDown' ? (at + 1) % all.length : event.key === 'ArrowUp' ? (at <= 0 ? all.length : at) - 1
      : event.key === 'Home' ? 0 : event.key === 'End' ? all.length - 1 : null;
    if (to !== null) {
      event.preventDefault();
      all[to]?.focus();
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      event.stopPropagation?.();
      const key = triggerKey(menu!.identity);
      close();
      focusOn(key);
    }
  };

  const note = (card: ProjectCard, text: string): HTMLElement => {
    const line = node('div', 'mc-menu-note', text);
    line.setAttribute('role', 'menuitem');
    line.setAttribute('aria-disabled', 'true');
    line.setAttribute('tabindex', '-1');
    line.setAttribute('data-focus', `project-note:${card.identity}`);
    return line;
  };

  const targets = (card: ProjectCard): HTMLElement[] => {
    const t = copy[page.locale()];
    if (card.home) return [note(card, t.pwHome)];
    const list = workspaces.data?.workspaces;
    if (!list) return [note(card, workspaces.failure || workspaces.data ? t.pwFailed : t.wsLoading)];
    if (!list.length) return [note(card, t.pwNone)];
    const current = currentOf(card, list);
    // A cut list may not have the workspace that the project leaves. A whole list is newer than the card.
    const unknown = !current && card.workspace !== null && workspaces.data?.truncated === true;
    const name = current?.members.find((member) => member.identity === card.identity)?.name ?? card.name;
    return list.map((workspace) => {
      const here = workspace === current;
      const clash = !here && workspace.members.some((member) => member.name === name);
      const blocked = here || clash || unknown || !workspace.version || (current !== undefined && !current.version);
      const item = button('mc-menu-item', '', `project-target:${card.identity}:${workspace.id}`, () => {
        if (!blocked) void move(card, workspace, current);
      });
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', String(here));
      item.setAttribute('aria-disabled', String(blocked));
      if (here) item.setAttribute('title', t.pwCurrent);
      const hint = clash ? fill(t.pwClash, { name }) : blocked && !here ? t.wsCut : null;
      return append(item, node('span', 'mc-menu-check', here ? '✓' : ''), append(node('span', 'mc-menu-text'),
        node('span', '', workspace.name), hint ? node('span', 'mc-menu-hint', hint) : null));
    });
  };

  return {
    /** Puts the menu button, and the open menu, on a card. */
    card: (card: ProjectCard, item: HTMLElement): void => {
      if (!page.editing.allowed()) return;
      const t = copy[page.locale()];
      const label = card.workspace ? t.pwMove : t.pwAdd;
      item.className += ' has-menu';
      const shown = menu?.identity === card.identity;
      const trigger = button('mc-menu-button', '⋯', triggerKey(card.identity), () => {
        if (menu?.identity === card.identity) close();
        else open(card);
      });
      trigger.setAttribute('aria-haspopup', 'menu');
      trigger.setAttribute('aria-expanded', String(shown));
      trigger.setAttribute('aria-disabled', String(busy));
      trigger.setAttribute('aria-label', `${label}: ${card.name}`);
      item.append(trigger);
      item.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        open(card);
      });
      item.addEventListener('keydown', (event) => {
        const key = event as KeyboardEvent;
        if (!(key.key === 'ContextMenu' || (key.shiftKey && key.key === 'F10'))) return;
        key.preventDefault();
        open(card);
      });
      if (!shown) return;
      const panel = node('div', 'mc-menu');
      panel.setAttribute('role', 'menu');
      panel.setAttribute('aria-label', label);
      append(panel, node('div', 'mc-menu-title', label), ...targets(card),
        card.home ? null : node('div', 'mc-menu-note', t.wsDeleteSessions));
      panel.addEventListener('keydown', (event) => onMenuKey(event as KeyboardEvent));
      // A click in the menu is not a click on the card.
      panel.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        event.stopPropagation?.();
      });
      item.append(panel);
      drawn = panel;
      opener = trigger;
    },
    /** Draws with `cardsDrawn`, and keeps the focus in the menu when its list changed. */
    draw: (cardsDrawn: () => void): void => {
      if (!page.editing.allowed()) drop();
      const focused = (document.activeElement as HTMLElement | null)?.getAttribute?.('data-focus');
      cardsDrawn();
      if (menu && focused === `project-note:${menu.identity}` && !find(focused)) items()[0]?.focus();
    },
    /** Why the last move was refused. It stays above the cards, whatever the search shows. */
    message: (locale: Locale): HTMLElement | null => {
      if (!refused) return null;
      const t = copy[locale];
      const { identity } = refused;
      const dismiss = button('mc-button', '✕', 'project-dismiss', () => {
        refused = null;
        page.render();
        focusOn(find(triggerKey(identity)) ? triggerKey(identity) : 'project-search');
      });
      dismiss.setAttribute('aria-label', t.wsDismiss);
      const line = append(node('div', 'mc-project-error'), node('span', '', writeMessage(refused.result, locale) ?? ''), dismiss);
      line.setAttribute('role', 'alert');
      return line;
    },
    close: drop,
    /** The user opens another view. A message that the user saw goes; one of a write that still runs comes later. */
    leave: (): void => {
      left += 1;
      drop();
      refused = null;
      // The cards are old when the write ends; the next visit reads them again.
      if (busy) cards.reset();
    },
  };
};
