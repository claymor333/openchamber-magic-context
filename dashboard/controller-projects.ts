// The Projects view: the cards and their search box.
import { parseDto, projectsSchema, type Projects } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { node } from './dom.js';
import { createResource } from './resource.js';
import { renderProjects } from './view-projects.js';
import type { ViewFactory } from './view.js';

export const projectsView: ViewFactory = (page) => {
  const element = node('div', 'mc-view');
  // The search box stays in place, so typing keeps the focus and the caret.
  const search = node('input', 'mc-input') as HTMLInputElement;
  search.type = 'search';
  const results = node('div', 'mc-view');
  const resource = createResource(() => page.get('/dashboard/projects'), (body) => parseDto(projectsSchema, body), () => page.render());
  const render = (): void => {
    search.placeholder = copy[page.locale()].searchProjects;
    search.setAttribute('aria-label', copy[page.locale()].searchProjects);
    search.hidden = !resource.data;
    if (resource.data) return renderProjects(results, resource.data as Projects, search.value, page.locale());
    // Only the first read says so. A later read keeps the cards on screen.
    results.replaceChildren(...resource.loading ? [node('div', 'mc-empty', copy[page.locale()].loadingProjects)] : []);
  };
  search.addEventListener('input', render);
  element.append(search, results);
  return { id: 'projects', label: () => copy[page.locale()].tabProjects, element, resources: () => [resource], refreshMs: null, render };
};
