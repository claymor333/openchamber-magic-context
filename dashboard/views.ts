// The pages of the menu and of the tabs, in order. Each view has its own files. To add one, add its
// factory and its icon here.
import { cacheView } from './controller-cache.js';
import { configView } from './controller-config.js';
import { directivesView } from './controller-directives.js';
import { logsView } from './controller-logs.js';
import { projectsView } from './controller-projects.js';
import { workspacesView } from './controller-workspaces.js';
import type { IconName } from './icons.js';
import type { ViewFactory } from './view.js';

export const viewFactories: ViewFactory[] = [projectsView, workspacesView, cacheView, directivesView, configView, logsView];

/** The menu icon of each view, by its id. */
export const viewIcons: Record<string, IconName> = { projects: 'folder', workspaces: 'layers', cache: 'gauge', directives: 'user', config: 'sliders', logs: 'list' };
