// The Workspaces view.
import { workspacesSchema, type Workspaces } from '../dashboard-records-shared.js';
import { parseDto } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { append, node } from './dom.js';
import { createWorkspaceEditor } from './edit-workspaces.js';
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
  const editor = createWorkspaceEditor(page, resource, body);
  const leave = (): void => {
    editor.leave();
    resource.reset();
    body.replaceChildren();
  };
  const render = (): void => {
    title.textContent = copy[page.locale()].tabWorkspaces;
    if (page.editing.allowed()) {
      // Building the cards moves the kept fields, which takes the focus from them before they are shown.
      const focused = (document.activeElement as HTMLElement | null)?.getAttribute?.('data-focus');
      body.replaceChildren(...editor.render(resource.data, resource.failure, page.locale()));
      if (focused) body.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
      return;
    }
    if (page.editing.state.data) editor.reset();
    body.replaceChildren(...renderWorkspaces(resource.data, resource.failure, page.locale()));
  };
  return {
    id: 'workspaces', label: () => copy[page.locale()].tabWorkspaces, element,
    resources: () => [resource, ...editor.resources(), page.editing.state], refreshMs: null, leave, render, styles: workspacesStyles,
  };
};
