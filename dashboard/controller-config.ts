// The Config view: the user file, or the files of one project.
import { createConfigEditing, type ConfigTargetName } from './config-editing.js';
import { configSchema, parseDto, projectConfigSchema, type ConfigOverview, type ProjectConfig } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { append, button, keepingScroll, node, replaceKeepingFocus } from './dom.js';
import { keepReading } from './keep-reading.js';
import { createRecoveryCopies } from './recovery-copies.js';
import { createResource } from './resource.js';
import { configEditStyles } from './styles-config-edit.js';
import { configStyles } from './styles-config.js';
import { renderConfigFile, renderConfigProjects, type ConfigPageState } from './view-config.js';
import type { ViewFactory } from './view.js';

export const configView: ViewFactory = (page) => {
  let target: 'user' | 'projects' = 'user';
  let selected = '';
  let drawn = '';
  /** The page that is on screen, for which the reading position counts. */
  let onScreen = '';
  const userState: ConfigPageState = { section: '', keys: false };
  const projectState: ConfigPageState = { section: '', keys: false };
  const element = node('div', 'mc-view mcs mc-config');
  const content = node('div', 'scroll-area');
  const overview = createResource(() => page.get('/dashboard/config'), (body) => parseDto(configSchema, body), () => page.render());
  const project = createResource(
    () => page.get('/dashboard/config/project', { id: selected }),
    (body) => parseDto(projectConfigSchema, body),
    () => page.render(),
  );

  const choose = (next: 'user' | 'projects') => {
    target = next;
    if (next === 'projects') select('');
    page.render();
  };
  const title = node('h1', 'section-title');
  const userChoice = button('tab-pill', '', 'config-user', () => choose('user'));
  const projectsChoice = button('tab-pill', '', 'config-projects', () => choose('projects'));
  const copies = createRecoveryCopies(page);
  const editing = createConfigEditing({
    page,
    changed: async () => {
      await Promise.all([overview.reloadFresh(), target === 'projects' && selected ? project.reloadFresh() : undefined]);
    },
    find: (name) => content.querySelector?.<HTMLElement>(`[data-focus="${name}"]`) ?? null,
    chosen: () => content.querySelector?.<HTMLElement>('[aria-current="page"]') ?? null,
    keep: (draw) => keepReading(content, draw),
  });
  const shown = (): ConfigTargetName | null => target === 'user' ? { scope: 'user' } : selected ? { scope: 'project', id: selected } : null;
  element.append(append(node('div', 'section-header'), title), append(node('div', 'tab-pills'), userChoice, projectsChoice), content, copies.element);

  const select = (id: string): void => {
    if (id === selected) return;
    selected = id;
    Object.assign(projectState, { section: '' });
    project.reset();
    page.render();
    if (id) void project.reload();
  };

  const mark = (choice: HTMLElement, active: boolean): void => {
    choice.className = active ? 'tab-pill active' : 'tab-pill';
    choice.setAttribute('aria-pressed', String(active));
  };

  const render = (): void => {
    copies.render();
    editing.show(shown());
    editing.render();
    const t = copy[page.locale()];
    const data = overview.data as ConfigOverview | null;
    title.textContent = t.configTitle;
    userChoice.textContent = t.configUser;
    projectsChoice.textContent = data?.projects.length ? `${t.configProjects} (${data.projects.length})` : t.configProjects;
    mark(userChoice, target === 'user');
    mark(projectsChoice, target === 'projects');
    const file = (project.data as ProjectConfig | null)?.file;
    // Redrawn only on a change, so that the page keeps its place.
    const signature = JSON.stringify([page.locale(), target, selected, data && { ...data, observedAt: '' }, file ?? null, overview.failure, project.failure,
      editing.signature()]);
    // What a write says is one more line above the settings.
    if (signature === drawn) return keepReading(content, () => editing.refresh());
    drawn = signature;
    const same = onScreen === `${target}:${selected}`;
    onScreen = `${target}:${selected}`;
    if (same) keepReading(content, () => draw(data));
    else draw(data);
  };

  const draw = (data: ConfigOverview | null): void => {
    const t = copy[page.locale()];
    const file = (project.data as ProjectConfig | null)?.file;
    /** Replaces the content. The section tabs, which scroll sideways on a narrow page, stay where they are. */
    const put = (...children: HTMLElement[]): void => {
      const scrolled = keepingScroll(content, 'config-section-index');
      replaceKeepingFocus(content, ...children);
      scrolled();
    };
    const pending = (failure: unknown) => failure ? [] : [node('div', 'empty-state', t.loading)];
    if (!data) return put(...pending(overview.failure));
    if (target === 'user') {
      put(renderConfigFile(data.user, page.locale(), userState, 'user', page.openUrl, editing.form(), editing.notices()));
      return editing.refresh();
    }
    if (!selected) return put(renderConfigProjects(data, selected, page.locale(), select));
    const back = button('btn sm config-back', t.configBack, 'config-back', () => select(''));
    put(back, ...file
      ? [renderConfigFile(file, page.locale(), projectState, 'project', page.openUrl, editing.form(), editing.notices())] : pending(project.failure));
    editing.refresh();
  };

  return {
    id: 'config',
    label: () => copy[page.locale()].tabConfig,
    element,
    resources: () => {
      editing.show(shown());
      return [overview, ...target === 'projects' && selected ? [project] : [], ...editing.resources(), copies.resource];
    },
    leave: () => {
      editing.leave();
      copies.leave();
      content.replaceChildren();
      drawn = '';
      onScreen = '';
    },
    refreshMs: null,
    render,
    styles: configStyles + configEditStyles,
  };
};
