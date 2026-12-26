// The Dreamer schedule of the Config page as the table of dashboard v0.21.7 (`DreamerTasksField.tsx`,
// MIT License, see THIRD_PARTY_NOTICES.md): a row for each task with its schedule, its model and its
// switch, and below it the detail. The schedules follow the rules of the Dreamer tab. Nothing here
// writes: each change is unsaved text of the Config page.
import type { Locale } from '../command-view.js';
import { needsRestart } from './config-fields.js';
import { copy } from './copy.js';
import { cronSaid, CUSTOM, describeCron, FALLBACK_CRON, PRESETS, TASKS, THRESHOLDS } from './dreamer-rules.js';
import { append, button, fill, node } from './dom.js';
import { HARNESSES, qualifierOf } from './model-field.js';

/** The table of dashboard v0.21.7 shows a time of day with 24 hours; its text below the cron field does not. */
const withDayHours = (text: string): string => text.replace(/(\d+):(\d+) (AM|PM)/g, (_all, hours: string, minutes: string, period: string) =>
  `${String((Number(hours) % 12) + (period === 'PM' ? 12 : 0)).padStart(2, '0')}:${minutes}`);

export type TaskForm = {
  locale: Locale;
  /** The control of a setting, what the file has where the page cannot change it, or null without such a setting. */
  cell: (key: string, label: string) => HTMLElement | null;
  /** The schedule as the page shows it now, or null where the file has no such task. */
  schedule: (task: string) => string | null;
  /** Keeps a schedule as unsaved text. */
  setSchedule: (task: string, value: string) => void;
  defaultSchedule: (task: string) => string;
  locked: (task: string) => boolean;
  /** Whether one of these settings has unsaved text. */
  dirty: (keys: string[]) => boolean;
  update: (draw: () => void) => void;
  /** The tasks for which the user chose a custom schedule, and the schedules that a switch turned off. */
  custom: Set<string>;
  before: Map<string, string>;
};

/** What the user opened in the table. It stays when the page is drawn again. */
export type TaskTableState = { task?: string; taskHarness?: string };

const setMark = (element: HTMLElement, on: boolean): void => {
  if (on) element.setAttribute('data-unsaved', 'true');
  else element.removeAttribute('data-unsaved');
};
const setDisabled = (element: HTMLElement, on: boolean): void => {
  if (on) element.setAttribute('aria-disabled', 'true');
  else element.removeAttribute('aria-disabled');
};

