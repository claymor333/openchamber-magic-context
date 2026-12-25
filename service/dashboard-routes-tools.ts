// The routes of the Claude Code and Codex sessions.
import { toolCacheRoutes } from './dashboard-tool-cache.js';
import { onReadThread } from './dashboard-route-thread.js';
import type { Route } from './dashboard-routes.js';

export const toolsRoutes: Record<string, Route> = onReadThread(toolCacheRoutes);
