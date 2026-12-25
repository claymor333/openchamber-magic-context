// The routes of the status line.
import { readDashboardStatus } from './dashboard-directives.js';
import type { Route } from './dashboard-routes.js';

export const statusRoutes: Record<string, Route> = {
  '/dashboard/status': { params: {}, read: (config) => readDashboardStatus(config.paths.magicContextDatabase) },
};
