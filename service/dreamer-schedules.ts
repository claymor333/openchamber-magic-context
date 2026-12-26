// The rules of Magic Context 0.49.167 about Dreamer schedules that one small change can break.
// See "For the route and the page" in docs/features/config-writing.md.
import type { ConfigChange } from './config-writer.js';

/** `DEFAULT_TASK_SCHEDULES` of Magic Context, which the dashboard has too. An empty schedule is off. */
export const TASK_DEFAULTS: Record<string, string> = {
  'map-memories': '0 2 * * *', verify: '0 3 * * *', 'verify-broad': '0 4 * * 0', curate: '0 4 * * 0',
  'compress-cues': '0 4 * * *', 'classify-memories': '0 6 * * *', retrospective: '0 5 * * *', 'maintain-docs': '',
  'evaluate-smart-notes': '0 3 * * *', 'review-user-memories': '0 3 * * *', 'promote-primers': '0 3 * * *',
  'refresh-primers': '0 3 * * *',
};
/** `DEFAULT_VERIFY_BROAD_CRON` of Magic Context. */
export const DEFAULT_VERIFY_BROAD = TASK_DEFAULTS['verify-broad']!;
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

/** A new value, or the removal of one that the tasks hold: an emptied entry takes its default again. */
const changesTask = (tasks: unknown, { path, ...change }: ConfigChange): boolean => {
  if (path[0] !== 'dreamer' || path[1] !== 'tasks') return false;
  return 'value' in change || Object.hasOwn(record(record(tasks)?.[path[2]!]) ?? {}, path[3]!);
};

/**
 * Adds the schedule of `verify-broad` that is in effect now to a change of a task, so that the change
 * does not turn that task on or off. `tasks` is the combined `dreamer.tasks` before the change.
 */
export const withVerifyBroad = (tasks: unknown, changes: ConfigChange[]): ConfigChange[] => {
  const ofTask = changes.filter((change) => changesTask(tasks, change));
  if (!ofTask.length || Object.hasOwn(record(tasks) ?? {}, 'verify-broad')
    || ofTask.some((change) => change.path.join('.') === BROAD_PATH.join('.'))) return changes;
  return [...changes, { path: BROAD_PATH, value: verifyBroadSchedule(tasks) }];
};

/**
 * The schedule that Magic Context uses for a task with this combined `dreamer.tasks`. Without
 * `dreamer.tasks` each task has its default; an entry without a schedule is off.
 */
export const effectiveSchedule = (tasks: unknown, task: string): string => {
  if (task === 'verify-broad') return verifyBroadSchedule(tasks);
  const all = record(tasks);
  return all && Object.hasOwn(all, task) ? schedule(all[task]) : TASK_DEFAULTS[task] ?? '';
};

/**
 * Adds the schedule in effect to a change or removal of another value of a task that has none. An
 * entry without a schedule turns the task off, and removing its last value would turn it on.
 */
export const withSchedulePairs = (tasks: unknown, changes: ConfigChange[]): ConfigChange[] => {
  const added = new Map<string, ConfigChange>();
  for (const change of changes) {
    const [, , task, field] = change.path;
    if (!task || field === 'schedule' || !changesTask(tasks, change)) continue;
    if (typeof record(record(tasks)?.[task])?.schedule === 'string'
      || changes.some((other) => other.path.join('.') === `dreamer.tasks.${task}.schedule`)) continue;
    added.set(task, { path: ['dreamer', 'tasks', task, 'schedule'], value: effectiveSchedule(tasks, task) });
  }
  return [...changes, ...added.values()];
};

const OLD_KEYS = ['schedule', 'user_memories', 'pin_key_files', 'task_timeout_minutes', 'max_runtime_minutes'];
const OLD_TASKS = ['maintain-memory', 'consolidate', 'archive-stale', 'improve'];

/** Whether a config file has a Dreamer setting of the old form, which Magic Context converts on load. */
export const oldDreamerKeys = (config: unknown): boolean => {
  const dreamer = record(record(config)?.dreamer);
  const experimental = record(record(config)?.experimental);
  if (experimental && ['user_memories', 'pin_key_files'].some((key) => Object.hasOwn(experimental, key))) return true;
  if (!dreamer) return false;
  if (OLD_KEYS.some((key) => Object.hasOwn(dreamer, key)) || Array.isArray(dreamer.tasks)) return true;
  return OLD_TASKS.some((task) => Object.hasOwn(record(dreamer.tasks) ?? {}, task));
};

/**
 * Whether the first task entry of the user file changes how Magic Context reads this project file:
 * it has a setting of the old form and no `tasks` of its own. The load then reads the old form
 * beside the user's tasks, and turns off the tasks that neither names.
 */
export const oldKeysChangedByUserTasks = (config: unknown): boolean =>
  oldDreamerKeys(config) && !Object.hasOwn(record(record(config)?.dreamer) ?? {}, 'tasks');

/** The two config files merged key by key, as Magic Context merges them. */
export const combinedConfig = (base: unknown, over: unknown): unknown => {
  const [below, above] = [record(base), record(over)];
  if (over === undefined) return base;
  if (!below || !above) return over;
  const own = (object: Record<string, unknown>, key: string) => Object.hasOwn(object, key) ? object[key] : undefined;
  return Object.fromEntries([...new Set([...Object.keys(below), ...Object.keys(above)])]
    .map((key) => [key, combinedConfig(own(below, key), own(above, key))]));
};
