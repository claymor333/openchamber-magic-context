// The forms of the Config page: the settings that the dashboard's ConfigEditor.tsx shows and that
// Magic Context takes from that file, with one Save for the file. Only listed settings have a control;
// the service checks each change again.
import { settingsSchema, type PermittedSetting, type Settings } from '../dashboard-settings-shared.js';
import { parseDto, type ConfigRow } from '../dashboard-shared.js';
import { copy, type Copy } from './copy.js';
import { append, button, fill, node } from './dom.js';
import { writeMessage } from './editing.js';
import { createResource, type Resource } from './resource.js';
import type { Page } from './view.js';

export type ConfigTargetName = { scope: 'user' } | { scope: 'project'; id: string };

/** The draft of an entry that Save removes. */
const REMOVE = '\u0000';

type Change = { path: string[]; value: unknown } | { path: string[]; remove: true };
type Field = { path: string[]; rule: PermittedSetting; map: boolean };

/** What the Config view needs to draw a file with controls. */
export type ConfigForm = {
  /** The rows of the file, with one for each listed setting that the file does not set. */
  rows: (rows: ConfigRow[]) => ConfigRow[];
  /** A row that stays in its section, although the setting above it is off. */
  keep: (key: string) => boolean;
  /** The control of a row, or null where the page shows the value only. */
  control: (row: ConfigRow, label: string) => HTMLElement | null;
  /** The form that adds the value of one model, below the last row of its setting. */
  add: (row: ConfigRow, next: ConfigRow | undefined) => HTMLElement | null;
  section: (item: HTMLElement, rows: ConfigRow[]) => void;
  /** The line with Save. */
  bar: () => HTMLElement;
};

export type ConfigEditing = ReturnType<typeof createConfigEditing>;

