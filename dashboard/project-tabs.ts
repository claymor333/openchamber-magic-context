// The tabs of the project page, in order. Each tab has its own files. To add one, add its factory here.
import { dreamerTab } from './controller-dreamer.js';
import { memoriesTab } from './controller-memories.js';
import { primersTab } from './controller-primers.js';
import { sessionsTab } from './controller-sessions.js';
import type { ProjectTabFactory } from './project-tab.js';

export const projectTabs: ProjectTabFactory[] = [sessionsTab, memoriesTab, dreamerTab, primersTab];
