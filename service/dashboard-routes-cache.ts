// The routes of the Cache view.
import type { Route } from './dashboard-routes.js';

const CACHE_WINDOWS = ['200', '400', '600', '800', '1000'];

export const cacheRoutes: Record<string, Route> = {
  '/dashboard/cache/sessions': {
    params: {
      subagents: (value) => value === '1',
      limit: (value) => CACHE_WINDOWS.includes(value),
      harness: (value) => value === 'opencode' || value === 'opencode2',
    },
    read: (config, query, cache) => cache.sessions(config.paths, query.subagents === '1', Number(query.limit ?? CACHE_WINDOWS[0]),
      (query.harness ?? null) as 'opencode' | 'opencode2' | null),
  },
  '/dashboard/cache/events': {
    params: {
      session: (value) => /^[A-Za-z0-9_-]{1,128}$/.test(value),
      limit: (value) => CACHE_WINDOWS.includes(value),
    },
    required: ['session'],
    read: (config, query, cache) => cache.events(config.paths, query.session!, Number(query.limit ?? CACHE_WINDOWS[0])),
  },
};
