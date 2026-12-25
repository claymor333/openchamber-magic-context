// The routes of the Workspaces view.
import { workspaceRoutes } from './dashboard-workspaces.js';
import { onReadThread } from './dashboard-route-thread.js';
import type { Route } from './dashboard-routes.js';

export const workspacesRoutes: Record<string, Route> = onReadThread(workspaceRoutes);
