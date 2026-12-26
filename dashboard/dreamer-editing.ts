// Changes of a project's Dreamer tasks, as in the dashboard's DreamerPanel.tsx (the switch of a card)
// and DreamerProjectConfigPanel.tsx (the schedules). The settings are written to the project's
// magic-context.jsonc. The editor is in the page here, not in a window of its own.
import { settingsSchema, type Settings } from '../dashboard-settings-shared.js';
import { parseDto, type ProjectCard } from '../dashboard-shared.js';
import { confirmDialog } from './confirm.js';
import { copy, type Copy } from './copy.js';
import { describeCron, TASKS } from './dreamer-rules.js';
import { append, button, fill, node } from './dom.js';
import { writeMessage, type WriteResult } from './editing.js';
import { createResource, type Resource } from './resource.js';
import type { Page } from './view.js';

/** A second click on a switch within this time saves. */
const ARMED_MS = 3_000;
/** The dashboard's schedule for a task that has no default of its own. */
const FALLBACK_CRON = '0 3 * * *';
const CUSTOM = 'custom';
const PRESETS: Array<[cron: string, label: keyof Copy]> = [
  ['0 3 * * *', 'presetNightly'], ['0 4 * * 0', 'presetWeekly'], ['0 */6 * * *', 'presetSixHours'], ['0 * * * *', 'presetHourly'], ['', 'dreamerDisabled'],
];
/** The tasks with a promotion threshold, and the threshold that Magic Context uses without one. */
const THRESHOLDS: Record<string, number> = { 'review-user-memories': 3, 'promote-primers': 2 };

type Field = 'schedule' | 'threshold';
type Change = { path: string[]; value: unknown } | { path: string[]; remove: true };
type Controls = {
  select: HTMLSelectElement;
  cron: HTMLInputElement;
  words: HTMLElement;
  threshold: HTMLInputElement | null;
};
type Editor = {
  element: HTMLElement;
  notes: HTMLElement;
  tasks: Map<string, Controls>;
  save: HTMLElement;
  cancel: HTMLElement;
  revert: HTMLElement;
  status: HTMLElement;
};

export type DreamerEditing = ReturnType<typeof createDreamerEditing>;

