// The top tabs of the page, in order. Each view has its own files. To add one, add its factory here.
import { cacheView } from './controller-cache.js';
import { configView } from './controller-config.js';
import { directivesView } from './controller-directives.js';
import { logsView } from './controller-logs.js';
import { projectsView } from './controller-projects.js';
import type { ViewFactory } from './view.js';

export const viewFactories: ViewFactory[] = [projectsView, cacheView, directivesView, configView, logsView];
