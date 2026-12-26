// The head, the task cards, and the run history of the Dreamer tab, as in the dashboard's
// DreamerPanel.tsx and DreamerTaskCard.tsx. The on/off switch and the settings button show only while
// editing is allowed; `dreamer-editing.ts` gives them.
import { age } from './age.js';
import type { Locale } from '../command-view.js';
import type { DreamRunChanges, DreamRunTaskRecord } from '../dashboard-records-shared.js';
import type { ProjectCard } from '../dashboard-shared.js';
import { copy, type Copy } from './copy.js';
import {
  dateTime, describeCron, duration, enabled, failed, latestFailure, projectLight, resumable, taskDetail, taskLight, TASKS,
  type DreamProject, type DreamRun, type DreamTask, type Light,
} from './dreamer-rules.js';
import type { DreamerEditing } from './dreamer-editing.js';
import { append, button, fill, node } from './dom.js';
import type { Resource } from './resource.js';

const dot = (light: Light): HTMLElement => node('span', `status-dot ${light}`);

// ── Icons ───────────────────────────────────────────────────

// The dashboard's icon of each task, as path data on a 24 by 24 grid.
const ICONS: Record<string, string> = {
  'map-memories': 'M9 18l-6 3V6l6-3 6 3 6-3v15l-6 3-6-3z M9 3v15M15 6v15',
  verify: 'M9 12l2 2 4-4 M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6l7-3z',
  'verify-broad': 'M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6l7-3z M8.5 12.5l2 2 4-4',
  curate: 'M3 6h18M7 12h10M10 18h4',
  'compress-cues': 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z m-2 12 5-5 4 4 3-3 6 6 M15 8a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0',
  'classify-memories': 'M12 2 2 7l10 5 10-5-10-5z m2 17 10 5 10-5M2 12l10 5 10-5',
  retrospective: 'M21 11.5a8.5 8.5 0 1 1-3.5-6.9 M21 3v5h-5',
  'maintain-docs': 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6M8 13h8M8 17h6',
  'evaluate-smart-notes': 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9z M13.7 21a2 2 0 0 1-3.4 0',
  'review-user-memories': 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M8 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0',
  'promote-primers': 'M9 18h6M10 22h4 M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.1V18h6v-1.2c0-.8.4-1.6 1-2.1A7 7 0 0 0 12 2z',
  'refresh-primers': 'M3 12a9 9 0 0 1 15-6.7L21 8 M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16 M3 21v-5h5',
};
const WARNING = 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z M12 9v4M12 17h.01';

const icon = (path: string, size: number): Element => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [name, value] of Object.entries({ viewBox: '0 0 24 24', width: String(size), height: String(size), fill: 'none',
    stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) {
    svg.setAttribute(name, value);
  }
  const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  shape.setAttribute('d', path);
  svg.append(shape);
  return svg;
};

// ── The project and its tasks ───────────────────────────────

const pill = (className: string, text: string, title = ''): HTMLElement => {
  const element = node('span', `pill ${className}`, text);
  if (title) element.setAttribute('title', title);
  return element;
};

const box = (className: string, mark: Element | string, text: string): HTMLElement => {
  const element = node('div', `dreamer-task-card-error ${className}`);
  const sign = typeof mark === 'string' ? node('span', '', mark) : mark;
  if (typeof mark === 'string') sign.setAttribute('aria-hidden', 'true');
  element.append(sign, node('span', 'dreamer-task-card-error-text', text));
  return element;
};

const taskCard = (task: DreamTask, runs: DreamRun[], locale: Locale, editing: DreamerEditing): HTMLElement => {
  const control = editing.control(task.task);
  const t = copy[locale];
  const [labelKey, aboutKey] = TASKS[task.task]!;
  const unknown = task.schedule === null;
  const on = enabled(task);
  const light = taskLight(task);
  const error = resumable(task) ? null : latestFailure(runs, task.task, t) ?? task.lastError;

  const lamp = dot(light);
  if (error) lamp.setAttribute('title', error);
  const mark = node('span', `dreamer-task-icon light-${!on ? 'gray' : light === 'red' ? 'red' : 'green'}`);
  mark.append(icon(ICONS[task.task]!, 18));

  const foot = node('div', 'dreamer-task-card-foot');
  if (unknown) foot.append(node('span', '', t.dreamerNoSchedule));
  else if (!on) foot.append(node('span', 'dreamer-task-card-disabled', t.dreamerDisabled));
  else {
    foot.append(node('span', '', describeCron(task.schedule!, locale)));
    if (task.nextDueAt) {
      const at = Date.parse(task.nextDueAt);
      foot.append(node('span', 'dreamer-task-card-next', `· ${at > Date.now() ? age(task.nextDueAt, locale) : t.dreamerOverdue}`));
    }
  }

  const failure = error ? box('', icon(WARNING, 13), error) : null;
  failure?.setAttribute('title', error!);
  return append(node('div', `dreamer-task-card ${unknown ? 'unknown' : on ? 'on' : 'off'}`),
    append(node('div', 'dreamer-task-card-top'), mark,
      append(node('div', 'dreamer-task-card-titles'),
        append(node('div', 'dreamer-task-card-label'), node('span', '', t[labelKey]), lamp),
        node('div', 'dreamer-task-card-name', task.task)),
      control?.toggle ?? null),
    node('div', 'dreamer-task-card-desc', t[aboutKey]),
    foot,
    control?.ask ?? null,
    resumable(task) ? box('resumable', '↻', t.dreamerResumable) : null,
    failure);
};

