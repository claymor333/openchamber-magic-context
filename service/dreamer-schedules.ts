// The rules of Magic Context 0.49.167 about Dreamer schedules that one small change can break.
// See "For the route and the page" in docs/features/config-writing.md.
import type { ConfigChange } from './config-writer.js';

/** `DEFAULT_VERIFY_BROAD_CRON` of Magic Context. */
export const DEFAULT_VERIFY_BROAD = '0 4 * * 0';
export const BROAD_PATH = ['dreamer', 'tasks', 'verify-broad', 'schedule'];

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const schedule = (entry: unknown): string => {
  const value = record(entry)?.schedule;
  return typeof value === 'string' ? value : '';
};

/**
 * The schedule of `verify-broad` for this combined `dreamer.tasks`. Magic Context derives it from
 * `verify` at each load while the tasks have no `verify-broad` entry (`reconcileV2TasksObject`).
 */
export const verifyBroadSchedule = (tasks: unknown): string => {
  const all = record(tasks);
  if (!all) return DEFAULT_VERIFY_BROAD;
  if (Object.hasOwn(all, 'verify-broad')) return schedule(all['verify-broad']);
  return schedule(all.verify).trim() === '' ? '' : DEFAULT_VERIFY_BROAD;
};

/**
 * Adds the schedule of `verify-broad` that is in effect now to a change of a task, so that the change
 * does not turn that task on or off. `tasks` is the combined `dreamer.tasks` before the change.
 */
export const withVerifyBroad = (tasks: unknown, changes: ConfigChange[]): ConfigChange[] => {
  const ofTask = changes.filter((change) => change.path[0] === 'dreamer' && change.path[1] === 'tasks' && 'value' in change);
  if (!ofTask.length || Object.hasOwn(record(tasks) ?? {}, 'verify-broad')
    || ofTask.some((change) => change.path.join('.') === BROAD_PATH.join('.'))) return changes;
  return [...changes, { path: BROAD_PATH, value: verifyBroadSchedule(tasks) }];
};
