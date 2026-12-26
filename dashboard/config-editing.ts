// The forms of the Config page: the settings that the dashboard's ConfigEditor.tsx shows and that
// Magic Context takes from that file, with one Save for the file. Only listed settings have a control;
// the service checks each change again.
import { settingsSchema, type PermittedSetting, type Settings } from '../dashboard-settings-shared.js';
import { parseDto, type ConfigRow } from '../dashboard-shared.js';
import { copy, type Copy } from './copy.js';
import { modelName, pickButton, validModel, validVariant } from './model-field.js';
import { CONFIG_FIELDS, needsRestart } from './config-fields.js';
import { taskTable, type TaskTableState } from './config-tasks.js';
import { LANGUAGE_CODES } from './languages.js';
import { append, button, fill, node } from './dom.js';
import { validText } from '../service/config-keys.js';
import { writeMessage } from './editing.js';
import { createResource, type Resource } from './resource.js';
import type { Page } from './view.js';

export type ConfigTargetName = { scope: 'user' } | { scope: 'project'; id: string };

/** The draft of an entry that Save removes. */
const REMOVE = '\u0000';

type Change = { path: string[]; value: unknown } | { path: string[]; remove: true };
type Field = { path: string[]; rule: PermittedSetting; map: boolean };
/** A change of Save, with the drafts that it comes from. */
type Planned = { change: Change; from: Array<{ key: string; text: string }>; bad: boolean };

const VARIANTS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const languages = new Intl.DisplayNames(['en'], { type: 'language' });
/** The list of dashboard v0.21.7: every language by its name. */
const languageOptions = (): Array<readonly [string, string]> => LANGUAGE_CODES
  .map((code) => [code, `${languages.of(code) ?? code} (${code})`] as const)
  .sort((a, b) => a[1].localeCompare(b[1]));
/** Magic Context requires a `default` beside the values for single models of these settings. */
const withDefault = (rule: PermittedSetting): boolean => rule.map === 'value_or_map_with_default';
/** Whether a path names one entry of the setting's map. */
const entryOf = (rule: PermittedSetting, path: readonly string[]): boolean => {
  const base = rule.key.split('.');
  return path.length === base.length + 1 && base.every((name, at) => path[at] === name);
};
const defaultPath = (rule: PermittedSetting): string[] => [...rule.key.split('.'), 'default'];

/** A project can only raise these two. */
const THRESHOLDS = ['execute_threshold_percentage', 'execute_threshold_tokens'];
/** `DEFAULT_EXECUTE_THRESHOLD_PERCENTAGE` of Magic Context. */
const DEFAULT_THRESHOLD = 65;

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
  /** The Dreamer schedules as a table, for the rows of the tasks. Null while the file cannot be changed. */
  tasks: (ui: TaskTableState) => { element: HTMLElement; used: Set<string> } | null;
  section: (item: HTMLElement, rows: ConfigRow[]) => void;
  /** Opens the closed line of the values for single models while it holds unsaved or refused text. */
  line: (line: HTMLDetailsElement, singles: string[], settings: string[]) => void;
  /** The status and the buttons for the card of the file, and what the user must know before a change. */
  bar: () => { actions: HTMLElement; notes: HTMLElement };
};

export type ConfigEditing = ReturnType<typeof createConfigEditing>;

