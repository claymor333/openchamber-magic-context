// The routes of the User directives view.
import { readDirectives } from './dashboard-directives.js';
import type { Route } from './dashboard-routes.js';

export const directivesRoutes: Record<string, Route> = {
  '/dashboard/directives': { params: {}, read: (config) => readDirectives(config.paths.magicContextDatabase) },
};