export const createConfigEditing = ({ page, changed, find }: {
  page: Page;
  /** Reads the shown file again after a write. */
  changed: () => Promise<void>;
  find: (name: string) => HTMLElement | null;
}) => {
  let target: ConfigTargetName | null = null;
  let generation = 0;
  let writing = false;
  /** The paths that the user changed or added, by file. Their texts are in the drafts. */
  const touched = new Map<string, Map<string, string[]>>();
  const messages = new Map<string, string>();
  /** What the drawn controls do when a text or the state of a write changes. */
  let updates: Array<() => void> = [];

  const settings: Resource<Settings> = createResource(
    () => page.get('/dashboard/settings', target?.scope === 'project' ? { scope: 'project', id: target.id } : { scope: 'user' }),
    (body) => parseDto(settingsSchema, body), () => page.render());

  const t = (): Copy => copy[page.locale()];
  const fileName = (): string => target?.scope === 'project' ? target.id : 'user';
  const draftKey = (path: string[]): string => `config:${fileName()}:${JSON.stringify(path)}`;
  const draft = (path: string[]): string | undefined => page.drafts.get(draftKey(path));
  const paths = (): Map<string, string[]> => touched.get(fileName()) ?? touched.set(fileName(), new Map()).get(fileName())!;
  const data = (): Settings | null => settings.data;

  const entryIn = (list: Settings['values'], path: string[]) => list.find((entry) => JSON.stringify(entry.path) === JSON.stringify(path));
  const own = (path: string[]) => entryIn(data()?.values ?? [], path);
  const above = (path: string[]) => entryIn(data()?.inherited ?? [], path);

  /** The listed setting that a row names, and its path. A model name can hold dots. */
  const fieldOf = (key: string): Field | null => {
    const list = data()?.permitted ?? [];
    const exact = list.find((rule) => rule.key === key);
    if (exact) return { path: key.split('.'), rule: exact, map: false };
    const map = list.find((rule) => rule.map && key.startsWith(`${rule.key}.`));
    return map ? { path: [...map.key.split('.'), key.slice(map.key.length + 1)], rule: map, map: true } : null;
  };
  const scheduleTask = (path: string[]): string | null => path[1] === 'tasks' && path.at(-1) === 'schedule' ? path[2]! : null;

  /** What the file says now, as the control shows it. */
  const current = ({ path, rule, map }: Field): string => {
    const task = scheduleTask(path);
    if (task) return data()?.dreamer.schedules[task] ?? '';
    const value = own(path)?.value;
    if (rule.type === 'boolean') return String(value ?? above(path)?.value ?? (map ? undefined : rule.fallback) ?? false);
    return value === undefined || value === null ? '' : String(value);
  };
  const shownValue = (field: Field): string => {
    const text = draft(field.path);
    return text === undefined || text === REMOVE ? current(field) : text;
  };

  const invalid = (rule: PermittedSetting, text: string): boolean => {
    if (rule.type !== 'number' || text.trim() === '') return false;
    const value = Number(text);
    return !Number.isFinite(value) || (rule.min !== null && value < rule.min) || (rule.max !== null && value > rule.max)
      || (rule.integer && !Number.isInteger(value));
  };

  /** What Save sends, and the draft that each change comes from. */
  const changes = (): Array<{ change: Change; key: string; text: string; bad: boolean }> => [...paths().values()].flatMap((path) => {
    const key = draftKey(path);
    const text = page.drafts.get(key);
    const field = fieldOf(path.join('.'));
    if (text === undefined || !field) return [];
    const set = own(path) !== undefined;
    const one = (change: Change) => [{ change, key, text, bad: invalid(field.rule, text) }];
    if (text === REMOVE) return set ? one({ path, remove: true }) : [];
    if (text === current(field)) return [];
    if (field.rule.type === 'boolean') return one({ path, value: text === 'true' });
    // A schedule is never removed: an empty one turns the task off.
    if (field.rule.type === 'schedule') return one({ path, value: text.trim() });
    if (text.trim() === '') return set ? one({ path, remove: true }) : [];
    return one({ path, value: field.rule.type === 'number' ? Number(text) : text.trim() });
  });

  /** Whether the file can be changed at all: what was read allows it. */
  const open = (): boolean => !!data() && !data()!.blocked && (page.editing.allowed() || changes().length > 0);
  const locked = (field: Field): boolean => !!data()!.dreamer.oldKeys && field.path[0] === 'dreamer' && field.path[1] === 'tasks';
  const writable = (): boolean => !writing && page.editing.allowed() && !!data()?.token;

  const refresh = (): void => updates.forEach((update) => update());

  /** Keeps the text of one setting, or forgets it when the file says the same. */
  const edit = (field: Field, text: string): void => {
    const key = draftKey(field.path);
    const set = own(field.path) !== undefined;
    if (text === current(field) || (!set && text === '' && field.rule.type !== 'schedule' && !field.map)) {
      page.drafts.clear(key);
    } else {
      paths().set(JSON.stringify(field.path), field.path);
      page.drafts.set(key, text);
    }
    messages.delete(fileName());
    refresh();
  };

  const forget = (keys: Array<{ key: string; text?: string }>): void => {
    for (const { key, text } of keys) if (text === undefined || page.drafts.get(key) === text) page.drafts.clear(key);
    for (const [name, path] of paths()) if (draft(path) === undefined) paths().delete(name);
  };

  const save = async (): Promise<void> => {
    const list = changes();
    if (!writable() || !list.length || list.some((entry) => entry.bad)) return;
    const file = target!;
    const name = fileName();
    const map = paths();
    writing = true;
    messages.delete(name);
    refresh();
    const result = await page.editing.write('config-save', {
      ...file.scope === 'user' ? { scope: 'user' } : { scope: 'project', id: file.id },
      token: data()!.token, changes: list.map((entry) => entry.change),
    });
    messages.set(name, writeMessage(result, page.locale()) ?? t().configSaved);
    // The fields stay read-only until they show what the file says now. A view that was left reads
    // nothing; when the user came back before the answer, it reads here.
    if (target) await Promise.all([settings.reloadFresh(), changed()]);
    if (result.kind === 'done') {
      for (const { key, text } of list) if (page.drafts.get(key) === text) page.drafts.clear(key);
      for (const [entry, path] of map) if (page.drafts.get(`config:${name}:${JSON.stringify(path)}`) === undefined) map.delete(entry);
    }
    writing = false;
    if (!target) return;
    page.render();
    refresh();
  };

  const discard = (): void => {
    if (writing) return;
    forget([...paths().values()].map((path) => ({ key: draftKey(path) })));
    messages.delete(fileName());
    page.render();
  };

  const setAttribute = (element: HTMLElement, name: string, on: boolean): void => {
    if (on) element.setAttribute(name, 'true');
    else element.removeAttribute(name);
  };

  const inherited = (field: Field): string => {
    const value = above(field.path)?.value;
    if (value !== undefined && value !== null) return fill(t().configInheritedValue, { value: String(value) });
    const fallback = field.map ? null : field.rule.fallback;
    const task = scheduleTask(field.path);
    if (task) return data()!.dreamer.defaults[task] ?? '';
    return fallback === null || typeof fallback === 'object' ? '' : fill(t().configDefaultValue, { value: String(fallback) });
  };

  const toggle = (row: ConfigRow, field: Field, name: string): HTMLElement => {
    const inverse = row.key === 'dreamer.disable';
    const element = button('config-switch', '', `config-input:${row.key}`, () => {
      if (writing || !page.editing.allowed() || locked(field)) return;
      edit(field, String(shownValue(field) !== 'true'));
      page.render();
    });
    const slider = node('span', 'toggle-slider');
    slider.setAttribute('aria-hidden', 'true');
    const label = node('span', 'toggle-label');
    element.setAttribute('role', 'switch');
    element.setAttribute('aria-label', name);
    append(element, slider, label);
    updates.push(() => {
      const on = (shownValue(field) === 'true') !== inverse;
      element.setAttribute('aria-checked', String(on));
      slider.className = on ? 'toggle-slider on' : 'toggle-slider';
      label.textContent = on ? t().configEnabled : t().configDisabled;
      setAttribute(element, 'aria-disabled', writing || !page.editing.allowed() || locked(field));
    });
    const source = draft(field.path) !== undefined || own(field.path) ? null
      : above(field.path) ? inherited(field) : (shownValue(field) === 'true') !== inverse ? t().configDefaultOn : t().configDefaultOff;
    return append(node('div', 'config-control config-switched'), element, source ? node('span', 'config-inherited', source) : null);
  };

  const input = (row: ConfigRow, field: Field, name: string): HTMLElement => {
    const element = node('input', 'config-edit') as HTMLInputElement;
    element.setAttribute('data-focus', `config-input:${row.key}`);
    element.setAttribute('aria-label', name);
    element.setAttribute('spellcheck', 'false');
    if (field.rule.type === 'number') {
      element.setAttribute('inputmode', 'decimal');
    }
    element.setAttribute('placeholder', inherited(field));
    element.value = shownValue(field);
    element.addEventListener('input', () => edit(field, element.value));
    const note = node('span', 'config-inherited');
    const remove = field.map && own(field.path) ? button('btn sm', '', `config-remove:${row.key}`, () => {
      if (writing || !page.editing.allowed()) return;
      if (draft(field.path) === REMOVE) forget([{ key: draftKey(field.path) }]);
      else {
        paths().set(JSON.stringify(field.path), field.path);
        page.drafts.set(draftKey(field.path), REMOVE);
      }
      messages.delete(fileName());
      refresh();
    }) : null;
    updates.push(() => {
      const removed = draft(field.path) === REMOVE;
      const value = shownValue(field);
      if (element.value !== value) element.value = value;
      // Text that is typed while a write runs would be lost.
      element.readOnly = writing || removed || !page.editing.allowed() || locked(field);
      const bad = !removed && invalid(field.rule, value);
      element.setAttribute('aria-invalid', String(bad));
      note.textContent = removed ? t().configRemoved
        : bad ? fill(t().configRange, { min: field.rule.min ?? '', max: field.rule.max ?? '∞' }) : '';
      if (!remove) return;
      remove.textContent = removed ? t().configKeep : t().configRemove;
      setAttribute(remove, 'aria-disabled', writing || !page.editing.allowed());
    });
    return append(node('div', 'config-control config-edited'), element, remove, note);
  };

  const adder = (rule: PermittedSetting): HTMLElement => {
    const words = t();
    const textKey = (part: string) => `config-add:${fileName()}:${rule.key}:${part}`;
    const part = (name: 'model' | 'value', label: string) => {
      const element = node('input', 'config-edit') as HTMLInputElement;
      element.setAttribute('data-focus', `config-add-${name}:${rule.key}`);
      element.setAttribute('aria-label', `${rule.key}: ${label}`);
      element.setAttribute('placeholder', label);
      element.setAttribute('spellcheck', 'false');
      element.value = page.drafts.get(textKey(name)) ?? '';
      element.addEventListener('input', () => {
        if (element.value === '') page.drafts.clear(textKey(name));
        else page.drafts.set(textKey(name), element.value);
        refresh();
      });
      return element;
    };
    const model = part('model', words.configModel);
    const value = part('value', words.configValue);
    const ready = () => {
      const name = model.value.trim();
      return name !== '' && !/\s/.test(name) && value.value.trim() !== '' && !invalid(rule, value.value);
    };
    const add = button('btn sm', words.configAdd, `config-add:${rule.key}`, () => {
      if (writing || !page.editing.allowed() || !ready()) return;
      const field: Field = { path: [...rule.key.split('.'), model.value.trim()], rule, map: true };
      edit(field, value.value.trim());
      page.drafts.clear(textKey('model'));
      page.drafts.clear(textKey('value'));
      model.value = value.value = '';
      page.render();
      find(`config-input:${field.path.join('.')}`)?.focus({ preventScroll: true });
    });
    updates.push(() => {
      model.readOnly = value.readOnly = writing || !page.editing.allowed();
      setAttribute(add, 'aria-disabled', writing || !page.editing.allowed() || !ready());
    });
    return append(node('div', 'config-add'), node('span', 'config-inherited', fill(words.configAddFor, { name: rule.key })), model, value, add);
  };

  /** The entries that the user added and that the file does not have yet. */
  const added = (): string[][] => [...paths().values()].filter((path) => draft(path) !== undefined && !own(path));

  const addedTo = (rule: PermittedSetting): boolean => added().some((path) => path.join('.').startsWith(`${rule.key}.`));

  const form: ConfigForm = {
    rows: (rows) => {
      if (!open()) return rows;
      const list = [...rows];
      const has = (key: string) => list.some((row) => row.key === key || row.key.startsWith(`${key}.`));
      const more = (key: string) => list.push({ key, group: 'advanced', show: 'unset', value: null, about: null });
      for (const rule of data()!.permitted) if (rule.group === 'general' && rule.map !== 'map' && !has(rule.key)) more(rule.key);
      for (const path of added()) if (!list.some((row) => row.key === path.join('.'))) more(path.join('.'));
      // A switch that the user turned shows the settings below it at once.
      return list.map((row) => {
        const field = fieldOf(row.key);
        return field?.rule.type === 'boolean' && (draft(field.path) !== undefined || row.value !== null || own(field.path) || above(field.path))
          ? { ...row, show: 'value' as const, value: shownValue(field) } : row;
      });
    },
    keep: (key) => {
      const field = open() ? fieldOf(key) : null;
      return !!field && draft(field.path) !== undefined;
    },
    control: (row, label) => {
      const field = open() && row.show !== 'set' && row.show !== 'unknown' ? fieldOf(row.key) : null;
      if (!field || field.rule.group !== 'general' || own(field.path)?.hidden || above(field.path)?.hidden && !own(field.path)) return null;
      // Settings that take a value for each model only have no value of their own.
      if (!field.map && field.rule.map === 'map') return null;
      // One value for all models cannot stand beside the entries that the user just added.
      if (!field.map && field.rule.map && addedTo(field.rule)) return null;
      // A setting with one value for each model can also hold one value; then there is no entry to change.
      if (field.map && !own(field.path) && !added().some((path) => path.join('.') === row.key) && !above(field.path)) return null;
      return field.rule.type === 'boolean' ? toggle(row, field, label) : input(row, field, label);
    },
    add: (row, next) => {
      const field = open() && page.editing.allowed() ? fieldOf(row.key) : null;
      if (!field?.rule.map || field.rule.group !== 'general') return null;
      const belongs = (key: string) => key === field.rule.key || key.startsWith(`${field.rule.key}.`);
      // One value for all models: the file cannot take an entry beside it.
      const base = field.rule.key.split('.');
      const whole = own(base) || draft(base) !== undefined;
      return (next && belongs(next.key)) || whole ? null : adder(field.rule);
    },
    section: (item, rows) => {
      updates.push(() => {
        const dirty = changes().some((entry) => rows.some((row) => row.key === entry.change.path.join('.')));
        setAttribute(item, 'data-unsaved', dirty);
      });
    },
    bar: () => {
      const words = t();
      const notes = node('div', 'config-form-notes');
      const status = node('p', 'config-form-status');
      status.setAttribute('role', 'status');
      const count = node('span', 'config-inherited');
      const saveButton = button('btn sm config-save', words.configSave, 'config-save', () => void save());
      const discardButton = button('btn sm', words.configDiscard, 'config-discard', discard);
      const actions = append(node('div', 'config-form-actions'), saveButton, discardButton, count);
      const element = append(node('div', 'config-form-bar'), notes, actions, status);
      updates.push(() => {
        const found = data();
        const list = found ? changes() : [];
        const say = (text: string) => node('p', 'note', text);
        const dreamer = list.some((entry) => entry.change.path[0] === 'dreamer');
        notes.replaceChildren(...[
          page.editing.allowed() ? null : words['write_editing-off'],
          settings.failure ? words.dreamerSettingsFailed : null,
          found?.blocked ? words.dreamerBlocked : null,
          found?.dreamer.oldKeys ? words.dreamerOldKeys : null,
          dreamer && !found!.dreamer.block ? words.dreamerTurnsOn : dreamer && found!.dreamer.disabled ? words.dreamerOffNote : null,
        ].filter((text): text is string => text !== null).map(say));
        actions.hidden = !open();
        setAttribute(saveButton, 'aria-disabled', !writable() || !list.length || list.some((entry) => entry.bad));
        setAttribute(discardButton, 'aria-disabled', writing || !list.length);
        count.textContent = list.length ? fill(words.configUnsaved, { count: list.length }) : '';
        status.textContent = messages.get(fileName()) ?? '';
      });
      return element;
    },
  };

  return {
    /** The file that the page shows, or null for the list of projects. */
    show: (next: ConfigTargetName | null): void => {
      if (JSON.stringify(next) === JSON.stringify(target)) return;
      target = next;
      generation += 1;
      // The controls of the file before are not on screen any more.
      updates = [];
      settings.reset();
    },
    resources: (): Resource<Settings>[] => target && page.editing.allowed() ? [settings] : [],
    /** The form to draw, or null for a page that only shows values. */
    form: (): ConfigForm | null => {
      updates = [];
      return target && (page.editing.allowed() || changes().length) ? form : null;
    },
    /** Changes when the controls must be drawn again. */
    signature: (): unknown => [page.editing.allowed(), settings.failure, data() && { ...data()!, observedAt: '' }, added(),
      // A turned switch shows or hides the settings below it.
      [...paths().values()].map((path) => fieldOf(path.join('.'))?.rule.type === 'boolean' ? draft(path) : null)],
    render: (): void => {
      if (target && page.editing.allowed() && !settings.data && !settings.loading && !settings.failure) void settings.reload();
    },
    refresh,
    leave: (): void => {
      generation += 1;
      updates = [];
      messages.clear();
      settings.reset();
      target = null;
    },
  };
};