export const createConfigEditing = ({ page, changed, find, chosen, keep }: {
  page: Page;
  /** Reads the shown file again after a write. */
  changed: () => Promise<void>;
  find: (name: string) => HTMLElement | null;
  /** The tab of the section that is shown. */
  chosen: () => HTMLElement | null;
  /** Draws with the setting that the user reads kept at its place. */
  keep: (draw: () => void) => void;
}) => {
  let target: ConfigTargetName | null = null;
  let generation = 0;
  let writing = false;
  /** The paths that the user changed or added, by file. Their texts are in the drafts. */
  const touched = new Map<string, Map<string, string[]>>();
  const messages = new Map<string, string>();
  /** By file: the draft keys of the add fields that the page has drawn. */
  const addTexts = new Map<string, Set<string>>();
  /** By file: the tasks with a custom schedule chosen, and the schedules that a switch turned off. */
  const customSchedules = new Map<string, Set<string>>();
  const schedulesBefore = new Map<string, Map<string, string>>();
  /** The drafts of a default that the page added, until the user types in them. */
  const suggested = new Set<string>();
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
  const addKeys = (): Set<string> => addTexts.get(fileName()) ?? addTexts.set(fileName(), new Set()).get(fileName())!;
  /** Whether a text of the file is unsaved, also one that Save would not send. */
  const unsaved = (): boolean => [...paths().values()].some((path) => draft(path) !== undefined)
    || [...addKeys()].some((key) => page.drafts.get(key) !== undefined);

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

  const stringList = (value: unknown): string[] | null =>
    Array.isArray(value) && value.every((item) => typeof item === 'string') ? value : null;
  /**
   * An entry with its own settings, as `{ "model": …, "variant": … }`. The page writes a name only,
   * so it would drop those settings.
   */
  const ownForm = ({ path, rule }: Field): boolean => {
    const value = own(path)?.value;
    if (value === undefined || value === null) return false;
    return rule.type === 'model' || rule.type === 'variant' || rule.type === 'choice' ? typeof value !== 'string'
      : rule.type === 'model_list' && !stringList(value);
  };

  /** A value for all models would replace the values that the file now has for single models. */
  const replacesMap = (field: Field): boolean => !field.map && !!field.rule.map && hasMap(field.rule);

  /** What the file says there stays: the page cannot show it, or it has a map there, so it would be lost. */
  const kept = (field: Field): boolean => !!own(field.path)?.hidden || ownForm(field) || replacesMap(field);

  /** What the file says now, as the control shows it. A list is its JSON text. */
  const current = ({ path, rule, map }: Field): string => {
    const task = scheduleTask(path);
    if (task) return data()?.dreamer.schedules[task] ?? '';
    const value = own(path)?.value;
    // The old switch keeps the Dreamer off whatever `dreamer.disable` says.
    if (rule.key === 'dreamer.disable' && data()?.dreamer.legacyOff) return 'true';
    if (rule.type === 'model_list') return JSON.stringify(stringList(value) ?? []);
    if (rule.type === 'boolean') return String(value ?? above(path)?.value ?? (map ? undefined : rule.fallback) ?? false);
    return value === undefined || value === null ? '' : String(value);
  };
  const shownValue = (field: Field): string => {
    const text = draft(field.path);
    return text === undefined || text === REMOVE ? current(field) : text;
  };

  const invalid = (rule: PermittedSetting, text: string): boolean => {
    if (text.trim() === '') return false;
    if (rule.type === 'model') return !validModel(text.trim());
    if (rule.type === 'variant') return !validVariant(text.trim());
    if (rule.type === 'ttl' || rule.type === 'language' || rule.type === 'schedule') return !validText(rule.type, text.trim());
    if (rule.type !== 'number') return false;
    const value = Number(text);
    return !Number.isFinite(value) || (rule.min !== null && value < rule.min) || (rule.max !== null && value > rule.max)
      || (rule.integer && !Number.isInteger(value));
  };

  const hasMap = (rule: PermittedSetting): boolean => !!data()?.values.some((item) => entryOf(rule, item.path));
  /** What a new map takes for the other models: the value of the file, of the user file, or of Magic Context. */
  const defaultOf = (rule: PermittedSetting): string => {
    const base = rule.key.split('.');
    const value = own(base)?.value ?? above(defaultPath(rule))?.value ?? above(base)?.value ?? rule.fallback;
    return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  };
  /**
   * The thresholds of a project that Magic Context 0.49.167 ignores, because they do not raise the
   * user's (`constrainProjectThresholdOverrides`).
   */
  const ignoredThresholds = (): string[] => {
    if (target?.scope !== 'project') return [];
    const all = [...data()!.values.map((item) => item.path), ...paths().values()];
    return [...new Map(all.map((path) => [path.join('.'), path])).values()].filter((path) => {
      const name = path[0]!;
      if (!THRESHOLDS.includes(name)) return false;
      const text = draft(path);
      const value = text === undefined ? own(path)?.value : text === REMOVE || text.trim() === '' ? undefined : Number(text);
      if (typeof value !== 'number') return false;
      const number = (at: string[]): number | undefined => {
        const found = above(at)?.value;
        return typeof found === 'number' ? found : undefined;
      };
      const whole = number([name]);
      const fallback = name === THRESHOLDS[0] ? whole ?? number([name, 'default']) ?? DEFAULT_THRESHOLD : number([name, 'default']);
      const model = path.length > 1 && path[1] !== 'default' ? path.slice(1).join('.') : null;
      const base = model === null ? fallback : number([name, model]) ?? fallback;
      // One value of a project raises the default and each model of the user's on its own.
      if (path.length === 1) {
        return [base, ...data()!.inherited.filter((item) => item.path[0] === name && item.path.length > 1).map((item) => item.value as number)]
          .every((other) => other !== undefined && value <= other);
      }
      return base === undefined || value <= base;
    }).map((path) => path.join('.'));
  };

  /** The models of the user file that the selected profile replaces, and that no project file sets. */
  const overridden = (): string[] => {
    const profile = data()!.profile;
    if (!profile) return [];
    const user = target?.scope === 'user';
    return profile.paths.filter((path) => user ? own(path) !== undefined || draft(path) !== undefined
      : above(path) !== undefined && own(path) === undefined && draft(path) === undefined).map((path) => path.join('.'));
  };

  /** The settings that Save would leave with values for single models and no default. */
  const noDefault = (): string[] => (data()?.permitted ?? []).filter(withDefault).filter((rule) => {
    const touchedHere = [...paths().values()].filter((path) => entryOf(rule, path));
    // What the file says already is not a change of this page.
    if (!touchedHere.length) return false;
    const names = new Set(data()!.values.filter((item) => entryOf(rule, item.path)).map((item) => item.path.at(-1)!));
    for (const path of touchedHere) {
      const text = draft(path);
      if (text === undefined) continue;
      if (text === REMOVE || text.trim() === '') names.delete(path.at(-1)!);
      else names.add(path.at(-1)!);
    }
    return names.size > 0 && !names.has('default');
  }).map((rule) => rule.key);

  const planned = (): Planned[] => [...paths().values()].flatMap((path) => {
    const key = draftKey(path);
    const text = page.drafts.get(key);
    const field = fieldOf(path.join('.'));
    if (text === undefined || !field || kept(field)) return [];
    const set = own(path) !== undefined;
    // A removal has no value to check.
    const one = (change: Change): Planned[] => [{ change, from: [{ key, text }], bad: text !== REMOVE && invalid(field.rule, text) }];
    if (text === REMOVE) return set ? one({ path, remove: true }) : [];
    if (text === current(field)) return [];
    if (field.rule.type === 'boolean') return one({ path, value: text === 'true' });
    if (field.rule.type === 'model_list') {
      const list = JSON.parse(text) as string[];
      return list.length ? one({ path, value: list }) : set ? one({ path, remove: true }) : [];
    }
    // A schedule is never removed: an empty one turns the task off.
    if (field.rule.type === 'schedule') return one({ path, value: text.trim() });
    if (text.trim() === '') return set ? one({ path, remove: true }) : [];
    return one({ path, value: field.rule.type === 'number' ? Number(text) : text.trim() });
  });

  /**
   * What Save sends. A file that holds no map of a setting takes the default and the first values for
   * single models as one change of the whole setting.
   */
  const changes = (): Planned[] => (data()?.permitted ?? []).filter((rule) => rule.map && rule.map !== 'map').reduce((list, rule) => {
    const entries = hasMap(rule) ? [] : list.filter((item) => entryOf(rule, item.change.path));
    // Without a default, the values for single models can go one by one.
    if (!entries.length || !withDefault(rule) && !entries.some((item) => item.change.path.at(-1) === 'default')) return list;
    const rest = list.filter((item) => !entries.includes(item));
    const from = entries.flatMap((item) => item.from);
    const bad = entries.some((item) => item.bad);
    const values = entries.flatMap((item) => 'value' in item.change ? [[item.change.path.at(-1)!, item.change.value] as const] : []);
    const [first] = values;
    if (values.length > 1 || first?.[0] !== 'default') {
      return [...rest, { change: { path: rule.key.split('.'), value: Object.fromEntries(values) }, from, bad }];
    }
    // A default that the page added says nothing without a value for a model.
    const added = from.every((item) => suggested.has(item.key));
    return added ? rest : [...rest, { change: { path: rule.key.split('.'), value: first[1] }, from, bad }];
  }, planned());

  /** Whether the file can be changed at all: what was read allows it. */
  const open = (): boolean => !!data() && !data()!.blocked && (page.editing.allowed() || unsaved());
  const locked = (field: Field): boolean => !!data()!.dreamer.oldKeys && field.path[0] === 'dreamer' && field.path[1] === 'tasks'
    // The user's old switch can be removed only from the user file.
    || data()!.dreamer.legacyOff === 'user' && field.rule.key === 'dreamer.disable';
  const writable = (): boolean => !writing && page.editing.allowed() && !!data()?.token;

  const refresh = (): void => updates.forEach((update) => update());

  /** Keeps the text of one setting, or forgets it when the file says the same. */
  const edit = (field: Field, text: string): void => {
    const key = draftKey(field.path);
    const set = own(field.path) !== undefined;
    if (text === current(field) || (!set && (text === '' || text === '[]') && field.rule.type !== 'schedule' && !field.map)) {
      page.drafts.clear(key);
    } else {
      paths().set(JSON.stringify(field.path), field.path);
      page.drafts.set(key, text);
    }
    suggested.delete(key);
    messages.delete(fileName());
    const added = suggest(field, text);
    keep(refresh);
    // The default takes a row of its own.
    if (added) page.render();
  };

  /**
   * With a value for one model, a typed value for all models becomes the default, as one setting
   * cannot have both. Else this adds the default that a value for one model needs, where the file
   * has none.
   */
  const suggest = ({ path, rule, map }: Field, text: string): boolean => {
    const at = defaultPath(rule);
    if (!map || path.at(-1) === 'default' || text === '') return false;
    const base = rule.key.split('.');
    const whole = draft(base);
    if (whole !== undefined && !hasMap(rule)) {
      page.drafts.clear(draftKey(base));
      paths().delete(JSON.stringify(base));
      paths().set(JSON.stringify(at), at);
      page.drafts.set(draftKey(at), whole);
      suggested.delete(draftKey(at));
      return true;
    }
    if (!withDefault(rule) || own(at) || draft(at) !== undefined) return false;
    paths().set(JSON.stringify(at), at);
    page.drafts.set(draftKey(at), defaultOf(rule));
    suggested.add(draftKey(at));
    return true;
  };

  const forget = (keys: Array<{ key: string; text?: string }>): void => {
    for (const { key, text } of keys) if (text === undefined || page.drafts.get(key) === text) page.drafts.clear(key);
    for (const key of suggested) if (page.drafts.get(key) === undefined) suggested.delete(key);
    for (const [name, path] of paths()) if (draft(path) === undefined) paths().delete(name);
  };

  const save = async (): Promise<void> => {
    const list = changes();
    if (!writable() || !list.length || list.some((entry) => entry.bad) || noDefault().length) return;
    const file = target!;
    const name = fileName();
    // A Dreamer without a block at the start of OpenCode does not run until it starts again.
    const restart = list.some((entry) => needsRestart(entry.change.path.join('.'))
      || entry.change.path[0] === 'dreamer' && !data()!.dreamer.block);
    const map = paths();
    writing = true;
    messages.delete(name);
    refresh();
    const result = await page.editing.write('config-save', {
      ...file.scope === 'user' ? { scope: 'user' } : { scope: 'project', id: file.id },
      token: data()!.token, changes: list.map((entry) => entry.change),
    });
    messages.set(name, writeMessage(result, page.locale())
      ?? (restart ? `${t().configSaved} · ${t().restartNeeded}` : t().configSaved));
    // The fields stay read-only until they show what the file says now. A view that was left reads
    // nothing; when the user came back before the answer, it reads here.
    if (target) await Promise.all([settings.reloadFresh(), changed()]);
    if (result.kind === 'done') {
      for (const { key, text } of list.flatMap((entry) => entry.from)) if (page.drafts.get(key) === text) page.drafts.clear(key);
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
    for (const key of addKeys()) page.drafts.clear(key);
    messages.delete(fileName());
    page.render();
    // Where the page has no Save line, the button goes away with the text.
    if (!find('config-discard')) chosen()?.focus({ preventScroll: true });
  };

  const setAttribute = (element: HTMLElement, name: string, on: boolean): void => {
    if (on) element.setAttribute(name, 'true');
    else element.removeAttribute(name);
  };

  const inherited = (field: Field): string => {
    const value = above(field.path)?.value;
    if (value !== undefined && value !== null) {
      const text = stringList(value)?.join(', ') ?? (modelName(value) || String(value));
      return fill(t().configInheritedValue, { value: text });
    }
    const fallback = field.map ? null : field.rule.fallback;
    const task = scheduleTask(field.path);
    if (task) return data()!.dreamer.defaults[task] ?? '';
    return fallback === null || typeof fallback === 'object' ? '' : fill(t().configDefaultValue, { value: String(fallback) });
  };

  /** What an empty control means, in the words of the dashboard, with the default that Magic Context takes. */
  const hint = (field: Field): string => {
    const words = t();
    const byDefault = (value: unknown) => fill(words.configDefaultValue, { value: String(value) });
    if (scheduleTask(field.path)) return words.dreamerCronEmpty;
    if (above(field.path)) return inherited(field);
    // A model without its own value takes the default of the setting.
    if (field.map && field.path.at(-1) !== 'default') {
      const base: Field = { ...field, path: [...field.rule.key.split('.'), 'default'] };
      const value = shownValue(base) || above(base.path)?.value;
      if (value !== undefined && value !== null && value !== '') return byDefault(value);
    }
    const { key, type, fallback } = field.rule;
    if (fallback !== null && typeof fallback !== 'object') return byDefault(fallback);
    if (type === 'model') return field.path[2] === 'tasks' ? words.modelUse : words.configFallbackChain;
    if (type === 'variant') return words.configHarnessDefault;
    // These settings have no default in the schema: these are the values that Magic Context derives.
    if (key === 'keep_reasoning_tokens') return byDefault(10_000);
    if (key === 'execute_threshold_tokens') return words.configUnsetPercentage;
    return key === 'protected_tokens' || key === 'output_reserve' ? words.configDerivedWindow : '';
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

  /** The variants that the dashboard offers for an OpenCode model that it has no list of; other text is taken too. */
  const variantList = (row: ConfigRow, element: HTMLElement): HTMLElement => {
    const list = node('datalist', '');
    list.setAttribute('id', `mc-variants-${row.key}`);
    list.append(...VARIANTS.map((value) => {
      const option = node('option', '') as HTMLOptionElement;
      option.value = value;
      return option;
    }));
    element.setAttribute('list', `mc-variants-${row.key}`);
    return list;
  };

  const input = (row: ConfigRow, field: Field, name: string): HTMLElement => {
    const element = node('input', 'config-edit') as HTMLInputElement;
    element.setAttribute('data-focus', `config-input:${row.key}`);
    element.setAttribute('aria-label', name);
    element.setAttribute('spellcheck', 'false');
    if (field.rule.type === 'number') {
      element.setAttribute('inputmode', 'decimal');
    }
    element.value = shownValue(field);
    element.addEventListener('input', () => edit(field, element.value));
    const note = node('span', 'config-inherited');
    const pick = field.rule.type === 'model' && harnessOf(field.rule) === 'opencode'
      ? picker(`config-pick:${row.key}`, () => shownValue(field), (model) => edit(field, model)) : null;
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
      element.setAttribute('placeholder', hint(field));
      // Text that is typed while a write runs would be lost.
      element.readOnly = writing || removed || !page.editing.allowed() || locked(field);
      const bad = !removed && invalid(field.rule, value);
      element.setAttribute('aria-invalid', String(bad));
      note.textContent = removed ? t().configRemoved : !bad ? ''
        : field.rule.type === 'model' ? t().modelFormat : field.rule.type === 'variant' ? t().variantFormat
          : field.rule.type === 'number' ? fill(t().configRange, { min: field.rule.min ?? '', max: field.rule.max ?? '∞' })
            : fill(t().configRefusedValue, { name: field.path.join('.') });
      disable(pick, writing || !page.editing.allowed());
      if (!remove) return;
      remove.textContent = removed ? t().configKeep : t().configRemove;
      setAttribute(remove, 'aria-disabled', writing || !page.editing.allowed());
    });
    const width = field.rule.type === 'number' ? ' config-numeric' : '';
    const variants = field.rule.type === 'variant' ? variantList(row, element) : null;
    return append(node('div', `config-control config-edited${width}`), element, variants, pick, remove, note);
  };

  /** An add field shows the text that is kept for it, so that it is empty once the text is given up. */
  const keptText = (element: HTMLInputElement, key: string): void => {
    addKeys().add(key);
    element.value = page.drafts.get(key) ?? '';
    updates.push(() => {
      const text = page.drafts.get(key) ?? '';
      if (element.value !== text) element.value = text;
    });
  };

  /** A text field for a text that is kept until it is added to the file's texts. */
  const freeField = (focusName: string, key: string, label: string): HTMLInputElement => {
    const element = node('input', 'config-edit') as HTMLInputElement;
    element.setAttribute('data-focus', focusName);
    element.setAttribute('aria-label', label);
    element.setAttribute('placeholder', label);
    element.setAttribute('spellcheck', 'false');
    keptText(element, key);
    element.addEventListener('input', () => {
      if (element.value === '') page.drafts.clear(key);
      else page.drafts.set(key, element.value);
      messages.delete(fileName());
      keep(refresh);
    });
    return element;
  };

  /** The model picker for an OpenCode model. A late choice for another file is dropped. */
  const picker = (focusName: string, value: () => string, apply: (model: string) => void): HTMLElement | null => {
    const asked = generation;
    return pickButton(page, t().modelChoose, focusName, value, (model) => {
      if (asked === generation && !writing && page.editing.allowed()) apply(model);
    }, () => {
      messages.set(fileName(), t().modelPickFailed);
      refresh();
    });
  };
  const harnessOf = (rule: PermittedSetting): string => rule.key.split('.')[1]!;
  const disable = (element: HTMLElement | null, on: boolean): void => { if (element) setAttribute(element, 'aria-disabled', on); };

  /** A value from a fixed list, as the output language or the thinking level of a Pi or OMP model. */
  const choice = (
    row: ConfigRow, field: Field, name: string,
    values: ReadonlyArray<readonly [string, string]> = (field.rule.values ?? []).map((value) => [value, value] as const),
    none = inherited(field) || t().configHarnessDefault,
  ): HTMLElement => {
    const element = node('select', 'config-edit') as HTMLSelectElement;
    element.setAttribute('data-focus', `config-input:${row.key}`);
    element.setAttribute('aria-label', name);
    // A value of the file that the list does not have stays, so that the control says what the file says.
    const now = current(field);
    const extra = now && !values.some(([value]) => value === now) ? [[now, now] as const] : [];
    element.append(...[['', none] as const, ...values, ...extra].map(([value, label]) => {
      const option = node('option', '', label) as HTMLOptionElement;
      option.value = value;
      return option;
    }));
    element.addEventListener('change', () => { if (!writing) edit(field, element.value); });
    updates.push(() => {
      element.value = shownValue(field);
      element.disabled = writing || !page.editing.allowed();
    });
    return append(node('div', 'config-control config-edited'), element);
  };

  /** A list of models: each with a button that removes it, and a field that adds one. */
  const modelList = (row: ConfigRow, field: Field, name: string): HTMLElement => {
    const words = t();
    const items = node('div', 'config-list');
    const key = `config-add:${fileName()}:${row.key}:model`;
    const add = freeField(`config-list-add:${row.key}`, key, `${name}: provider/model`);
    add.setAttribute('placeholder', words.configAddFallback);
    const list = () => JSON.parse(shownValue(field)) as string[];
    const free = () => !writing && page.editing.allowed();
    const include = (model: string) => {
      if (!free() || !validModel(model) || list().includes(model)) return;
      edit(field, JSON.stringify([...list(), model]));
      page.drafts.clear(key);
      add.value = '';
      refresh();
      add.focus({ preventScroll: true });
    };
    const addButton = button('btn sm', words.configAdd, `config-list-confirm:${row.key}`, () => include(add.value.trim()));
    const pick = harnessOf(field.rule) === 'opencode' ? picker(`config-pick:${row.key}`, () => add.value.trim(), include) : null;
    const note = node('span', 'config-inherited');
    // What an empty list means: the list of the other file, else the chain of Magic Context.
    const none = node('span', 'config-inherited model-chain-empty');
    let drawn: string | null = null;
    updates.push(() => {
      const text = shownValue(field);
      none.textContent = list().length ? '' : above(field.path) ? inherited(field) : words.configBuiltInChain;
      if (text !== drawn) {
        drawn = text;
        items.replaceChildren(...list().map((model, index) => {
          const remove = button('btn sm', words.configRemove, `config-list-remove:${row.key}:${index}`, () => {
            if (!free()) return;
            edit(field, JSON.stringify(list().filter((item) => item !== model)));
            add.focus({ preventScroll: true });
          });
          remove.setAttribute('aria-label', `${words.configRemove} ${model}`);
          return append(node('div', 'config-list-item'), node('code', 'config-value', model), remove);
        }));
      }
      add.readOnly = !free();
      const typed = add.value.trim();
      note.textContent = typed !== '' && !validModel(typed) ? words.modelFormat : '';
      disable(addButton, !free() || !validModel(typed));
      disable(pick, !free());
      for (const item of Array.from(items.children)) disable(item.children[1] as HTMLElement, !free());
    });
    return append(node('div', 'config-control config-edited config-wide'), none, items, add, addButton, pick, note);
  };

  /** A setting inside the task table: its control, or what the file has where the page keeps it. */
  const taskCell = (key: string, label: string): HTMLElement | null => {
    const field = fieldOf(key);
    if (!field) return null;
    if (own(field.path)?.hidden || above(field.path)?.hidden && !own(field.path)) {
      return append(node('div', 'config-control'), node('span', 'config-inherited', t().configSetHidden));
    }
    if (ownForm(field)) {
      return append(node('div', 'config-control'), node('code', 'config-value', modelName(own(field.path)!.value)),
        node('span', 'config-inherited', t().modelOwnForm));
    }
    return form.control({ key, group: 'advanced', show: 'unset', value: null, about: null }, label);
  };

  const adder = (rule: PermittedSetting): HTMLElement => {
    const words = t();
    const setting = CONFIG_FIELDS[rule.key]?.[0] ?? rule.key;
    const textKey = (part: string) => `config-add:${fileName()}:${rule.key}:${part}`;
    const part = (name: 'model' | 'value', label: string) => {
      const element = node('input', 'config-edit') as HTMLInputElement;
      element.setAttribute('data-focus', `config-add-${name}:${rule.key}`);
      element.setAttribute('aria-label', `${setting}: ${label}`);
      element.setAttribute('placeholder', name === 'model' ? words.configSelectModel : label);
      element.setAttribute('spellcheck', 'false');
      keptText(element, textKey(name));
      element.addEventListener('input', () => {
        if (element.value === '') page.drafts.clear(textKey(name));
        else page.drafts.set(textKey(name), element.value);
        keep(refresh);
      });
      return element;
    };
    const model = part('model', words.configModel);
    const value = part('value', words.configValue);
    const ready = () => {
      const name = model.value.trim();
      // `default` is the value for all models, which has a field of its own.
      return name !== '' && name !== 'default' && !/\s/.test(name) && value.value.trim() !== '' && !invalid(rule, value.value);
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
      value.setAttribute('placeholder', hint({ path: [...rule.key.split('.'), ''], rule, map: true }) || words.configValue);
      model.readOnly = value.readOnly = writing || !page.editing.allowed();
      setAttribute(add, 'aria-disabled', writing || !page.editing.allowed() || !ready());
    });
    return append(node('div', 'config-add'),
      append(node('span', 'config-inherited', fill(words.configAddFor, { name: setting })), node('code', 'config-field-key', rule.key)),
      model, value, add);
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
      for (const rule of data()!.permitted) if (!has(rule.key)) more(rule.key);
      for (const path of added()) if (!list.some((row) => row.key === path.join('.'))) more(path.join('.'));
      // A setting with a value for each model has a field for its default also where the file sets
      // none, as in the dashboard. A setting that takes values for single models only has no other.
      for (const rule of data()!.permitted) {
        // While a typed value for all models is kept, its field is the only one of this name.
        if (!rule.map || !has(rule.key) || draft(rule.key.split('.')) !== undefined) continue;
        const plain = list.find((row) => row.key === rule.key);
        // One value for all models has its own field, which is then the field of the default.
        if ((plain && plain.show !== 'unset') || (rule.map !== 'map' && !list.some((row) => row.key.startsWith(`${rule.key}.`)))) continue;
        if (!list.some((row) => row.key === `${rule.key}.default`)) more(`${rule.key}.default`);
      }
      // A field that holds typed text stays, so that the user sees what is not sent.
      const beside = (row: ConfigRow) => row.show === 'unset' && has(`${row.key}.default`) && draft(row.key.split('.')) === undefined
        && data()!.permitted.some((rule) => rule.key === row.key && !!rule.map);
      // A switch that the user turned shows the settings below it at once.
      return list.filter((row) => !beside(row)).map((row) => {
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
      // A model entry with its own settings has a row for each of them. The page changes none of them.
      const entry = open() ? data()!.permitted.find((rule) => rule.type === 'model' && !rule.map && row.key.startsWith(`${rule.key}.`)) : undefined;
      if (entry && kept({ path: entry.key.split('.'), rule: entry, map: false })) {
        return append(node('div', 'config-control'),
          row.value === null ? node('span', 'config-inherited', t().configSetHidden) : node('code', 'config-value', row.value),
          node('span', 'config-inherited', t().modelOwnForm));
      }
      const field = open() && row.show !== 'set' && row.show !== 'unknown' ? fieldOf(row.key) : null;
      if (!field || own(field.path)?.hidden || above(field.path)?.hidden && !own(field.path)) return null;
      if (ownForm(field)) return append(node('div', 'config-control'), node('code', 'config-value', row.value ?? ''), node('span', 'config-inherited', t().modelOwnForm));
      // Settings that take a value for each model only have no value of their own.
      if (!field.map && field.rule.map === 'map') return null;
      // One value for all models cannot stand beside the entries that the user just added.
      if (!field.map && field.rule.map && addedTo(field.rule)) return null;
      // A setting with one value for each model can also hold one value; then there is no entry to change.
      if (field.map && field.path.at(-1) !== 'default' && !own(field.path) && !added().some((path) => path.join('.') === row.key) && !above(field.path)) return null;
      if (field.rule.type === 'boolean') return toggle(row, field, label);
      if (field.rule.type === 'choice') return choice(row, field, label);
      if (field.rule.type === 'language') return choice(row, field, label, languageOptions(), t().configNoOverride);
      return field.rule.type === 'model_list' ? modelList(row, field, label) : input(row, field, label);
    },
    add: (row, next) => {
      const field = open() && page.editing.allowed() ? fieldOf(row.key) : null;
      if (!field?.rule.map) return null;
      const belongs = (key: string) => key === field.rule.key || key.startsWith(`${field.rule.key}.`);
      // One value for all models: no entry can stand beside it, but it can become the default.
      const base = field.rule.key.split('.');
      const value = own(base);
      const whole = draft(base) !== undefined && !hasMap(field.rule) || (!!value && (!withDefault(field.rule) || value.hidden));
      return (next && belongs(next.key)) || whole ? null : adder(field.rule);
    },
    tasks: (ui) => open() ? taskTable({
      locale: page.locale(),
      cell: taskCell,
      schedule: (task) => {
        const field = fieldOf(`dreamer.tasks.${task}.schedule`);
        return field ? shownValue(field) : null;
      },
      setSchedule: (task, value) => edit(fieldOf(`dreamer.tasks.${task}.schedule`)!, value),
      defaultSchedule: (task) => data()!.dreamer.defaults[task] ?? '',
      locked: (task) => writing || !page.editing.allowed() || locked(fieldOf(`dreamer.tasks.${task}.schedule`)!),
      dirty: (keys) => {
        const drafts = new Set(keys.flatMap((key) => { const field = fieldOf(key); return field ? [draftKey(field.path)] : []; }));
        return changes().some((entry) => entry.from.some(({ key }) => drafts.has(key)));
      },
      update: (draw) => updates.push(draw),
      custom: customSchedules.get(fileName()) ?? customSchedules.set(fileName(), new Set()).get(fileName())!,
      before: schedulesBefore.get(fileName()) ?? schedulesBefore.set(fileName(), new Map()).get(fileName())!,
    }, ui) : null,
    line: (line, singles, settings) => {
      const text = (key: string) => {
        const field = fieldOf(key);
        return !!field && draft(field.path) !== undefined;
      };
      const typed = () => singles.some(text)
        || settings.some((key) => ['model', 'value'].some((part) => page.drafts.get(`config-add:${fileName()}:${key}:${part}`) !== undefined));
      if (typed()) line.open = true;
      updates.push(() => { if (typed()) line.open = true; });
    },
    section: (item, rows) => {
      updates.push(() => {
        const keys = new Set(rows.flatMap((row) => { const field = fieldOf(row.key); return field ? [draftKey(field.path)] : []; }));
        const dirty = changes().some((entry) => entry.from.some(({ key }) => keys.has(key)));
        setAttribute(item, 'data-unsaved', dirty);
      });
    },
    bar: () => {
      const words = t();
      const notes = node('div', 'config-form-notes');
      const status = node('p', 'config-form-status');
      status.setAttribute('role', 'status');
      const saveButton = button('btn sm primary config-save', words.configSaved, 'config-save', () => void save());
      const discardButton = button('btn sm', words.configDiscard, 'config-discard', discard);
      const actions = append(node('div', 'config-form-bar'), status, discardButton, saveButton);
      updates.push(() => {
        const found = data();
        const list = found ? changes() : [];
        const say = (text: string) => node('p', 'note', text);
        const dreamer = list.some((entry) => entry.change.path[0] === 'dreamer');
        const missing = found ? noDefault() : [];
        const offered = [...paths().values()].some((path) => suggested.has(draftKey(path)));
        const stay = found ? [...paths().values()].filter((path) => {
          const field = fieldOf(path.join('.'));
          return draft(path) !== undefined && !!field && kept(field);
        }) : [];
        // What the changes make of `dreamer.disable`, when they set it.
        const off = list.find((entry) => entry.change.path.join('.') === 'dreamer.disable');
        const turned = off && 'value' in off.change ? off.change.value : undefined;
        notes.replaceChildren(...[
          page.editing.allowed() ? null : words['write_editing-off'],
          settings.failure ? words.dreamerSettingsFailed : null,
          found?.blocked ? words.dreamerBlocked : null,
          found?.dreamer.oldKeys ? [words.dreamerOldKeys,
            ...found.dreamer.oldKeysFile ? [fill(words.dreamerOldKeysIn, { file: found.dreamer.oldKeysFile })] : []].join(' ') : null,
          offered ? words.configDefaultAdded : null,
          ...missing.map((name) => fill(words.configNeedsDefault, { name })),
          ...stay.map((path) => fill(replacesMap(fieldOf(path.join('.'))!) ? words.configMapKept : words.modelKept, { name: path.join('.') })),
          ...list.filter((entry) => entry.bad).map((entry) => fill(words.configRefusedValue, { name: entry.change.path.join('.') })),
          ...found ? overridden().map((name) => fill(words.configProfile, { name, profile: found.profile!.name })) : [],
          ...found ? ignoredThresholds().map((name) => fill(words.configThresholdIgnored, { name })) : [],
          found?.dreamer.legacyOff === 'user' ? words.dreamerOffUser : null,
          !dreamer || turned === true || found!.dreamer.legacyOff === 'user' ? null
            : turned === undefined && found!.dreamer.disabled ? words.dreamerOffNote : !found!.dreamer.block ? words.dreamerTurnsOn : null,
          list.some((entry) => 'value' in entry.change && fieldOf(entry.change.path.join('.'))?.rule.group === 'model') ? words.modelNote : null,
        ].filter((text): text is string => text !== null).map(say));
        actions.hidden = !open();
        setAttribute(saveButton, 'aria-disabled', !writable() || !list.length || list.some((entry) => entry.bad) || !!missing.length);
        setAttribute(discardButton, 'aria-disabled', writing || !unsaved());
        saveButton.textContent = list.length ? `● ${words.configSaveChanges}` : words.configSaved;
        const said = messages.get(fileName()) ?? '';
        status.textContent = said;
        // A plain "Saved" is on the button already.
        status.className = said === words.configSaved ? 'config-form-status config-said' : 'config-form-status';
      });
      return { actions, notes };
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
    /**
     * The form to draw, or null for a page that only shows values: while editing is off, while the
     * settings are not read, and for a file that cannot be changed.
     */
    form: (): ConfigForm | null => {
      updates = [];
      return target && open() ? form : null;
    },
    /** Why a page that only shows values has no controls, while editing is on. */
    notices: (): HTMLElement[] => {
      if (!target || open()) return [];
      // Without a Save line, unsaved text of the file is said and given up here: the file is blocked,
      // editing is off, or the settings cannot be read.
      const held = unsaved() && (!!data()?.blocked || !page.editing.allowed() || !!settings.failure);
      const drop = held ? [node('p', 'note', t().configUnsaved), append(node('div'), button('btn sm', t().configDiscard, 'config-discard', discard))] : [];
      if (!page.editing.allowed()) return drop;
      const why = [settings.failure ? t().dreamerSettingsFailed : null, data()?.blocked ? t().dreamerBlocked : null]
        .filter((text): text is string => text !== null).map((text) => node('p', 'note', text));
      // What a save answered stays, also when the controls that sent it are gone.
      const said = messages.get(fileName());
      if (!said) return [...why, ...drop];
      const status = node('p', 'config-form-status', said);
      status.setAttribute('role', 'status');
      return [status, ...why, ...drop];
    },
    /** Changes when the controls must be drawn again. */
    signature: (): unknown => [page.editing.allowed(), settings.failure, data() && { ...data()!, observedAt: '' }, added(),
      !open() && [messages.get(fileName()), unsaved()],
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
