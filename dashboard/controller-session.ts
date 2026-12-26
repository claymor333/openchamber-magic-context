// One opened session: the back button and title, its part tabs, the header card, and the open part.
// As in the dashboard's SessionViewer.tsx, the Compartments part opens first.
import { sessionDetailSchema } from '../dashboard-records-shared.js';
import { parseDto } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { append, button, keepingFocus, keepingScroll, node, replaceKeepingFocus } from './dom.js';
import { createResource } from './resource.js';
import { compartmentList, compartmentsPart } from './session-compartments.js';
import { factsPart, notesPart } from './session-facts-notes.js';
import { historianPart } from './session-historian.js';
import { messagesPart } from './session-messages.js';
import { metaPart } from './session-meta.js';
import { emptyState, type PartContext, type SessionPart, type SessionPartFactory } from './session-part.js';
import type { Session } from './controller-sessions.js';
import type { Page } from './view.js';
import { harnessBadge } from './view-badges.js';
import { truncate } from './view-sessions.js';

/** The parts in the order of the dashboard. */
const PARTS: SessionPartFactory[] = [compartmentsPart, messagesPart, factsPart, notesPart, historianPart, metaPart];

export const createSession = (page: Page, row: Session, onBack: () => void) => {
  const element = node('div', 'mcp-session-view');
  const header = createResource(
    () => page.get('/dashboard/sessions/detail', { session: row.id }),
    (body) => parseDto(sessionDetailSchema, body),
    () => page.render(),
  );
  const context: PartContext = { page, session: row.id, header, detail: () => header.data?.session ?? null, compartments: compartmentList(page, row.id) };
  const parts = PARTS.map((create) => create(context));
  let active: SessionPart = parts[0]!;

  const load = (): void => {
    for (const resource of [header, ...active.resources()]) if (!resource.data) void resource.reload();
  };
  const select = (part: SessionPart): void => {
    if (part === active) return;
    active.hide?.();
    active = part;
    page.render();
    load();
  };

  const render = (): void => {
    const locale = page.locale();
    const t = copy[locale];
    const detail = context.detail();
    const back = button('btn sm', '←', 'session-back', onBack);
    back.setAttribute('title', t.sessionBack);
    back.setAttribute('aria-label', t.sessionBack);
    const top = append(node('div', 'section-header'),
      back,
      harnessBadge(detail?.harness ?? row.harness),
      node('h2', 'mcp-heading', detail?.title || row.title || truncate(row.id, 20)));
    if (header.data && !detail) return replaceKeepingFocus(element, top, emptyState('🔍', t.sessionNotFound));
    const tabs = append(node('div', 'tab-pills'), ...parts.map((part) => {
      const item = button(part === active ? 'tab-pill active' : 'tab-pill', part.label(), `part:${part.id}`, () => select(part));
      item.setAttribute('aria-pressed', String(part === active));
      return item;
    }));
    tabs.setAttribute('aria-label', t.sessionParts);
    // Read before the part is built: an open note field moves to its new card, and loses the focus there.
    const draw = keepingFocus();
    // A table of a part scrolls sideways on a narrow page.
    const scrolled = keepingScroll(element, 'mcp-scroll');
    const summary = append(node('div', 'card mcp-summary'),
      append(node('div', 'mcp-row'), harnessBadge(detail?.harness ?? row.harness), node('span', 'card-title', detail?.projectName ?? row.projectName)),
      node('div', 'id-text selectable', row.id),
      // The dashboard builds this from the session's ID, title, and folder, so a found session has it.
      detail ? node('span', 'pill gray mcp-json', t.sessionJson) : null);
    draw(element, ...[top, tabs, summary, active.strip?.() ?? null, append(node('div', 'list-gap mcp-part'), ...active.render())]
      .filter((child): child is HTMLElement => child !== null));
    scrolled();
  };

  return {
    element,
    // The read time line of the page takes the first one. A part is read when it is first shown and the
    // header may be read again later, so the data that was read longest ago goes first.
    // The editing setting stays last, so that the line shows the read time of the data.
    resources: () => {
      const data = [header, ...active.resources()].filter((resource) => resource !== page.editing.state)
        .sort((a, b) => (a.readAt?.getTime() ?? Number.MAX_VALUE) - (b.readAt?.getTime() ?? Number.MAX_VALUE));
      return active.resources().includes(page.editing.state) ? [...data, page.editing.state] : data;
    },
    open: load,
    render,
    leave: (): void => {
      header.reset();
      context.compartments.reset();
      parts.forEach((part) => part.leave());
      element.replaceChildren();
    },
    focus: (): void => element.querySelector?.<HTMLElement>('[data-focus="session-back"]')?.focus(),
  };
};
