// The rules of the dashboard's Dreamer panel: task names, schedules, times, health, and the text of a
// run. Ported from DreamerPanel.tsx, cron.ts, dream-run-detail.ts, and api.ts of the Magic Context
// dashboard v0.21.7 (MIT License, see THIRD_PARTY_NOTICES.md).
import { validText } from '../service/config-keys.js';
import type { Locale } from '../command-view.js';
import type { Dreamer, DreamRuns, DreamRunTaskRecord } from '../dashboard-records-shared.js';
import { copy, type Copy } from './copy.js';
import { fill } from './dom.js';

export type DreamProject = NonNullable<Dreamer['projects']>[number];
export type DreamTask = DreamProject['tasks'][number];
export type DreamRun = NonNullable<DreamRuns['runs']>[number];
export type Light = 'green' | 'amber' | 'red' | 'gray';

/** The dashboard's task registry: the label and the description of each task. */
export const TASKS: Record<string, [label: keyof Copy, description: keyof Copy]> = {
  'map-memories': ['taskMap', 'taskMapAbout'],
  verify: ['taskVerify', 'taskVerifyAbout'],
  'verify-broad': ['taskVerifyBroad', 'taskVerifyBroadAbout'],
  curate: ['taskCurate', 'taskCurateAbout'],
  'compress-cues': ['taskCues', 'taskCuesAbout'],
  'classify-memories': ['taskClassify', 'taskClassifyAbout'],
  retrospective: ['taskRetrospective', 'taskRetrospectiveAbout'],
  'maintain-docs': ['taskDocs', 'taskDocsAbout'],
  'evaluate-smart-notes': ['taskSmartNotes', 'taskSmartNotesAbout'],
  'review-user-memories': ['taskUserMemories', 'taskUserMemoriesAbout'],
  'promote-primers': ['taskPromote', 'taskPromoteAbout'],
  'refresh-primers': ['taskRefresh', 'taskRefreshAbout'],
};

// ── Schedules ───────────────────────────────────────────────

/** Minute, hour, day of the month, month, day of the week (7 is Sunday). */
const FIELD_RANGES: Array<[number, number]> = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]];

const fieldInRange = (field: string, [min, max]: [number, number]): boolean => {
  const inRange = (value: string) => Number(value) >= min && Number(value) <= max;
  if (field === '*') return true;
  const step = field.match(/^\*\/(\d+)$/);
  if (step) return Number(step[1]) >= 1;
  const range = field.match(/^(\d+)-(\d+)$/);
  if (range) return inRange(range[1]!) && inRange(range[2]!) && Number(range[1]) <= Number(range[2]);
  return /^\d+(,\d+)*$/.test(field) && field.split(',').every(inRange);
};

const ordinal = (day: number): string => {
  if (day % 100 >= 11 && day % 100 <= 13) return `${day}th`;
  return `${day}${['th', 'st', 'nd', 'rd'][day % 10] ?? 'th'}`;
};

const clock = (hour: number, minute: number, locale: Locale): string => locale === 'en'
  ? `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`
  : new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(Date.UTC(2023, 0, 1, hour, minute));

/** 1 January 2023 was a Sunday. */
const weekday = (day: number, locale: Locale): string =>
  new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(Date.UTC(2023, 0, 1 + day));

/** A schedule in words, or the stored expression when it cannot be described with certainty. */
export const describeCron = (cron: string, locale: Locale): string => {
  const t = copy[locale];
  const value = cron.trim();
  if (value === '') return t.dreamerDisabled;
  const fields = value.split(/\s+/);
  if (fields.length !== 5 || !fields.every((field, index) => fieldInRange(field, FIELD_RANGES[index]!))) return value;
  const [minute, hour, day, month, week] = fields as [string, string, string, string, string];
  const everyDay = day === '*' && month === '*' && week === '*';
  const number = /^\d+$/;

  const minuteStep = minute.match(/^\*\/(\d+)$/);
  if (minuteStep && hour === '*' && everyDay) return fill(t.cronMinutes, { count: minuteStep[1]! });
  if (minute === '*' && hour === '*' && everyDay) return t.cronEveryMinute;
  const hourStep = hour.match(/^\*\/(\d+)$/);
  if (number.test(minute) && hourStep && everyDay) {
    return fill(Number(minute) === 0 ? t.cronHours : t.cronHoursAt, { count: hourStep[1]!, minute: Number(minute) });
  }
  if (number.test(minute) && hour === '*' && everyDay) {
    return fill(Number(minute) === 0 ? t.cronHourly : t.cronHourlyAt, { minute: Number(minute) });
  }
  if (!number.test(minute) || !number.test(hour)) return value;
  const time = clock(Number(hour), Number(minute), locale);
  if (everyDay) return fill(t.cronDaily, { time });
  if (day === '*' && month === '*' && number.test(week)) return fill(t.cronWeekly, { day: weekday(Number(week) % 7, locale), time });
  if (number.test(day) && month === '*' && week === '*') {
    return fill(t.cronMonthly, { day: locale === 'en' ? ordinal(Number(day)) : Number(day), time });
  }
  return value;
};

