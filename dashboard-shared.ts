// Data that the dashboard page receives. Each view has its own dashboard-<view>-shared.ts file.
// A new view imports its own file. This one keeps the names of the views that were here first.
export { readStateSchema, statusSchema, parseDto, type ReadState, type DashboardStatus } from './dashboard-base-shared.js';
export * from './dashboard-directives-shared.js';
export * from './dashboard-projects-shared.js';
export * from './dashboard-cache-shared.js';
export * from './dashboard-config-shared.js';
export * from './dashboard-logs-shared.js';
