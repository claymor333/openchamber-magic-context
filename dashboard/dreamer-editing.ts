// Changes of a project's Dreamer tasks, as in the dashboard's DreamerPanel.tsx (the switch of a card)
// and DreamerProjectConfigPanel.tsx (the schedules). The settings are written to the project's
// magic-context.jsonc. The editor is in the page here, not in a window of its own.
import { validText } from '../service/config-keys.js';
import { settingsSchema, type Settings } from '../dashboard-settings-shared.js';
import { parseDto, type ProjectCard } from '../dashboard-shared.js';
import { needsRestart } from './config-fields.js';
import { confirmDialog } from './confirm.js';
import { copy, type Copy } from './copy.js';
import { cronSaid, CUSTOM, FALLBACK_CRON, PRESETS, TASKS, THRESHOLDS } from './dreamer-rules.js';
import { append, button, fill, node } from './dom.js';
import { writeMessage, type WriteResult, runningWrites } from './editing.js';
import { HARNESSES, modelName, pickButton, qualifierOf, thinkingLevels, validModel, validVariant, type Harness } from './model-field.js';
import { createResource, type Resource } from './resource.js';
import type { Page } from './view.js';

/** A second click on a switch within this time saves. */
const ARMED_MS = 3_000;

type ModelField = `model:${Harness}` | `qualifier:${Harness}`;
type Field = 'schedule' | 'threshold' | ModelField;
type Change = { path: string[]; value: unknown } | { path: string[]; remove: true };
type Controls = {
  select: HTMLSelectElement;
  cron: HTMLInputElement;
  words: HTMLElement;
  threshold: HTMLInputElement | null;
  /** The model of the task for the chosen harness, and its qualifier. Null for a form of its own. */
  model: HTMLInputElement | null;
  pick: HTMLElement | null;
  qualifier: HTMLInputElement | HTMLSelectElement | null;
  said: HTMLElement;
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

const runningOf = runningWrites(false);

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
  const running = runningOf(page, project.identity);
  let open = false;
  let armed: { task: string; timer: ReturnType<typeof setTimeout> } | null = null;
  let message = '';
  /** The task whose switch sent the last write: its card shows the answer. */
  let switched: string | null = null;
  let editor: Editor | null = null;
  /** What stands in the editor's place while the editor cannot be shown and there is unsaved text. */
  let kept: { element: HTMLElement; failed: HTMLElement; unsaved: HTMLElement; discard: HTMLElement } | null = null;
  /** The harness whose task models the editor shows. */
  let harness: Harness = 'opencode';
  /** The tasks for which the user chose a custom schedule in the list. */
  const custom = new Set<string>();
  /** The editor's place in the tab. */
  const host = node('div', 'dreamer-editor-host');
  /** The place above the task cards for unsaved text whose fields cannot be filled. */
  const keptHost = node('div', 'dreamer-editor-host');

  const t = (): Copy => copy[page.locale()];
  const key = (task: string, field: Field): string => `dreamer:${project.identity}:${task}:${field}`;
  const draft = (task: string, field: Field): string | undefined => page.drafts.get(key(task, field));
  const MODEL_FIELDS: ModelField[] = HARNESSES.flatMap(([name]) => [`model:${name}`, `qualifier:${name}`] as ModelField[]);
  const FIELDS: Field[] = ['schedule', 'threshold', ...MODEL_FIELDS];
  const hasDrafts = (): boolean => Object.keys(TASKS).some((task) => FIELDS.some((field) => draft(task, field) !== undefined));
  const data = (): Settings | null => settings.data;
  /** Whether a change of the tasks can be sent. */
  const writable = (): boolean => page.editing.allowed() && !!data()?.token && !data()!.dreamer.oldKeys;

  const stored = (list: Settings['values'], task: string): number | undefined => {
    const found = list.find((entry) => entry.path.join('.') === `dreamer.tasks.${task}.promotion_threshold`);
    return typeof found?.value === 'number' ? found.value : undefined;
  };
  const modelPath = (task: string, field: ModelField): string[] => {
    const [kind, name] = field.split(':') as ['model' | 'qualifier', Harness];
    return ['dreamer', name, 'tasks', task, kind === 'model' ? 'model' : qualifierOf(name)];
  };
  const entry = (list: Settings['values'] | undefined, path: string[]) => list?.find((item) => item.path.join('.') === path.join('.'));
  /** A value that the page cannot show in a field: hidden, or an entry with its own settings. */
  const fixed = (task: string, field: ModelField): boolean => {
    const own = entry(data()?.values, modelPath(task, field));
    return !!own && (own.hidden || typeof own.value !== 'string');
  };
  const current = (task: string, field: Field): string => {
    if (field !== 'schedule' && field !== 'threshold') {
      const own = entry(data()?.values, modelPath(task, field))?.value;
      return typeof own === 'string' ? own : '';
    }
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

  const invalid = (field: ModelField, text: string): boolean => {
    if (text.trim() === '') return false;
    const [kind, name] = field.split(':') as ['model' | 'qualifier', Harness];
    if (kind === 'model') return !validModel(text.trim());
    return name === 'opencode' ? !validVariant(text.trim()) : !thinkingLevels(name).includes(text);
  };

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
    for (const field of MODEL_FIELDS) {
      const text = draft(task, field);
      if (text === undefined || text.trim() === current(task, field) || fixed(task, field)) continue;
      const path = modelPath(task, field);
      const change: Change | null = text.trim() !== '' ? { path, value: text.trim() }
        : entry(data()!.values, path) ? { path, remove: true } : null;
      if (change) found.push({ change, draft: [key(task, field), text] });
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
    if (running.write) return null;
    running.write = true;
    message = '';
    switched = from;
    page.render();
    const asked = generation;
    const result = await page.editing.write(name, body);
    running.write = false;
    if (result.kind === 'done') saved();
    if (asked !== generation) {
      // The tab was left meanwhile. The one on screen reads for itself.
      running.reread?.();
      return null;
    }
    message = writeMessage(result, page.locale()) ?? done;
    void settings.reloadFresh();
    changed();
    page.render();
    return result;
  };

  /** Magic Context reads schedules and models again while it runs, but only with a block at its start. */
  const savedText = (): string => data()!.dreamer.block ? t().dreamerSaved : `${t().configSaved} · ${t().restartNeeded}`;

  const toggle = (task: string): void => {
    if (running.write || !writable()) return;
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
    }, savedText(), undefined, task);
  };

  const bad = (): boolean => Object.keys(TASKS).some((task) => {
    const schedule = draft(task, 'schedule');
    return schedule !== undefined && !validText('schedule', schedule.trim()) || MODEL_FIELDS.some((field) => {
      const text = draft(task, field);
      return text !== undefined && invalid(field, text);
    });
  });

  const save = (): void => {
    if (running.write || !writable() || bad()) return;
    const changes = changesOf();
    if (!changes.length) return;
    void send('config-save', {
      scope: 'project', project: project.identity, token: data()!.token, changes: changes.map((entry) => entry.change),
    }, savedText(), () => {
      for (const { draft: [name, value] } of changes) if (page.drafts.get(name) === value) page.drafts.clear(name);
    });
  };

  const forgetDrafts = (): void => {
    for (const task of Object.keys(TASKS)) for (const field of FIELDS) page.drafts.clear(key(task, field));
    custom.clear();
  };
  const focus = (name: string): void => find(name)?.focus({ preventScroll: true });
  const close = (): void => {
    open = false;
    message = '';
    editor = null;
    kept = null;
    host.replaceChildren();
    keptHost.replaceChildren();
  };
  const cancel = (): void => {
    if (running.write) return;
    forgetDrafts();
    close();
    page.render();
    focus('dream-edit');
  };

  const removable = (): number => data()?.values.filter((entry) => entry.path[0] === 'dreamer').length ?? 0;
  const revert = async (): Promise<void> => {
    if (running.write || !writable() || !removable()) return;
    const asked = generation;
    const token = data()!.token;
    const sure = await confirmDialog({
      title: t().dreamerRevertTitle, lines: [fill(t().dreamerRevertText, { count: removable() }), t().dreamerRevertKept,
        ...data()!.dreamer.inheritedBlock ? [] : [t().dreamerRevertStops]],
      confirm: t().dreamerRevert, cancel: t().dialogCancel,
    });
    if (!sure || asked !== generation) return;
    // What Magic Context does not read again, and the removal of the block itself, wait for a restart.
    const restart = !data()!.dreamer.inheritedBlock
      || data()!.values.some((entry) => entry.path[0] === 'dreamer' && needsRestart(entry.path.join('.')));
    const result = await send('config-revert', { project: project.identity, token },
      restart ? `${t().dreamerReverted} · ${t().restartNeeded}` : t().dreamerReverted);
    // The button goes when nothing is left to remove.
    if (result?.kind === 'done') focus('dream-save');
  };

  const showHarness = (next: Harness): void => {
    if (running.write || next === harness) return;
    harness = next;
    editor = null;
    page.render();
    focus(`dream-harness:${next}`);
  };

  /** The model fields of one task, for the chosen harness. */
  const modelFields = (task: string, label: string, of: () => Editor['tasks']): Pick<Controls, 'model' | 'pick' | 'qualifier' | 'said'> & { row: HTMLElement } => {
    const words = t();
    const modelField: ModelField = `model:${harness}`;
    const qualifierField: ModelField = `qualifier:${harness}`;
    const said = node('span', 'dreamer-cron-human');
    const row = append(node('div', 'dreamer-edit-model'), node('span', '', words.modelLabel));
    if (fixed(task, modelField) || fixed(task, qualifierField)) {
      const value = entry(data()!.values, modelPath(task, modelField));
      if (value && !value.hidden) row.append(node('code', '', modelName(value.value)));
      row.append(node('span', 'dreamer-cron-human', words.modelOwnForm));
      return { model: null, pick: null, qualifier: null, said, row };
    }
    const input = node('input', 'dreamer-input mono') as HTMLInputElement;
    input.setAttribute('data-focus', `dream-model:${task}`);
    input.setAttribute('aria-label', `${label}: ${words.modelLabel}`);
    input.setAttribute('spellcheck', 'false');
    const inherited = entry(data()?.inherited, modelPath(task, modelField))?.value;
    input.setAttribute('placeholder', modelName(inherited) ? fill(words.configInheritedValue, { value: modelName(inherited) }) : words.modelUse);
    input.addEventListener('input', () => edit(task, modelField, input.value));
    const pick = harness === 'opencode' ? pickButton(page, words.modelChoose, `dream-pick:${task}`, () => input.value.trim(), (model) => {
      // A choice for a closed editor is dropped.
      if (!running.write && writable() && editor?.tasks === of()) edit(task, modelField, model);
    }, () => {
      message = t().modelPickFailed;
      page.render();
    }) : null;
    let qualifier: HTMLInputElement | HTMLSelectElement;
    if (harness === 'opencode') {
      const text = node('input', 'dreamer-input') as HTMLInputElement;
      text.setAttribute('spellcheck', 'false');
      text.setAttribute('placeholder', words.modelQualifier);
      text.addEventListener('input', () => edit(task, qualifierField, text.value));
      qualifier = text;
    } else {
      const list = node('select', 'dreamer-input') as HTMLSelectElement;
      list.append(...['', ...thinkingLevels(harness)].map((value) => {
        const option = node('option', '', value || words.modelQualifier) as HTMLOptionElement;
        option.value = value;
        return option;
      }));
      list.addEventListener('change', () => { if (!running.write) edit(task, qualifierField, list.value); });
      qualifier = list;
    }
    qualifier.setAttribute('data-focus', `dream-qualifier:${task}`);
    qualifier.setAttribute('aria-label', `${label}: ${words.modelQualifier}`);
    row.append(input, ...pick ? [pick] : [], qualifier, said);
    return { model: input, pick, qualifier, said, row };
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
        if (running.write) return;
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
      const { row: models, ...model } = modelFields(task, label, () => tasks);
      tasks.set(task, { select, cron, words: said, threshold, ...model });
      return append(node('div', 'dreamer-edit-row'),
        append(node('div', 'dreamer-edit-name'), node('span', '', label), node('code', '', task)),
        append(node('div', 'dreamer-edit-fields'), select, cron, said,
          threshold && append(node('label', 'dreamer-edit-threshold'), node('span', '', words.dreamerThreshold), threshold), models));
    });
    const notes = node('div');
    const status = node('p', 'dreamer-save-status');
    status.setAttribute('role', 'status');
    const saveButton = button('btn sm', words.dreamerSave, 'dream-save', save);
    const cancelButton = button('btn sm', words.dialogCancel, 'dream-cancel', cancel);
    const revertButton = button('btn sm', words.dreamerRevert, 'dream-revert', () => void revert());
    const tabs = append(node('div', 'dreamer-harness'), ...HARNESSES.map(([name, text]) => {
      const tab = button('btn sm', text, `dream-harness:${name}`, () => showHarness(name));
      tab.setAttribute('aria-pressed', String(name === harness));
      return tab;
    }));
    const element = append(node('div', 'dreamer-editor'),
      node('p', 'mcp-note', words.dreamerEditNote), notes, tabs, ...rows, node('p', 'dreamer-hint', words.dreamerCronHint),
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
      ...found.dreamer.oldKeys ? [say([words.dreamerOldKeys,
        ...found.dreamer.oldKeysFile ? [fill(words.dreamerOldKeysIn, { file: found.dreamer.oldKeysFile })] : []].join(' '))] : [],
      ...!found.dreamer.block ? [say(words.dreamerTurnsOn)]
        : found.dreamer.disabled ? [say(found.dreamer.legacyOff === 'user' ? words.dreamerOffUser : words.dreamerOffNote)] : [],
    ];
  };

  /** What this tab does when a write ends that was sent before it was opened again. */
  const reread = (): void => {
    void settings.reloadFresh();
    changed();
    page.render();
  };

  const setAttribute = (element: HTMLElement, name: string, on: boolean): void => {
    if (on) element.setAttribute(name, 'true');
    else element.removeAttribute(name);
  };

  const discard = (): void => {
    // A write that is refused would leave nothing of what it sent.
    if (running.write) return;
    forgetDrafts();
    close();
    page.render();
    // The button goes with the text.
    document.body.querySelector<HTMLElement>('[data-focus="project-tab:dreamer"]')?.focus({ preventScroll: true });
  };

  /**
   * Unsaved text is said and given up here when its fields cannot be filled: editing is off, or the
   * settings cannot be read.
   */
  const renderKept = (): boolean => {
    if (!hasDrafts() || data() || (page.editing.allowed() && !settings.failure)) {
      if (keptHost.children.length) keptHost.replaceChildren();
      return false;
    }
    if (!kept) {
      const failed = node('p', 'mcp-note dreamer-note');
      const unsaved = node('p', 'mcp-note dreamer-note');
      const button_ = button('btn sm', t().configDiscard, 'dream-discard', discard);
      // In a box of its own the button keeps its width.
      kept = { element: append(node('div', 'dreamer-editor'), failed, unsaved, append(node('div'), button_)), failed, unsaved, discard: button_ };
    }
    const words = t();
    kept.failed.textContent = words.dreamerSettingsFailed;
    kept.failed.hidden = !page.editing.allowed();
    kept.unsaved.textContent = words.configUnsaved;
    kept.discard.textContent = words.configDiscard;
    setAttribute(kept.discard, 'aria-disabled', running.write);
    if (keptHost.children[0] !== kept.element) keptHost.replaceChildren(kept.element);
    if (host.children.length) host.replaceChildren();
    editor = null;
    return true;
  };

  /** Fills the editor. Its fields stay, so that typing is not interrupted. */
  const renderEditor = (): void => {
    if (renderKept()) return;
    // Kept text opens the editor, so that it stays open when a save clears the text.
    if (hasDrafts()) open = true;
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
      const check = cronSaid(value, task, page.locale());
      controls.words.textContent = check.text;
      controls.words.className = check.ok ? 'dreamer-cron-human' : 'dreamer-cron-human invalid';
      // Text that is typed while a write runs would be lost.
      controls.select.disabled = running.write;
      controls.cron.readOnly = running.write;
      if (controls.model && controls.qualifier) {
        const modelField: ModelField = `model:${harness}`;
        const qualifierField: ModelField = `qualifier:${harness}`;
        const model = draft(task, modelField) ?? current(task, modelField);
        if (controls.model.value !== model) controls.model.value = model;
        controls.model.readOnly = running.write;
        const qualifier = draft(task, qualifierField) ?? current(task, qualifierField);
        if (controls.qualifier.value !== qualifier) controls.qualifier.value = qualifier;
        if (harness === 'opencode') (controls.qualifier as HTMLInputElement).readOnly = running.write;
        else controls.qualifier.disabled = running.write;
        if (controls.pick) setAttribute(controls.pick, 'aria-disabled', running.write || !writable());
        controls.model.setAttribute('aria-invalid', String(invalid(modelField, model)));
        controls.said.textContent = invalid(modelField, model) ? words.modelFormat
          : invalid(qualifierField, qualifier) ? words.variantFormat : '';
      }
      if (controls.threshold) {
        const threshold = draft(task, 'threshold') ?? current(task, 'threshold');
        if (controls.threshold.value !== threshold) controls.threshold.value = threshold;
        controls.threshold.readOnly = running.write;
      }
    }
    const changes = changesOf();
    const models = changes.some(({ change }) => 'value' in change && change.path[1] !== 'tasks');
    editor.notes.replaceChildren(...notes(), ...models ? [node('p', 'mcp-note dreamer-note', words.modelNote)] : []);
    setAttribute(editor.save, 'aria-disabled', running.write || !writable() || bad() || !changes.length);
    setAttribute(editor.cancel, 'aria-disabled', running.write);
    setAttribute(editor.revert, 'aria-disabled', running.write || !writable());
    editor.revert.hidden = !removable();
    editor.status.textContent = message;
  };

  return {
    element: host,
    kept: keptHost,
    resources: (): Resource<Settings>[] => page.editing.allowed() ? [settings] : [],
    render: (): void => {
      running.reread = reread;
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
      setAttribute(element, 'aria-disabled', running.write || !writable());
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
      harness = 'opencode';
      settings.reset();
      if (running.reread === reread) running.reread = null;
    },
  };
};
