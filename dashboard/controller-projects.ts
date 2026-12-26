// The Projects view: the cards and their search box, and the page of the project that was opened.
import { parseDto, projectsSchema, type ProjectCard, type Projects } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { node, replaceKeepingFocus } from './dom.js';
import { createCardMenus } from './edit-projects.js';
import { createProjectPage } from './project-page.js';
import { createResource } from './resource.js';
import { projectStyles } from './styles-project.js';
import { renderProjects } from './view-projects.js';
import type { ViewFactory } from './view.js';

export const projectsView: ViewFactory = (page) => {
  const element = node('div', 'mc-view');
  // The search box stays in place, so typing keeps the focus and the caret.
  const search = node('input', 'mc-input') as HTMLInputElement;
  search.type = 'search';
  search.setAttribute('data-focus', 'project-search');
  search.setAttribute('data-live', '');
  const messages = node('div');
  const results = node('div', 'mc-view');
  const resource = createResource(() => page.get('/dashboard/projects'), (body) => parseDto(projectsSchema, body), () => page.render());
  let project: ReturnType<typeof createProjectPage> | null = null;
  const menus = createCardMenus(page, element, resource);

  const showCards = (): void => {
    project?.leave();
    project = null;
    element.replaceChildren(search, messages, results);
  };
  const openProject = (card: ProjectCard): void => {
    menus.close();
    project = createProjectPage(page, card, () => {
      showCards();
      page.render();
      results.querySelector?.<HTMLElement>(`[data-focus="project:${CSS.escape(card.identity)}"]`)?.focus();
      void resource.reload();
    });
    element.replaceChildren(project.element);
    page.render();
    project.focus();
    project.open();
  };
  const render = (): void => {
    if (project) return project.render();
    search.placeholder = copy[page.locale()].searchProjects;
    search.setAttribute('aria-label', copy[page.locale()].searchProjects);
    search.hidden = !resource.data;
    const message = menus.message(page.locale());
    messages.hidden = !message;
    replaceKeepingFocus(messages, ...message ? [message] : []);
    if (resource.data) return menus.draw(() => renderProjects(results, resource.data as Projects, search.value, page.locale(), openProject, menus.card));
    // Only the first read says so. A later read keeps the cards on screen.
    results.replaceChildren(...resource.loading ? [node('div', 'mc-empty', copy[page.locale()].loadingProjects)] : []);
  };
  search.addEventListener('input', render);
  element.append(search, messages, results);
  return {
    id: 'projects',
    label: () => copy[page.locale()].tabProjects,
    element,
    styles: projectStyles,
    resources: () => project ? project.resources() : [resource, page.editing.state],
    refreshMs: null,
    // As in the dashboard, leaving the Projects page closes the project.
    leave: () => {
      menus.leave();
      showCards();
    },
    render,
  };
};
