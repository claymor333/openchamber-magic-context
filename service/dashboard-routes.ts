// The fixed read-only routes of the dashboard page. No route accepts a path.
import { readDashboardStatus, readDirectives } from './dashboard-directives.js';
import { readProjects } from './dashboard-projects.js';
import type { ServiceConfig } from './config.js';

type Route = {
  params: Record<string, (value: string) => boolean>;
  read: (config: ServiceConfig, query: Record<string, string>) => Promise<object>;
};

const routes: Record<string, Route> = {
  '/dashboard/status': { params: {}, read: (config) => readDashboardStatus(config.paths.magicContextDatabase) },
  '/dashboard/projects': { params: {}, read: (config) => readProjects(config.paths) },
  '/dashboard/directives': { params: {}, read: (config) => readDirectives(config.paths.magicContextDatabase) },
};

/** Null: no such route. 'invalid': a parameter is unknown, repeated, or malformed. */
export const dashboardRoute = (url: URL, config: ServiceConfig): (() => Promise<object>) | 'invalid' | null => {
  const route = Object.hasOwn(routes, url.pathname) ? routes[url.pathname] : undefined;
  if (!route) return null;
  const query: Record<string, string> = {};
  for (const [key, value] of url.searchParams) {
    if (!Object.hasOwn(route.params, key) || Object.hasOwn(query, key) || !route.params[key]!(value)) return 'invalid';
    query[key] = value;
  }
  // A broken configuration must not make the service read the default files instead.
  if (config.state === 'invalid') {
    return async () => ({ schemaVersion: 1, observedAt: new Date().toISOString(), state: 'error' });
  }
  return () => route.read(config, query);
};
