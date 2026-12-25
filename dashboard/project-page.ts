// One project: the back button, the header, the tab bar, and the open tab. As in the dashboard's
// ProjectDetail.tsx.
import type { ProjectCard } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { button, node, replaceKeepingFocus, useStyles } from './dom.js';
import type { ProjectTab } from './project-tab.js';
import { projectTabs } from './project-tabs.js';
import type { Page } from './view.js';
import { harnessBadge } from './view-badges.js';

export const createProjectPage = (page: Page, project: ProjectCard, onBack: () => void) => {
  const element = node('div', 'mcp');
  const bar = node('div', 'project-detail-bar');
  const body = node('div', 'project-detail-body');
  element.append(bar, body);
  const tabs = projectTabs.map((create) => create(page, project));
  tabs.forEach((tab) => useStyles(tab.styles));
  let active: ProjectTab = tabs[0]!;

  const load = (): void => {
    for (const resource of active.resources()) if (!resource.data) void resource.reload();
  };
  const open = (tab: ProjectTab): void => {
    if (tab === active) return;
    active.leave?.();
    active = tab;
    page.render();
    load();
  };

  const renderBar = (): void => {
    const t = copy[page.locale()];
    const back = button('btn sm', '←', 'project-back', onBack);
    back.setAttribute('title', t.backToProjects);
    back.setAttribute('aria-label', t.backToProjects);
    const title = node('span', 'project-detail-title', project.name);
    title.setAttribute('title', project.path || project.identity);
    const workspace = project.workspace ? node('span', 'pill indigo', `🗂 ${project.workspace}`) : null;
    workspace?.setAttribute('title', t.workspaceTitle);
    const nav = node('div', 'project-detail-tabs');
    nav.append(...tabs.map((tab) => {
      const item = button(tab === active ? 'project-tab active' : 'project-tab', tab.label(), `project-tab:${tab.id}`, () => open(tab));
      item.setAttribute('aria-current', tab === active ? 'page' : 'false');
      return item;
    }));
    replaceKeepingFocus(bar, ...[back, title, ...project.harnesses.map(harnessBadge), workspace, nav].filter((part): part is HTMLElement => part !== null));
  };

  return {
    element,
    resources: () => active.resources(),
    open: load,
    render: (): void => {
      bar.hidden = active.fullPage?.() ?? false;
      renderBar();
      if (body.children[0] !== active.element) body.replaceChildren(active.element);
      active.render();
    },
    /** Forgets everything that the tabs read and empties the page. */
    leave: (): void => {
      tabs.forEach((tab) => tab.leave?.());
      element.replaceChildren();
    },
    focus: (): void => bar.querySelector?.<HTMLElement>('[data-focus="project-back"]')?.focus(),
  };
};
