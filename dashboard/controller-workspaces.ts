// The Workspaces view.
import { workspacesSchema, type Workspaces } from '../dashboard-records-shared.js';
import { parseDto } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { append, node } from './dom.js';
import { createResource } from './resource.js';
import { workspacesStyles } from './styles-workspaces.js';
import { renderWorkspaces } from './view-workspaces.js';
import type { ViewFactory } from './view.js';

export const workspacesView: ViewFactory = (page) => {
  const element = node('div', 'mc-view mcs mc-workspaces');
  const title = node('h1', 'section-title');
  const body = node('div', 'scroll-area');
  element.append(append(node('div', 'section-header'), title), body);
  const resource = createResource<Workspaces>(() => page.get('/dashboard/workspaces'), (text) => parseDto(workspacesSchema, text), () => page.render());
  const render = (): void => {
    title.textContent = copy[page.locale()].tabWorkspaces;
    body.replaceChildren(...renderWorkspaces(resource.data, resource.failure, page.locale()));
  };
  return { id: 'workspaces', label: () => copy[page.locale()].tabWorkspaces, element, resources: () => [resource], refreshMs: null, render, styles: workspacesStyles };
};
