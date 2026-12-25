// The fixed read-only routes of the dashboard page. No route accepts a path.
import { directCacheReads } from './cache-thread.js';
import type { readCacheEvents, readCacheSessions } from './dashboard-cache.js';
import type { ServiceConfig } from './config.js';
import { cacheRoutes } from './dashboard-routes-cache.js';
import { configRoutes } from './dashboard-routes-config.js';
import { directivesRoutes } from './dashboard-routes-directives.js';
import { logsRoutes } from './dashboard-routes-logs.js';
import { projectsRoutes } from './dashboard-routes-projects.js';
import { statusRoutes } from './dashboard-routes-status.js';

type Paths = Parameters<typeof readCacheSessions>[0];
/** The two reads of the Cache view. The service runs them on their own thread. */
export type CacheReads = {
  sessions: (paths: Paths, subagents: boolean, window: number, harness: 'opencode' | 'opencode2' | null) => ReturnType<typeof readCacheSessions>;
  events: (paths: Paths, sessionId: string, window: number) => ReturnType<typeof readCacheEvents>;
};

export type Route = {
  params: Record<string, (value: string) => boolean>;
  required?: string[];
  read: (config: ServiceConfig, query: Record<string, string>, cache: CacheReads) => Promise<object>;
};

// Each view has its own dashboard-routes-<view>.ts file. To add one, spread its routes here.
const routes: Record<string, Route> = {
  ...statusRoutes, ...projectsRoutes, ...cacheRoutes, ...directivesRoutes, ...configRoutes, ...logsRoutes,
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
