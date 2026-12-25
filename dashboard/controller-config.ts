// The Config view: the user file, or the files of one project.
import { configSchema, parseDto, projectConfigSchema, type ConfigOverview, type ProjectConfig } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { append, button, node, replaceKeepingFocus } from './dom.js';
import { createResource } from './resource.js';
import { configStyles } from './styles-config.js';
import { renderConfigFile, renderConfigProjects } from './view-config.js';
import type { ViewFactory } from './view.js';

export const configView: ViewFactory = (page) => {
  let target: 'user' | 'projects' = 'user';
  let selected = '';
  let drawn = '';
  const element = node('div', 'mc-view');
  const content = node('div', 'mc-view');
  const overview = createResource(() => page.get('/dashboard/config'), (body) => parseDto(configSchema, body), () => page.render());
  const project = createResource(
    () => page.get('/dashboard/config/project', { id: selected }),
    (body) => parseDto(projectConfigSchema, body),
    () => page.render(),
  );

  const choose = (next: 'user' | 'projects') => {
    target = next;
    page.render();
  };
  const userChoice = button('mc-choice', '', 'config-user', () => choose('user'));
  const projectsChoice = button('mc-choice', '', 'config-projects', () => choose('projects'));
  element.append(append(node('div', 'mc-choices'), userChoice, projectsChoice), content);

  const select = (id: string): void => {
    if (id === selected) return;
    selected = id;
    project.reset();
    page.render();
    void project.reload();
  };

  const render = (): void => {
    const t = copy[page.locale()];
    userChoice.textContent = t.configUser;
    projectsChoice.textContent = t.configProjects;
    userChoice.setAttribute('aria-pressed', String(target === 'user'));
    projectsChoice.setAttribute('aria-pressed', String(target === 'projects'));
    const data = overview.data as ConfigOverview | null;
    const file = (project.data as ProjectConfig | null)?.file;
    // Redrawn only on a change, so that an open description stays open.
    const signature = JSON.stringify([page.locale(), target, selected, data && { ...data, observedAt: '' }, file ?? null]);
    if (signature === drawn) return;
    drawn = signature;
    if (!data) return replaceKeepingFocus(content);
    if (target === 'user') return replaceKeepingFocus(content, renderConfigFile(data.user, page.locale()));
    replaceKeepingFocus(content, renderConfigProjects(data, selected, page.locale(), select), ...selected && file ? [renderConfigFile(file, page.locale())] : []);
  };

  return {
    id: 'config',
    label: () => copy[page.locale()].tabConfig,
    element,
    resources: () => target === 'projects' && selected ? [overview, project] : [overview],
    refreshMs: null,
    render,
    styles: configStyles,
  };
};
