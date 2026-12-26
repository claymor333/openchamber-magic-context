// The Dreamer tab of a project: the schedules of its tasks, its last 50 runs, and the memories that
// an opened run changed.
import { dreamerSchema, dreamRunChangesSchema, dreamRunsSchema, type Dreamer, type DreamRunChanges, type DreamRuns } from '../dashboard-records-shared.js';
import { parseDto } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { append, node, replaceKeepingFocus } from './dom.js';
import { createDreamerEditing } from './dreamer-editing.js';
import type { ProjectTabFactory } from './project-tab.js';
import { createResource, type Resource } from './resource.js';
import { dreamerStyles } from './styles-dreamer.js';
import { renderProject, runTable } from './view-dreamer.js';

export const dreamerTab: ProjectTabFactory = (page, project) => {
  const query = { project: project.identity };
  const render = () => page.render();
  const state = createResource<Dreamer>(() => {
    // The schedules are read again on Refresh: a run that is opened again then reads again too.
    forgetClosed();
    return page.get('/dashboard/dreamer', query);
  }, (body) => parseDto(dreamerSchema, body), render);
  const runs = createResource<DreamRuns>(() => page.get('/dashboard/dreamer/runs', query), (body) => parseDto(dreamRunsSchema, body), render);

  const element = node('div', 'mcp-tab mcp-dreamer');
  const editing = createDreamerEditing({
    page, project, changed: () => void state.reloadFresh(),
    find: (name) => element.querySelector?.<HTMLElement>(`[data-focus="${name}"]`) ?? null,
  });

  /** The run whose memory changes are open, and what was read of each run. */
  let opened: number | null = null;
  const details = new Map<number, Resource<DreamRunChanges>>();
  const detailOf = (run: number): Resource<DreamRunChanges> => {
    let detail = details.get(run);
    if (!detail) {
      detail = createResource<DreamRunChanges>(() => page.get('/dashboard/dreamer/changes', { run: String(run) }), (body) => parseDto(dreamRunChangesSchema, body), render);
      details.set(run, detail);
    }
    return detail;
  };
  const forgetClosed = (): void => {
    for (const [run, detail] of details) {
      if (run === opened) continue;
      detail.reset();
      details.delete(run);
    }
  };
  const toggle = (run: number): void => {
    opened = opened === run ? null : run;
    const detail = opened === null ? null : detailOf(opened);
    // A failed read is not repeated by opening the run again. Retry does that.
    if (detail && !detail.data && !detail.failure) void detail.reload();
    page.render();
  };

  // These stay in place, so that the run table keeps its sideways scroll position.
  const top = node('div');
  const notice = node('div');
  const history = node('div', 'category-header');
  const scroll = node('div', 'mcp-scroll');
  const idle = node('div');
  element.append(editing.kept, top, editing.element, notice, history, scroll, idle);

  const retry = (): void => {
    // The Retry button goes while the changes are read, so the focus moves to the button of the run.
    scroll.querySelector?.<HTMLElement>(`[data-focus="run:${opened}"]`)?.focus({ preventScroll: true });
    void detailOf(opened!).reload();
  };

  /** Why there is nothing to show of a list, or nothing while it is not read. */
  const unavailable = (resource: Resource<{ state: string }>): string => {
    const t = copy[page.locale()];
    if (resource.failure) return resource.failure === 'missing' ? t.missing : resource.failure === 'unsupported' ? t.unsupported : t.unavailable;
    return resource.data ? t.unavailable : '';
  };
  const emptyState = (mark: string, title: string, ...hint: string[]): HTMLElement => {
    const small = hint.length ? node('span', 'dreamer-hint') : null;
    if (small) small.append(...hint.map((part, index) => node(index === 1 ? 'code' : 'span', '', part)));
    return append(node('div', 'empty-state'), node('span', 'empty-state-icon', mark), node('span', '', title), small);
  };

  const renderState = (): void => {
    const t = copy[page.locale()];
    const list = state.data?.projects;
    if (!list) {
      const reason = unavailable(state);
      top.replaceChildren(...reason ? [node('p', 'mcp-note dreamer-note', reason)] : []);
      return;
    }
    replaceKeepingFocus(top,
      ...state.data!.truncated ? [node('p', 'mcp-note dreamer-note', t.dreamerCut)] : [],
      ...list.flatMap((entry) => renderProject(entry, project, runs.data?.runs ?? [], page.locale(), editing)));
  };

  const renderRuns = (): void => {
    const t = copy[page.locale()];
    const list = runs.data?.runs;
    const reason = list ? '' : unavailable(runs);
    notice.replaceChildren(...!list
      ? runs.loading ? [node('div', 'empty-state', t.dreamerLoading)] : reason ? [node('p', 'mcp-note dreamer-note', reason)] : []
      : [
        ...runs.data!.truncated ? [node('p', 'mcp-note dreamer-note', t.dreamerCut)] : [],
        ...list.length ? [] : [emptyState('🌙', t.dreamerNoRuns, t.dreamerNoRunsHint)],
      ]);
    history.hidden = !list?.length;
    scroll.hidden = history.hidden;
    history.replaceChildren(...list?.length ? [node('span', '', t.dreamerHistory), node('span', 'category-count', `(${list.length})`)] : []);
    const detail = opened === null ? null : { id: opened, detail: detailOf(opened), retry };
    replaceKeepingFocus(scroll, ...list?.length ? [runTable(list, detail, page.locale(), toggle)] : []);
  };

  /** Said only when every part was read and holds nothing. */
  const renderIdle = (): void => {
    const t = copy[page.locale()];
    const lease = state.data?.lease;
    const none = state.data?.projects?.length === 0 && runs.data?.runs?.length === 0 && lease && !lease.holder && !lease.lastRunAt;
    const [before = '', after = ''] = t.dreamerIdleHint.split('{command}');
    idle.replaceChildren(...none ? [emptyState('🌙', t.dreamerIdle, before, '/ctx-dream', after)] : []);
  };

  return {
    id: 'dreamer',
    label: () => copy[page.locale()].tabDreamer,
    element,
    styles: dreamerStyles,
    // The read time line of the page takes the first one, so the data that was read longest ago goes first.
    resources: () => [
      ...[state, runs, ...opened === null ? [] : [detailOf(opened)], ...editing.resources()]
        .sort((a, b) => (a.readAt?.getTime() ?? Number.MAX_VALUE) - (b.readAt?.getTime() ?? Number.MAX_VALUE)),
      page.editing.state,
    ],
    render: () => {
      renderState();
      renderRuns();
      renderIdle();
      editing.render();
    },
    leave: () => {
      opened = null;
      details.forEach((detail) => detail.reset());
      details.clear();
      state.reset();
      runs.reset();
      editing.leave();
      for (const part of [top, notice, history, scroll, idle]) part.replaceChildren();
    },
  };
};
