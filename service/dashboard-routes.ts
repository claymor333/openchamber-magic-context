// The fixed read-only routes of the dashboard page. No route accepts a path.
import { directCacheReads } from './cache-thread.js';
import { asOneRead } from './database-wait.js';
import type { readCacheEvents, readCacheSessions } from './dashboard-cache.js';
import type { ServiceConfig } from './config.js';
import { cacheRoutes } from './dashboard-routes-cache.js';
import { configRoutes } from './dashboard-routes-config.js';
import { directivesRoutes } from './dashboard-routes-directives.js';
import { dreamerRoutes } from './dashboard-routes-dreamer.js';
import { logsRoutes } from './dashboard-routes-logs.js';
import { memoriesRoutes } from './dashboard-routes-memories.js';
import { primersRoutes } from './dashboard-routes-primers.js';
import { projectsRoutes } from './dashboard-routes-projects.js';
import { sessionsRoutes } from './dashboard-routes-sessions.js';
import { settingsRoutes } from './dashboard-routes-settings.js';
import { statusRoutes } from './dashboard-routes-status.js';
import { toolsRoutes } from './dashboard-routes-tools.js';
import { workspacesRoutes } from './dashboard-routes-workspaces.js';

type Paths = Parameters<typeof readCacheSessions>[0];
/** The reads that the service runs on their own thread: the Cache view and the readers of the project page. */
export type CacheReads = {
  sessions: (paths: Paths, subagents: boolean, window: number, harness: 'opencode' | 'opencode2' | null) => ReturnType<typeof readCacheSessions>;
  events: (paths: Paths, sessionId: string, window: number) => ReturnType<typeof readCacheEvents>;
  /** The read of a route that is marked `threaded`. */
  route: (pathname: string, query: Record<string, string>, config: ServiceConfig) => Promise<object>;
};

export type Route = {
  params: Record<string, (value: string) => boolean>;
  required?: string[];
  /** A read that blocks for long: it runs on the thread of the cache reads. */
  threaded?: boolean;
  read: (config: ServiceConfig, query: Record<string, string>, cache: CacheReads) => Promise<object>;
};

// Each view has its own dashboard-routes-<view>.ts file. To add one, spread its routes here.
const routes: Record<string, Route> = {
  ...statusRoutes, ...projectsRoutes, ...cacheRoutes, ...directivesRoutes, ...configRoutes, ...logsRoutes,
  ...sessionsRoutes, ...memoriesRoutes, ...dreamerRoutes, ...primersRoutes, ...workspacesRoutes, ...toolsRoutes,
  ...settingsRoutes,
};

/** Every read on the calling thread. */
export const directReads: CacheReads = {
  ...directCacheReads,
  route: (pathname, query, config) => routes[pathname]!.read(config, query, directReads),
};

/** Null: no such route. 'invalid': a parameter is unknown, repeated, or malformed. */
export const dashboardRoute = (url: URL, config: ServiceConfig, cache: CacheReads = directReads): (() => Promise<object>) | 'invalid' | null => {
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
  return () => asOneRead(() => route.threaded ? cache.route(url.pathname, query, config) : route.read(config, query, cache));
};
