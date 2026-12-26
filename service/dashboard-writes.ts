// The write functions of the dashboard. The page calls one as POST /dashboard/write/<name>.
// Each view with writes has its own dashboard-writes-<view>.ts file. To add one, spread it here.
import type { DataWrite } from './dashboard-write.js';

export const dashboardWrites: Record<string, DataWrite> = {};
