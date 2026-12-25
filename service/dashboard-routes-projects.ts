// The routes of the Projects view.
import { readProjects } from './dashboard-projects.js';
import type { Route } from './dashboard-routes.js';

export const projectsRoutes: Record<string, Route> = {
  '/dashboard/projects': { params: {}, read: (config) => readProjects(config.paths) },
};