/** The schedules that both forms offer in a list; the empty one turns the task off. */
export const PRESETS: Array<[cron: string, label: keyof Copy]> = [
  ['0 3 * * *', 'presetNightly'], ['0 4 * * 0', 'presetWeekly'], ['0 */6 * * *', 'presetSixHours'], ['0 * * * *', 'presetHourly'], ['', 'dreamerDisabled'],
];
export const CUSTOM = 'custom';
/** The dashboard's schedule for a task that has no default of its own. */
export const FALLBACK_CRON = '0 3 * * *';
/** The tasks with a promotion threshold, and the threshold that Magic Context uses without one. */
export const THRESHOLDS: Record<string, number> = { 'review-user-memories': 3, 'promote-primers': 2 };

/** What a form says below the cron text of a task, and whether Magic Context takes the text. */
export const cronSaid = (value: string, task: string, locale: Locale): { text: string; ok: boolean } => {
  const t = copy[locale];
  if (value.trim() !== '' && value.trim().split(/\s+/).length !== 5) return { text: t.dreamerCronInvalid, ok: false };
  return validText('schedule', value.trim()) ? { text: describeCron(value, locale), ok: true }
    : { text: fill(t.configRefusedValue, { name: `dreamer.tasks.${task}.schedule` }), ok: false };
};

// ── Times ───────────────────────────────────────────────────

export const dateTime = (value: string | null): string => {
  if (!value) return '—';
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.toLocaleString('en', { month: 'short' })} ${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export const duration = (milliseconds: number | null): string => {
  if (milliseconds === null) return '—';
  if (milliseconds < 1_000) return `${milliseconds}ms`;
  const total = Math.round(milliseconds / 1_000);
  const hours = Math.floor(total / 3_600);
  const minutes = Math.floor((total % 3_600) / 60);
  if (hours > 0) return `${hours}h ${minutes}m`;
  return minutes > 0 ? `${minutes}m ${total % 60}s` : `${total % 60}s`;
};

// ── Health ──────────────────────────────────────────────────

/** A task is on when it has a schedule. A schedule that could not be read is neither. */
export const enabled = (task: DreamTask): boolean => (task.schedule ?? '').trim() !== '';

/** A broad verification that did part of its work goes on in a later run. That is not a failure. */
export const resumable = (task: DreamTask): boolean => task.task === 'verify-broad' && task.lastStatus === 'failed'
  && Number(task.lastError?.match(/(?:processed|verified)\s+(\d+)/i)?.[1] ?? 0) > 0;

export const taskLight = (task: DreamTask): Light => {
  if (resumable(task)) return 'amber';
  if (task.lastStatus === 'failed') return 'red';
  if (task.lastStatus === 'completed') return 'green';
  if (task.lastStatus === 'skipped') return 'gray';
  return enabled(task) && task.lastRunAt === null ? 'amber' : 'gray';
};

export const failed = (task: DreamTask): boolean => task.lastStatus === 'failed' && !resumable(task);

export const projectLight = (tasks: DreamTask[]): Light => {
  const on = tasks.filter(enabled);
  if (on.some(failed)) return 'red';
  if (on.some(resumable)) return 'amber';
  if (on.some((task) => task.lastRunAt === null && task.lastStatus === null)) return 'amber';
  return on.some((task) => task.lastStatus === 'completed') ? 'green' : 'gray';
};

// ── Runs ────────────────────────────────────────────────────

/** The text of a task of a run, and whether it names a failure. */
export const taskDetail = (task: DreamRunTaskRecord, tasksFailed: number | null, t: Copy): { text: string | null; failed: boolean } => {
  if (task.status === 'skipped') return { text: fill(t.dreamerSkipReason, { reason: task.skipReason ?? t.dreamerNoReason }), failed: false };
  const failures = (tasksFailed ?? 0) > 0;
  const failure = task.failure;
  if (failures && failure) {
    const parts = [
      failure.failureClass ?? '',
      failure.refusalReason ? fill(t.dreamerRefused, { reason: failure.refusalReason }) : '',
      failure.modelAttempted ? fill(t.dreamerModel, { model: failure.modelAttempted }) : '',
      failure.providerError ? (failure.providerError.split(/\r?\n/, 1)[0] ?? '').trim()
        : failure.timeoutMs !== null ? fill(t.dreamerTimeout, { milliseconds: failure.timeoutMs }) : '',
    ];
    return { text: parts.filter(Boolean).join(' · ') || null, failed: true };
  }
  if (failures && task.error) return { text: task.error, failed: true };
  // Older runs stored the progress of a successful verification as an error.
  return { text: task.progress ?? task.error, failed: false };
};

/** The failure of the newest run of a task. Null when that run had none or there is no run of it. */
export const latestFailure = (runs: DreamRun[], name: string, t: Copy): string | null => {
  for (const run of runs) {
    const task = run.tasks?.find((candidate) => candidate.name === name);
    if (task) return (run.tasksFailed ?? 0) > 0 ? taskDetail(task, run.tasksFailed, t).text : null;
  }
  return null;
};
