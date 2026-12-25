// The routes of the Primers tab.
import { primerRoutes } from './dashboard-primers.js';
import { onReadThread } from './dashboard-route-thread.js';
import type { Route } from './dashboard-routes.js';

export const primersRoutes: Record<string, Route> = onReadThread(primerRoutes);