export const createDreamerEditing = ({ page, project, changed, find }: {
  page: Page;
  project: ProjectCard;
  /** A control of the tab by its `data-focus`, so that the focus can move to it. */
  find: (name: string) => HTMLElement | null;
  /** Reads the schedules again after a write. */
  changed: () => void;
}) => {
  const settings: Resource<Settings> = createResource(
    () => page.get('/dashboard/settings', { scope: 'project', project: project.identity }),
    (body) => parseDto(settingsSchema, body), () => page.render());
  /** Grows when the user leaves. A late answer then draws nothing and reads nothing. */
  let generation = 0;
  let writing = false;
  let open = false;
  let armed: { task: string; timer: ReturnType<typeof setTimeout> } | null = null;
  let message = '';
  /** The task whose switch sent the last write: its card shows the answer. */
  let switched: string | null = null;
  let editor: Editor | null = null;
  /** The tasks for which the user chose a custom schedule in the list. */
  const custom = new Set<string>();
  /** The editor's place in the tab. */
  const host = node('div', 'dreamer-editor-host');

  const t = (): Copy => copy[page.locale()];
  const key = (task: string, field: Field): string => `dreamer:${project.identity}:${task}:${field}`;
  const draft = (task: string, field: Field): string | undefined => page.drafts.get(key(task, field));
  const hasDrafts = (): boolean => Object.keys(TASKS).some((task) => draft(task, 'schedule') !== undefined || draft(task, 'threshold') !== undefined);
  const data = (): Settings | null => settings.data;
  /** Whether a change of the tasks can be sent. */
  const writable = (): boolean => page.editing.allowed() && !!data()?.token && !data()!.dreamer.oldKeys;

  const stored = (list: Settings['values'], task: string): number | undefined => {
    const found = list.find((entry) => entry.path.join('.') === `dreamer.tasks.${task}.promotion_threshold`);
    return typeof found?.value === 'number' ? found.value : undefined;
  };
  const current = (task: string, field: Field): string => {
    const value = field === 'schedule' ? data()?.dreamer.schedules[task] ?? ''
      : data() ? stored(data()!.values, task) ?? stored(data()!.inherited, task) : undefined;
    return String(value ?? '');
  };
  const edit = (task: string, field: Field, value: string): void => {
    if (value === current(task, field)) page.drafts.clear(key(task, field));
    else page.drafts.set(key(task, field), value);
    message = '';
    page.render();
  };
  const onSchedule = (task: string): string => data()?.dreamer.defaults[task] || FALLBACK_CRON;

  const changesOf = (): Array<{ change: Change; draft: [string, string] }> => Object.keys(TASKS).flatMap((task) => {
    const found: Array<{ change: Change; draft: [string, string] }> = [];
    const at = (field: Field) => ['dreamer', 'tasks', task, field === 'schedule' ? 'schedule' : 'promotion_threshold'];
    const schedule = draft(task, 'schedule');
    if (schedule !== undefined && schedule.trim() !== current(task, 'schedule')) {
      found.push({ change: { path: at('schedule'), value: schedule.trim() }, draft: [key(task, 'schedule'), schedule] });
    }
    const threshold = draft(task, 'threshold');
    if (threshold !== undefined && threshold !== current(task, 'threshold')) {
      const change: Change | null = threshold !== '' ? { path: at('threshold'), value: Number(threshold) }
        : stored(data()!.values, task) !== undefined ? { path: at('threshold'), remove: true } : null;
      if (change) found.push({ change, draft: [key(task, 'threshold'), threshold] });
    }
    return found;
  });

  const disarm = (): void => {
    if (armed) clearTimeout(armed.timer);
    armed = null;
  };

  /** Sends one write. `saved` runs when it is done, also after the user left. */
  const send = async (
    name: string, body: object, done: string, saved: () => void = () => undefined, from: string | null = null,
  ): Promise<WriteResult | null> => {
    if (writing) return null;
    writing = true;
    message = '';
    switched = from;
    page.render();
    const asked = generation;
    const result = await page.editing.write(name, body);
    writing = false;
    if (result.kind === 'done') saved();
    if (asked !== generation) return null;
    message = writeMessage(result, page.locale()) ?? done;
    void settings.reloadFresh();
    changed();
    page.render();
    return result;
  };

  const toggle = (task: string): void => {
    if (writing || !writable()) return;
    if (armed?.task !== task) {
      disarm();
      message = '';
      switched = null;
      armed = { task, timer: setTimeout(() => { armed = null; page.render(); }, ARMED_MS) };
      page.render();
      return;
    }
    disarm();
    const value = current(task, 'schedule') === '' ? onSchedule(task) : '';
    void send('config-save', {
      scope: 'project', project: project.identity, token: data()!.token,
      changes: [{ path: ['dreamer', 'tasks', task, 'schedule'], value }],
    }, t().dreamerSaved, undefined, task);
  };

  const save = (): void => {
    if (writing || !writable()) return;
    const changes = changesOf();
    if (!changes.length) return;
    void send('config-save', {
      scope: 'project', project: project.identity, token: data()!.token, changes: changes.map((entry) => entry.change),
    }, t().dreamerSaved, () => {
      for (const { draft: [name, value] } of changes) if (page.drafts.get(name) === value) page.drafts.clear(name);
    });
  };

  const forgetDrafts = (): void => {
    for (const task of Object.keys(TASKS)) {
      page.drafts.clear(key(task, 'schedule'));
      page.drafts.clear(key(task, 'threshold'));
    }
    custom.clear();
  };
  const focus = (name: string): void => find(name)?.focus({ preventScroll: true });
  const close = (): void => {
    open = false;
    message = '';
    editor = null;
    host.replaceChildren();
  };
  const cancel = (): void => {
    if (writing) return;
    forgetDrafts();
    close();
    page.render();
    focus('dream-edit');
  };

  const removable = (): number => data()?.values.filter((entry) => entry.path[0] === 'dreamer').length ?? 0;
  const revert = async (): Promise<void> => {
    if (writing || !writable() || !removable()) return;
    const asked = generation;
    const token = data()!.token;
    const sure = await confirmDialog({
      title: t().dreamerRevertTitle, lines: [fill(t().dreamerRevertText, { count: removable() }), t().dreamerRevertKept],
      confirm: t().dreamerRevert, cancel: t().dialogCancel,
    });
    if (!sure || asked !== generation) return;
    const result = await send('config-revert', { project: project.identity, token }, t().dreamerReverted);
    // The button goes when nothing is left to remove.
    if (result?.kind === 'done') focus('dream-save');
  };

  const buildEditor = (): Editor => {
    const words = t();
    const tasks = new Map<string, Controls>();
    const rows = Object.entries(TASKS).map(([task, [labelKey]]) => {
      const label = words[labelKey];
      const select = node('select', 'dreamer-input') as HTMLSelectElement;
      select.setAttribute('data-focus', `dream-preset:${task}`);
      select.setAttribute('aria-label', fill(words.dreamerScheduleLabel, { name: label }));
      select.append(...[...PRESETS.map(([cron, name]) => [cron, words[name]] as const), [CUSTOM, words.presetCustom] as const].map(([value, text]) => {
        const option = node('option', '', text) as HTMLOptionElement;
        option.value = value;
        return option;
      }));
      select.addEventListener('change', () => {
        if (writing) return;
        if (select.value !== CUSTOM) {
          custom.delete(task);
          edit(task, 'schedule', select.value);
          return;
        }
        custom.add(task);
        const now = draft(task, 'schedule') ?? current(task, 'schedule');
        edit(task, 'schedule', now || onSchedule(task));
      });
      const cron = node('input', 'dreamer-input mono') as HTMLInputElement;
      cron.setAttribute('data-focus', `dream-cron:${task}`);
      cron.setAttribute('aria-label', fill(words.dreamerCronLabel, { name: label }));
      cron.setAttribute('placeholder', words.dreamerCronEmpty);
      cron.setAttribute('spellcheck', 'false');
      cron.addEventListener('input', () => edit(task, 'schedule', cron.value));
      let threshold: HTMLInputElement | null = null;
      if (task in THRESHOLDS) {
        threshold = node('input', 'dreamer-input') as HTMLInputElement;
        threshold.setAttribute('data-focus', `dream-threshold:${task}`);
        threshold.setAttribute('type', 'number');
        threshold.setAttribute('min', '2');
        threshold.setAttribute('max', '20');
        threshold.setAttribute('aria-label', `${label}: ${words.dreamerThreshold}`);
        threshold.setAttribute('placeholder', fill(words.dreamerThresholdDefault, { count: THRESHOLDS[task]! }));
        const input = threshold;
        input.addEventListener('input', () => edit(task, 'threshold', input.value));
      }
      const said = node('span', 'dreamer-cron-human');
      tasks.set(task, { select, cron, words: said, threshold });
      return append(node('div', 'dreamer-edit-row'),
        append(node('div', 'dreamer-edit-name'), node('span', '', label), node('code', '', task)),
        append(node('div', 'dreamer-edit-fields'), select, cron, said,
          threshold && append(node('label', 'dreamer-edit-threshold'), node('span', '', words.dreamerThreshold), threshold)));
    });
    const notes = node('div');
    const status = node('p', 'dreamer-save-status');
    status.setAttribute('role', 'status');
    const saveButton = button('mc-button', words.dreamerSave, 'dream-save', save);
    const cancelButton = button('mc-button', words.dialogCancel, 'dream-cancel', cancel);
    const revertButton = button('mc-button', words.dreamerRevert, 'dream-revert', () => void revert());
    const element = append(node('div', 'dreamer-editor'),
      node('p', 'mcp-note', words.dreamerEditNote), notes, ...rows, node('p', 'dreamer-hint', words.dreamerCronHint),
      append(node('div', 'dreamer-edit-actions'), saveButton, cancelButton, revertButton), status);
    return { element, notes, tasks, save: saveButton, cancel: cancelButton, revert: revertButton, status };
  };

  /** What the user must know before a change. */
  const notes = (): HTMLElement[] => {
    const words = t();
    const found = data();
    const say = (text: string, className = '') => node('p', `mcp-note dreamer-note ${className}`.trim(), text);
    if (!page.editing.allowed()) return hasDrafts() ? [say(words['write_editing-off'])] : [];
    if (!found) return settings.failure ? [say(words.dreamerSettingsFailed)] : [];
    return [
      ...settings.failure ? [say(words.dreamerSettingsFailed)] : [],
      ...found.blocked ? [say(words.dreamerBlocked)] : [],
      ...found.dreamer.oldKeys ? [say(words.dreamerOldKeys)] : [],
      ...!found.dreamer.block ? [say(words.dreamerTurnsOn)] : found.dreamer.disabled ? [say(words.dreamerOffNote)] : [],
    ];
  };

  const setAttribute = (element: HTMLElement, name: string, on: boolean): void => {
    if (on) element.setAttribute(name, 'true');
    else element.removeAttribute(name);
  };

  /** Fills the editor. Its fields stay, so that typing is not interrupted. */
  const renderEditor = (): void => {
    if (!data() || !(open || hasDrafts()) || !(page.editing.allowed() || hasDrafts())) {
      if (host.children.length) host.replaceChildren();
      editor = null;
      return;
    }
    editor ??= buildEditor();
    if (host.children[0] !== editor.element) host.replaceChildren(editor.element);
    const words = t();
    for (const [task, controls] of editor.tasks) {
      const value = draft(task, 'schedule') ?? current(task, 'schedule');
      const preset = !custom.has(task) && PRESETS.some(([cron]) => cron === value);
      controls.select.value = preset ? value : CUSTOM;
      if (controls.cron.value !== value) controls.cron.value = value;
      const shaped = value.trim() === '' || value.trim().split(/\s+/).length === 5;
      controls.words.textContent = shaped ? describeCron(value, page.locale()) : words.dreamerCronInvalid;
      controls.words.className = shaped ? 'dreamer-cron-human' : 'dreamer-cron-human invalid';
      // Text that is typed while a write runs would be lost.
      controls.select.disabled = writing;
      controls.cron.readOnly = writing;
      if (controls.threshold) {
        const threshold = draft(task, 'threshold') ?? current(task, 'threshold');
        if (controls.threshold.value !== threshold) controls.threshold.value = threshold;
        controls.threshold.readOnly = writing;
      }
    }
    editor.notes.replaceChildren(...notes());
    setAttribute(editor.save, 'aria-disabled', writing || !writable() || !changesOf().length);
    setAttribute(editor.cancel, 'aria-disabled', writing);
    setAttribute(editor.revert, 'aria-disabled', writing || !writable());
    editor.revert.hidden = !removable();
    editor.status.textContent = message;
  };

  return {
    element: host,
    resources: (): Resource<Settings>[] => page.editing.allowed() ? [settings] : [],
    render: (): void => {
      renderEditor();
      if (page.editing.allowed() && !settings.data && !settings.loading && !settings.failure) void settings.reload();
    },
    /** True while the editor takes the place of the task cards. */
    editing: (): boolean => !!data() && (open || hasDrafts()) && (page.editing.allowed() || hasDrafts()),
    /** The lines above the task cards, while the editor is closed. */
    notes: (): HTMLElement[] => {
      if (!page.editing.allowed() || open || hasDrafts()) return [];
      const status = node('p', 'dreamer-save-status', switched ? '' : message);
      status.setAttribute('role', 'status');
      return [...notes(), status];
    },
    /** The button of the project line that opens the schedules. */
    gear: (): HTMLElement | null => {
      if (!page.editing.allowed() || !data()) return null;
      const words = t();
      const gear = button('dreamer-gear', '⚙', 'dream-edit', () => {
        // Changed text is given up with Cancel only.
        if (hasDrafts()) return;
        if (open) return cancel();
        open = true;
        message = '';
        disarm();
        page.render();
      });
      gear.setAttribute('title', words.dreamerConfigure);
      gear.setAttribute('aria-label', words.dreamerConfigure);
      gear.setAttribute('aria-expanded', String(open || hasDrafts()));
      return gear;
    },
    /** The switch of a task card, and what a second click does. */
    control: (task: string): { toggle: HTMLElement; ask: HTMLElement | null } | null => {
      if (!page.editing.allowed() || !data()) return null;
      const words = t();
      const on = current(task, 'schedule') !== '';
      const label = words[TASKS[task]![0]];
      const name = fill(on ? words.dreamerDisableTask : words.dreamerEnableTask, { name: label });
      const element = button(`dreamer-toggle ${on ? 'on' : 'off'}`, '', `dream-switch:${task}`, () => toggle(task));
      element.setAttribute('role', 'switch');
      element.setAttribute('aria-checked', String(on));
      element.setAttribute('aria-label', name);
      element.setAttribute('title', name);
      setAttribute(element, 'aria-disabled', writing || !writable());
      element.append(node('span', 'dreamer-toggle-knob'));
      const again = !data()!.dreamer.block ? words.dreamerAgainTurnsOn : on ? words.dreamerAgainDisable : words.dreamerAgainEnable;
      const said = armed?.task === task ? again : switched === task ? message : '';
      const ask = said ? node('div', 'dreamer-arm-note', said) : null;
      ask?.setAttribute('role', 'status');
      return { toggle: element, ask };
    },
    leave: (): void => {
      generation += 1;
      disarm();
      // Changed text stays in the drafts. Nothing else that was read stays.
      close();
      custom.clear();
      settings.reset();
    },
  };
};
