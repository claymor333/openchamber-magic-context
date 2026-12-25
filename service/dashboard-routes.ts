// The fixed read-only routes of the dashboard page. No route accepts a path.
import { directCacheReads } from './cache-thread.js';
import type { readCacheEvents, readCacheSessions } from './dashboard-cache.js';
import { readProjectConfig, readUserConfig } from './dashboard-config.js';
import { readDashboardStatus, readDirectives } from './dashboard-directives.js';
import { readLogs } from './dashboard-logs.js';
import { readProjects } from './dashboard-projects.js';
import type { ServiceConfig } from './config.js';

type Paths = Parameters<typeof readCacheSessions>[0];
/** The two reads of the Cache view. The service runs them on their own thread. */
export type CacheReads = {
  sessions: (paths: Paths, subagents: boolean, window: number, harness: 'opencode' | 'opencode2' | null) => ReturnType<typeof readCacheSessions>;
  events: (paths: Paths, sessionId: string, window: number) => ReturnType<typeof readCacheEvents>;
};

type Route = {
  params: Record<string, (value: string) => boolean>;
  required?: string[];
  read: (config: ServiceConfig, query: Record<string, string>, cache: CacheReads) => Promise<object>;
};

const CACHE_WINDOWS = ['200', '400', '600', '800', '1000'];

const routes: Record<string, Route> = {
  '/dashboard/status': { params: {}, read: (config) => readDashboardStatus(config.paths.magicContextDatabase) },
  '/dashboard/projects': { params: {}, read: (config) => readProjects(config.paths) },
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
  '/dashboard/config': { params: {}, read: (config) => readUserConfig(config.paths) },
  '/dashboard/config/project': {
    params: { id: (value) => /^[a-f0-9]{16}$/.test(value) },
    required: ['id'],
    read: (config, query) => readProjectConfig(config.paths, query.id!),
  },
  '/dashboard/logs': {
    params: { cursor: (value) => /^\d{1,20}-\d{1,20}-\d{1,16}$/.test(value) },
    read: (config, query) => readLogs(config.paths, query.cursor ?? null),
  },
  '/dashboard/directives': { params: {}, read: (config) => readDirectives(config.paths.magicContextDatabase) },
};

/** Null: no such route. 'invalid': a parameter is unknown, repeated, or malformed. */
export const dashboardRoute = (url: URL, config: ServiceConfig, cache: CacheReads = directCacheReads): (() => Promise<object>) | 'invalid' | null => {
  const route = Object.hasOwn(routes, url.pathname) ? routes[url.pathname] : undefined;
  if (!route) return null;
  const query: Record<string, string> = {};
  for (const [key, value] of url.searchParams) {
    if (!Object.hasOwn(route.params, key) || Object.hasOwn(query, key) || !route.params[key]!(value)) return 'invalid';
    query[key] = value;
  }
  if (route.required?.some((key) => !Object.hasOwn(query, key))) return 'invalid';
  // A broken configuration must not make the service read the default files instead.
  if (config.state === 'invalid') {
    return async () => ({ schemaVersion: 1, observedAt: new Date().toISOString(), state: 'error' });
  }
  return () => route.read(config, query, cache);
};
