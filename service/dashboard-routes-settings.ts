// The route that the editing controls read before a change of a setting.
import { isProjectId } from './dashboard-memories.js';
import type { Route } from './dashboard-routes.js';
import { readSettings } from './dashboard-settings.js';

export const settingsRoutes: Record<string, Route> = {
  '/dashboard/settings': {
    params: {
      scope: (value) => value === 'user' || value === 'project',
      id: (value) => /^[a-f0-9]{16}$/.test(value),
      project: isProjectId,
    },
    required: ['scope'],
    read: (config, query) => readSettings(config.paths, query.scope === 'user'
      ? { scope: 'user' }
      : { scope: 'project', id: query.id, project: query.project }),
  },
};
