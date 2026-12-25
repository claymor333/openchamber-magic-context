// The routes of the Memories tab.
import { memoryRoutes } from './dashboard-memories.js';
import { onReadThread } from './dashboard-route-thread.js';
import type { Route } from './dashboard-routes.js';

export const memoriesRoutes: Record<string, Route> = onReadThread(memoryRoutes);
