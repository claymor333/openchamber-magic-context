// The tabs of the project page, in order. Each tab has its own files. To add one, add its factory here.
import { sessionsTab } from './controller-sessions.js';
import type { ProjectTabFactory } from './project-tab.js';

export const projectTabs: ProjectTabFactory[] = [sessionsTab];
