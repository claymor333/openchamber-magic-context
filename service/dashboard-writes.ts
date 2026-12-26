// The write functions of the dashboard. The page calls one as POST /dashboard/write/<name>.
// Each view with writes has its own dashboard-writes-<view>.ts file. To add one, spread it here.
import { settingsWrites } from './dashboard-writes-settings.js';
import type { Write } from './dashboard-write.js';
import { directiveWrites } from './dashboard-writes-directives.js';
import { memoryWrites } from './dashboard-writes-memories.js';
import { noteWrites } from './dashboard-writes-notes.js';
import { workspaceWrites } from './dashboard-writes-workspaces.js';

export const dashboardWrites: Record<string, Write> = {
  ...directiveWrites,
  ...memoryWrites,
  ...noteWrites,
  ...workspaceWrites,
  ...settingsWrites,
};
