// The routes of the Logs view.
import { readLogs } from './dashboard-logs.js';
import type { Route } from './dashboard-routes.js';

export const logsRoutes: Record<string, Route> = {
  '/dashboard/logs': {
    params: { cursor: (value) => /^\d{1,20}-\d{1,20}-\d{1,16}(-\d{1,16})?(,\d{1,20}-\d{1,20}-\d{1,16}(-\d{1,16})?){0,15}$/.test(value) },
    read: (config, query) => readLogs(config.paths, query.cursor ?? null),
  },
};
