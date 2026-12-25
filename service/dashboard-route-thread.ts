import type { Route } from './dashboard-routes.js';

/** Marks reads that block: their queries are synchronous, so they run on the thread of the cache reads. */
export const onReadThread = (routes: Record<string, Route>): Record<string, Route> =>
  Object.fromEntries(Object.entries(routes).map(([pathname, route]) => [pathname, { ...route, threaded: true }]));