/** The one line about the project, and a card per task. */
export const renderProject = (
  project: DreamProject, card: ProjectCard, runs: DreamRun[], locale: Locale, editing: DreamerEditing,
): HTMLElement[] => {
  const t = copy[locale];
  // As in the dashboard, only the tasks of its registry.
  const tasks = project.tasks.filter((task) => task.task in TASKS);
  if (!tasks.length) return [];
  const read = project.configState === 'ready' || project.configState === 'absent';
  const known = tasks.every((task) => task.schedule !== null);
  const failures = tasks.filter(failed).length;
  const directory = node('span', 'mono dreamer-project-identity', card.path || card.identity);
  directory.setAttribute('title', card.identity);
  const head = append(node('div', 'dreamer-embedded-head'),
    dot(known ? projectLight(tasks) : 'gray'),
    known && pill('blue', fill(t.dreamerOn, { count: tasks.filter(enabled).length })),
    failures > 0 && pill('red', fill(t.dreamerFailed, { count: failures })),
    read && (project.hasProjectConfig ? pill('indigo', t.dreamerPerProject, t.dreamerPerProjectTitle) : pill('gray', t.dreamerInherited, t.dreamerInheritedTitle)),
    directory,
    editing.gear());
  const grid = node('div', 'dreamer-task-card-grid');
  grid.append(...tasks.map((task) => taskCard(task, runs, locale, editing)));
  // The editor takes the place of the cards.
  return [append(node('div', 'dreamer-embedded'), head, !(known && read) && node('p', 'mcp-note dreamer-unread', t.dreamerConfigUnread),
    ...editing.notes(), editing.editing() ? null : grid)];
};

// ── Run history ─────────────────────────────────────────────

const amount = (value: number | null, locale: Locale): string => value === null ? '—' : new Intl.NumberFormat(locale).format(value);

const output = (task: DreamRunTaskRecord, run: DreamRun, locale: Locale, t: Copy): string => {
  if (task.name === 'evaluate-smart-notes') {
    return fill(t.dreamerSurfaced, { surfaced: amount(run.smartNotesSurfaced, locale), pending: amount(run.smartNotesPending, locale) });
  }
  return task.resultChars === null ? '—' : fill(t.dreamerChars, { count: amount(task.resultChars, locale) });
};

const backlog = (task: DreamRunTaskRecord, locale: Locale, t: Copy): string => task.backlog ? fill(t.dreamerBacklog, {
  pending: amount(task.backlog.pendingAtEnd, locale), total: amount(task.backlog.totalAtEnd, locale),
  processed: amount(task.backlog.processed, locale), start: amount(task.backlog.pendingAtStart, locale),
}) : '—';

/** `+2 ⤳1` and so on. Empty when the run changed no memory. */
const changeSummary = (run: DreamRun): string => {
  const changes = run.memoryChanges;
  if (!changes) return '';
  return ([['+', changes.written], ['⤳', changes.merged], ['⊘', changes.archived], ['✕', changes.deleted]] as const)
    .flatMap(([sign, count]) => (count ?? 0) > 0 ? [`${sign}${count}`] : []).join(' ');
};

const cell = (text: string, className = '', title = ''): HTMLElement => {
  const element = node('td', className, text);
  if (title) element.setAttribute('title', title);
  return element;
};

export type OpenRun = { id: number; detail: Resource<DreamRunChanges>; retry: () => void };

const changeGroups = (changes: NonNullable<DreamRunChanges['changes']>, t: Copy): HTMLElement[] =>
  ([[t.dreamerWritten, changes.written], [t.dreamerMerged, changes.merged], [t.dreamerArchived, changes.archived]] as const)
    .filter(([, items]) => items.length > 0)
    .map(([label, items]) => append(node('div', 'dream-run-memory-group'),
      node('div', 'dream-run-memory-group-label', `${label} (${items.length})`),
      ...items.map((change) => append(node('div', 'dream-run-memory-item'),
        node('span', 'dream-run-memory-cat', change.category), node('span', 'dream-run-memory-content', change.content)))));

