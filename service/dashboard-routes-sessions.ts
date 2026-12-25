// The routes of the Sessions tab and of the messages of an opened session.
import { messageRoutes } from './dashboard-messages.js';
import { sessionRoutes } from './dashboard-session-detail.js';
import { onReadThread } from './dashboard-route-thread.js';
import type { Route } from './dashboard-routes.js';

export const sessionsRoutes: Record<string, Route> = onReadThread({ ...messageRoutes, ...sessionRoutes });