/** The table, and the settings that it holds. */
export const taskTable = (form: TaskForm, ui: TaskTableState): { element: HTMLElement; used: Set<string> } => {
  const words = copy[form.locale];
  const used = new Set<string>();
  const cell = (key: string, label: string): HTMLElement | null => {
    const found = form.cell(key, label);
    if (found) used.add(key);
    return found;
  };
  const badge = (key: string): HTMLElement | null => needsRestart(key) ? node('span', 'config-restart-badge', words.configRestart) : null;
  const block = (title: string, key: string, ...content: Array<HTMLElement | null>): HTMLElement => append(node('div', 'config-task-param'),
    append(node('div', 'config-task-title'), node('span', 'config-field-label', title), badge(key)),
    node('code', 'config-field-key', key), ...content);

  const harnessParts: Array<{ harness: string; element: HTMLElement }> = [];
  const forHarness = (harness: string, content: HTMLElement): HTMLElement => {
    harnessParts.push({ harness, element: content });
    return content;
  };
  const details: Array<{ task: string; name: HTMLElement; row: HTMLElement }> = [];
  const markDetails = (): void => {
    for (const { task, name, row } of details) {
      row.hidden = ui.task !== task;
      name.setAttribute('aria-expanded', String(ui.task === task));
    }
  };

  const body = node('tbody');
  for (const [task, [labelKey, aboutKey]] of Object.entries(TASKS)) {
    const scheduleKey = `dreamer.tasks.${task}.schedule`;
    const thresholdKey = `dreamer.tasks.${task}.promotion_threshold`;
    if (form.schedule(task) === null) continue;
    const label = words[labelKey];
    const modelKey = (harness: string) => `dreamer.${harness}.tasks.${task}.model`;
    const levelKey = (harness: 'opencode' | 'pi' | 'omp') => `dreamer.${harness}.tasks.${task}.${qualifierOf(harness)}`;
    const open = (): void => {
      ui.task = ui.task === task ? undefined : task;
      markDetails();
    };
    const name = button('config-schedule-btn', label, `config-task:${task}`, open);
    const summary = node('span', 'config-task-summary');

    const toggle = button('config-switch', '', `config-task-switch:${task}`, () => {
      if (form.locked(task)) return;
      const now = form.schedule(task)!;
      if (now.trim() !== '') form.before.set(task, now);
      form.custom.delete(task);
      form.setSchedule(task, now.trim() !== '' ? '' : form.before.get(task) ?? (form.defaultSchedule(task) || FALLBACK_CRON));
    });
    toggle.setAttribute('role', 'switch');
    const slider = node('span', 'toggle-slider');
    slider.setAttribute('aria-hidden', 'true');
    toggle.append(slider);

    const preset = node('select', 'config-edit') as HTMLSelectElement;
    preset.setAttribute('data-focus', `config-preset:${task}`);
    preset.setAttribute('aria-label', fill(words.dreamerScheduleLabel, { name: label }));
    preset.append(...[...PRESETS.map(([cron, text]) => [cron, words[text]] as const), [CUSTOM, words.presetCustom] as const].map(([value, text]) => {
      const option = node('option', '', text) as HTMLOptionElement;
      option.value = value;
      return option;
    }));
    preset.addEventListener('change', () => {
      if (form.locked(task)) return;
      if (preset.value !== CUSTOM) {
        form.custom.delete(task);
        form.setSchedule(task, preset.value);
        return;
      }
      form.custom.add(task);
      form.setSchedule(task, form.schedule(task) || form.defaultSchedule(task) || FALLBACK_CRON);
    });
    const said = node('span', 'config-inherited');

    const row = append(node('tr', 'config-task-row'),
      append(node('td', 'config-task-name'), name, node('code', 'config-field-key', task), node('span', 'config-field-desc', words[aboutKey])),
      append(node('td', 'config-task-when'), summary),
      append(node('td', 'config-task-model'), ...HARNESSES.map(([harness]) => forHarness(harness,
        append(node('div'), cell(modelKey(harness), `${label}: ${words.modelLabel}`))))),
      append(node('td', 'config-task-switch'), toggle));
    row.setAttribute('data-task', task);

    const threshold = task in THRESHOLDS ? cell(thresholdKey, `${label}: ${words.dreamerThreshold}`) : null;
    const grid = append(node('div', 'config-task-edit-grid'),
      block(words.configColSchedule, scheduleKey, preset, cell(scheduleKey, fill(words.dreamerCronLabel, { name: label })),
        node('span', 'config-field-desc', words.dreamerCronHint), said),
      ...HARNESSES.map(([harness]) => {
        const title = harness === 'opencode' ? words.configTaskVariant : words.configTaskLevel;
        const control = cell(levelKey(harness), `${label}: ${title}`);
        return control ? forHarness(harness, block(title, levelKey(harness), control)) : null;
      }),
      threshold && block(words.dreamerThreshold, thresholdKey, threshold));
    const full = node('td');
    full.setAttribute('colspan', '4');
    full.append(grid);
    const detail = append(node('tr', 'config-task-detail'), full);
    detail.setAttribute('id', `config-task-detail-${task}`);
    name.setAttribute('aria-controls', `config-task-detail-${task}`);
    details.push({ task, name, row: detail });
    body.append(row, detail);

    const keys = [scheduleKey, thresholdKey, ...HARNESSES.flatMap(([harness]) => [modelKey(harness), levelKey(harness)])];
    form.update(() => {
      const value = form.schedule(task) ?? '';
      const check = cronSaid(value, task, form.locale);
      summary.textContent = value.trim() !== '' && check.ok && describeCron(value, form.locale) === value.trim() ? words.configCustomCron : withDayHours(check.text);
      said.textContent = check.text;
      said.className = check.ok ? 'config-inherited' : 'config-inherited invalid';
      preset.value = !form.custom.has(task) && PRESETS.some(([cron]) => cron === value) ? value : CUSTOM;
      preset.disabled = form.locked(task);
      const on = value.trim() !== '';
      toggle.setAttribute('aria-checked', String(on));
      slider.className = on ? 'toggle-slider on' : 'toggle-slider';
      toggle.setAttribute('aria-label', fill(on ? words.dreamerDisableTask : words.dreamerEnableTask, { name: label }));
      setDisabled(toggle, form.locked(task));
      setMark(name, form.dirty(keys));
    });
  }

  const tabs = node('div', 'config-harness-tabs');
  const mark = (): void => {
    const chosen = ui.taskHarness ?? HARNESSES[0][0];
    for (const { harness, element } of harnessParts) element.hidden = harness !== chosen;
    for (const tab of Array.from(tabs.children) as HTMLElement[]) {
      tab.setAttribute('aria-pressed', String(tab.getAttribute('data-focus') === `config-task-harness-${chosen}`));
    }
  };
  for (const [harness, text] of HARNESSES) {
    const tab = button('config-harness-tab', text, `config-task-harness-${harness}`, () => {
      ui.taskHarness = harness;
      mark();
    });
    tabs.append(tab);
    form.update(() => setMark(tab, form.dirty(Object.keys(TASKS).flatMap((task) =>
      [`dreamer.${harness}.tasks.${task}.model`, `dreamer.${harness}.tasks.${task}.${qualifierOf(harness)}`]))));
  }
  mark();
  markDetails();

  const head = append(node('thead'), append(node('tr'),
    ...[words.modelTask, words.configColSchedule, words.configColModel, words.configColSwitch].map((text) => {
      const th = node('th', '', text);
      th.setAttribute('scope', 'col');
      return th;
    })));
  return {
    element: append(node('div', 'config-tasks'), tabs, node('p', 'config-task-note', words.configTaskTabs),
      node('span', 'config-field-label', words.configTaskTable), node('span', 'config-field-desc', words.configTaskTableAbout),
      append(node('table', 'config-task-table'), head, body)),
    used,
  };
};