const detailRow = ({ id, detail, retry }: OpenRun, locale: Locale): HTMLElement => {
  const t = copy[locale];
  const body = node('div', 'dreamer-detail');
  if (detail.data?.changes) {
    if (detail.data.truncated) body.append(node('p', 'mcp-note', t.dreamerCut));
    // The memories that a run changed may not exist now, which leaves every group empty.
    const groups = changeGroups(detail.data.changes, t);
    body.append(groups.length ? append(node('div', 'dream-run-memory-detail'), ...groups) : node('div', 'dream-run-memory-detail-empty', t.dreamerNoDetail));
  } else {
    const empty = node('div', 'dream-run-memory-detail-empty');
    if (detail.loading) empty.textContent = t.dreamerDetailLoading;
    else if (detail.failure) {
      const message = detail.failure === 'missing' ? t.missing : detail.failure === 'unsupported' ? t.unsupported : t.unavailable;
      empty.append(node('span', 'dream-run-memory-detail-error', fill(t.dreamerDetailFailed, { message })),
        button('dream-run-memory-detail-retry', t.dreamerRetry, `run-retry:${id}`, retry));
    } else empty.textContent = t.dreamerNoDetail;
    body.append(empty);
  }
  const holder = node('td');
  holder.setAttribute('colspan', '9');
  holder.append(body);
  return append(node('tr', 'dream-run-flat-detail-row'), holder);
};

const runRows = (run: DreamRun, open: OpenRun | null, locale: Locale, onToggle: (run: number) => void): HTMLElement[] => {
  const t = copy[locale];
  const task = run.tasks?.[0];
  const detail = task ? taskDetail(task, run.tasksFailed, t) : { text: null, failed: false };
  const [status, tone] = task?.status === 'skipped' ? [t.dreamerSkipped, 'neutral']
    : run.tasksFailed === null ? ['—', 'neutral']
    : run.tasksFailed > 0 ? [t.dreamerRunFailed, 'error'] : [t.dreamerCompleted, 'success'];
  const summary = changeSummary(run);
  const expanded = open?.id === run.id;

  const memory = node('td');
  if (summary) {
    // The click of this button reaches the row, which opens the run.
    const toggle = node('button', 'dream-run-flat-mem', `${expanded ? '▾' : '▸'} ${summary}`);
    toggle.setAttribute('type', 'button');
    toggle.setAttribute('data-focus', `run:${run.id}`);
    toggle.setAttribute('aria-expanded', String(expanded));
    memory.append(toggle);
  } else memory.textContent = '—';

  const tokens = task?.tokens;
  const row = append(node('tr', summary ? 'dream-run-flat-row clickable' : 'dream-run-flat-row'),
    cell(dateTime(run.startedAt)),
    cell(!task ? '—' : task.name === 'evaluate-smart-notes' ? t.dreamerSmartNotes : task.name),
    append(node('td'), node('span', `dream-run-status ${tone}`, status)),
    cell(duration(run.durationMs)),
    cell(task ? output(task, run, locale, t) : '—'),
    cell(tokens ? fill(t.dreamerTokens, { input: amount(tokens.input, locale), output: amount(tokens.output, locale) }) : '—', '',
      tokens ? fill(t.dreamerTokenTitle, {
        input: amount(tokens.input, locale), output: amount(tokens.output, locale),
        read: amount(tokens.cacheRead, locale), write: amount(tokens.cacheWrite, locale),
      }) : ''),
    cell(task ? backlog(task, locale, t) : '—'),
    memory,
    cell(detail.text ?? '—', `dream-run-task-detail ${detail.failed ? 'error' : 'neutral'}`, detail.text ?? ''));
  if (summary) row.addEventListener('click', () => onToggle(run.id));
  return expanded && summary ? [row, detailRow(open, locale)] : [row];
};

export const runTable = (runs: DreamRun[], open: OpenRun | null, locale: Locale, onToggle: (run: number) => void): HTMLElement => {
  const t = copy[locale];
  const head = append(node('tr'), ...[t.dreamerStarted, t.dreamerTask, t.dreamerStatus, t.dreamerDuration, t.dreamerOutput,
    t.dreamerTokenColumn, t.dreamerBacklogColumn, t.dreamerMemory, t.dreamerDetail].map((title) => node('th', '', title)));
  return append(node('table', 'kv-table dream-run-flat-table'),
    append(node('thead'), head),
    append(node('tbody'), ...runs.flatMap((run) => runRows(run, open, locale, onToggle))));
};
