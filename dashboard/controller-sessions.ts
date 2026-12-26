// The Sessions tab: the filters and the session list of one project, or the session that was opened.
import { sessionsSchema, type Sessions } from '../dashboard-records-shared.js';
import { parseDto } from '../dashboard-shared.js';
import { createSession } from './controller-session.js';
import { copy } from './copy.js';
import { node, replaceKeepingFocus } from './dom.js';
import { createPaged } from './paged.js';
import type { ProjectTabFactory } from './project-tab.js';
import { sessionStyles } from './styles-sessions.js';
import { renderSessionList } from './view-sessions.js';

export type Session = NonNullable<Sessions['sessions']>[number];

const SEARCH_DELAY_MS = 300;
/** The route refuses a longer search. */
const SEARCH_MOST = 200;

export const sessionsTab: ProjectTabFactory = (page, project) => {
  const element = node('div', 'mcp-tab');
  let search = '';
  let harness = '';
  let subagents = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  // The filter controls and the end of the list stay in place, so they keep the focus and the observer.
  const searchInput = node('input', 'search-input') as HTMLInputElement;
  searchInput.type = 'text';
  searchInput.setAttribute('data-focus', 'session-search');
  searchInput.setAttribute('data-live', '');
  searchInput.maxLength = SEARCH_MOST;
  const harnessSelect = node('select', 'mcp-select') as HTMLSelectElement;
  harnessSelect.setAttribute('data-focus', 'session-harness');
  const harnessOptions = ['', 'opencode', 'opencode2'].map((value) => {
    const option = node('option') as HTMLOptionElement;
    option.value = value;
    return option;
  });
  harnessSelect.append(...harnessOptions);
  const subagentBox = node('input', 'tri-checkbox') as HTMLInputElement;
  subagentBox.type = 'checkbox';
  subagentBox.setAttribute('data-focus', 'session-subagents');
  const subagentText = node('span');
  const subagentLabel = node('label', 'mcp-check');
  subagentLabel.append(subagentBox, subagentText);
  const filters = node('div', 'filter-bar');
  filters.append(searchInput, harnessSelect, subagentLabel);
  const results = node('div', 'list-gap');
  const end = node('div', 'mcp-end');
  element.append(filters, results, end);

  let observer: IntersectionObserver | null = null;
  /** An observer reports once when it starts, so this asks again while the end stays on screen. */
  const watchEnd = (): void => {
    if (typeof IntersectionObserver === 'undefined') return;
    observer ??= new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void list.more();
    // `scrollMargin` is for the content of a wide page, which scrolls. Not every type library has it yet.
    }, { rootMargin: '200px', scrollMargin: '200px' } as IntersectionObserverInit);
    observer.unobserve(end);
    observer.observe(end);
  };

  const list = createPaged<Session, Sessions>({
    request: (offset) => page.get('/dashboard/sessions', {
      project: project.identity, offset: offset ?? '0',
      ...search ? { search } : {}, ...harness ? { harness } : {}, ...subagents ? { subagents: '1' } : {},
    }),
    parse: (body) => parseDto(sessionsSchema, body),
    items: (body) => body.sessions,
    next: (body, loaded) => body.hasMore ? String(loaded) : null,
    truncated: (body) => body.truncated,
    loaded: watchEnd,
  }, () => page.render());

  let session: ReturnType<typeof createSession> | null = null;
  const closeSession = (): void => {
    session?.leave();
    session = null;
    element.replaceChildren(filters, results, end);
  };
  const openSession = (row: Session): void => {
    session = createSession(page, row, () => {
      closeSession();
      page.render();
      results.querySelector?.<HTMLElement>(`[data-focus="session:${row.id}"]`)?.focus();
    });
    element.replaceChildren(session.element);
    page.render();
    session.focus();
    session.open();
  };

  const filter = (): void => {
    list.reset();
    void list.reload();
  };
  searchInput.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      // Half of a two-unit character at the cut is not sent.
      const typed = searchInput.value.trim().slice(0, SEARCH_MOST).replace(/[\uD800-\uDBFF]$/, '');
      if (search === typed) return;
      search = typed;
      filter();
    }, SEARCH_DELAY_MS);
  });
  harnessSelect.addEventListener('change', () => {
    harness = harnessSelect.value;
    filter();
  });
  subagentBox.addEventListener('change', () => {
    subagents = subagentBox.checked;
    filter();
  });

  return {
    id: 'sessions',
    label: () => copy[page.locale()].tabSessions,
    element,
    styles: sessionStyles,
    resources: () => session ? session.resources() : [list],
    // As in the dashboard, an opened session takes the whole page.
    fullPage: () => session !== null,
    render: () => {
      if (session) return session.render();
      const t = copy[page.locale()];
      searchInput.placeholder = t.sessionSearch;
      searchInput.setAttribute('aria-label', t.sessionSearch);
      harnessSelect.setAttribute('aria-label', t.sessionHarness);
      harnessOptions[0]!.textContent = t.sessionHarnessAll;
      harnessOptions[1]!.textContent = 'OpenCode';
      harnessOptions[2]!.textContent = 'OpenCode 2';
      subagentText.textContent = t.sessionSubagents;
      subagentBox.setAttribute('aria-label', t.sessionShowSubagents);
      replaceKeepingFocus(results, ...renderSessionList(list, page.locale(), openSession));
      end.textContent = !list.data ? '' : list.loading && list.data.next ? t.sessionsLoadingMore
        : !list.data.next && list.data.items.length ? t.sessionsNoMore : '';
    },
    leave: () => {
      clearTimeout(timer);
      observer?.disconnect();
      closeSession();
      list.reset();
      results.replaceChildren();
    },
  };
};
