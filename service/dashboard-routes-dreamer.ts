// The routes of the Dreamer tab.
import { dreamerRoutes as readerRoutes } from './dashboard-dreamer.js';
import { onReadThread } from './dashboard-route-thread.js';
import type { Route } from './dashboard-routes.js';

export const dreamerRoutes: Record<string, Route> = onReadThread(readerRoutes);
