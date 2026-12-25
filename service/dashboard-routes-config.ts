// The routes of the Config view.
import { readProjectConfig, readUserConfig } from './dashboard-config.js';
import type { Route } from './dashboard-routes.js';

export const configRoutes: Record<string, Route> = {
  '/dashboard/config': { params: {}, read: (config) => readUserConfig(config.paths) },
  '/dashboard/config/project': {
    params: { id: (value) => /^[a-f0-9]{16}$/.test(value) },
    required: ['id'],
    read: (config, query) => readProjectConfig(config.paths, query.id!),
  },
};
