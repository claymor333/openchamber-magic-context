import type { Locale } from '../command-view.js';
import { type ConfigFileState, type ConfigFileView, type ConfigOverview, type ConfigRow } from '../dashboard-shared.js';
import { CONFIG_FIELDS, CONFIG_HELP, PROTECTED_TOOLS_DETAILS, RESTART_SETTINGS, needsRestart } from './config-fields.js';
import type { ConfigForm } from './config-editing.js';
import { sectionsOf, switchState, type Section } from './config-layout.js';
import { HARNESSES } from './model-field.js';
import { copy, type Copy } from './copy.js';
import { append, button, fill, node } from './dom.js';

const STATE_TEXT: Record<Exclude<ConfigFileState, 'ready'>, keyof Copy> = {
  absent: 'configAbsent', unreadable: 'configUnreadable', too_large: 'configTooLarge', cannot_parse: 'configCannotParse', refused: 'configRefused',
};

/** What the user chose on this page. It stays when the file is drawn again. */
export type ConfigPageState = { section: string; keys: boolean; harness?: string; task?: string; taskHarness?: string; overrides?: boolean };

const humanize = (name: string): string => {
  const words = name.replace(/[_-]+/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** The settings that the dashboard has in a table, with a default and one row for each model. */
const PER_MODEL = ['cache_ttl', 'execute_threshold_percentage', 'execute_threshold_tokens', 'output_reserve', 'keep_reasoning_tokens'];

/** The dashboard's name and description of a setting. A row of one model is a cell of its table. */
const fieldOf = (key: string): readonly [string, string] | undefined => {
  const base = PER_MODEL.find((name) => key.startsWith(`${name}.`));
  if (!base) return CONFIG_FIELDS[key];
  const [label, about] = CONFIG_FIELDS[base]!;
  const model = key.slice(base.length + 1);
  return model === 'default' ? [label, about] : [`${label} · ${model}`, ''];
};

/** A model setting of one agent and harness, as `dreamer.pi.tasks.verify.model`. */
const MODEL_KEY = /^(historian|dreamer)\.(opencode|pi|omp)\.(?:tasks\.)?(.+)$/;

/** The dashboard's name of a setting, or the last two parts of its key. */
const labelOf = (key: string): string => {
  const model = MODEL_KEY.exec(key);
  if (model) {
    const harness = HARNESSES.find(([name]) => name === model[2])![1];
    return [humanize(model[1]!), harness, ...model[3]!.split('.').map(humanize)].join(' · ');
  }
  return fieldOf(key)?.[0] ?? key.split('.').slice(-2).map(humanize).join(' · ');
};

export const emptyState = (icon: string, text: string, ...hints: string[]): HTMLElement =>
  append(node('div', 'empty-state'), node('span', 'empty-state-icon', icon), node('span', '', text), ...hints.map((hint) => node('span', 'config-hint', hint)));

/** The dashboard names languages in English, like the rest of its settings. */
const languages = new Intl.DisplayNames(['en'], { type: 'language' });
const languageName = (code: string): string => /^[a-z]{2}$/.test(code) ? `${languages.of(code)} (${code})` : code;

/** The value as the dashboard's control shows it, but it cannot be changed. */
const control = (row: ConfigRow, t: Copy): HTMLElement => {
  const state = switchState(row);
  if (state !== null) {
    const slider = node('span', state ? 'toggle-slider on' : 'toggle-slider');
    slider.setAttribute('aria-hidden', 'true');
    const byDefault = row.show === 'default' || row.show === 'unset';
    return append(node('div', 'config-control config-switched'), slider,
      append(node('span', 'toggle-label', state ? t.configEnabled : t.configDisabled),
        byDefault ? node('span', 'config-inherited', state ? t.configDefaultOn : t.configDefaultOff) : null));
  }
  const badge = { set: t.configSetHidden, unknown: t.configUnknown, unset: t.configNotSet, default: t.configDefault, value: '' }[row.show];
  const value = row.value !== null && row.key === 'language' ? languageName(row.value) : row.value;
  return append(node('div', 'config-control config-input'),
    value === null ? null : node('code', 'config-value', value),
    badge ? node('span', 'config-inherited', badge) : null);
};

/** The "?" button of a setting and the box that it opens. */
const help = (key: string, t: Copy, openUrl: (url: string) => void): HTMLElement | null => {
  const entry = CONFIG_HELP[key.replace(/^cache_ttl\.default$/, 'cache_ttl')];
  if (!entry) return null;
  const [label, url, text] = entry;
  const root = node('span', 'config-help-anchor');
  const box = node('div', 'config-help-popover');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', label);
  box.hidden = true;
  const outside = (event: Event): void => {
    if (!root.contains(event.target as Node)) show(false);
  };
  const show = (open: boolean): void => {
    box.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) document.addEventListener?.('mousedown', outside);
    else document.removeEventListener?.('mousedown', outside);
  };
  const toggle = button('config-help-button', '?', `config-help-${key}`, () => {
    show(box.hidden);
    if (!box.hidden) link.focus();
  });
  toggle.setAttribute('aria-label', fill(t.configHelp, { label }));
  toggle.setAttribute('aria-haspopup', 'dialog');
  toggle.setAttribute('aria-expanded', 'false');
  // The page is in a frame that cannot open a link itself, so the host opens it.
  const link = node('a', '', t.configReadMore);
  link.setAttribute('href', url);
  link.addEventListener('click', (event) => {
    event.preventDefault();
    show(false);
    openUrl(url);
  });
  root.addEventListener('keydown', (event) => {
    if ((event as KeyboardEvent).key !== 'Escape' || box.hidden) return;
    show(false);
    toggle.focus();
  });
  append(box, node('strong', '', label), node('p', '', text), link);
  return append(root, toggle, box);
};

/** The line that opens a `details`. Its key keeps the keyboard focus on it when the page is drawn again. */
const summary = (key: string, text: string): HTMLElement => {
  const element = node('summary', '', text);
  element.setAttribute('data-focus', key);
  return element;
};

const details = (t: Copy, key: string): HTMLElement => append(node('details', 'config-help'),
  summary(`config-example:${key}`, t.configExample),
  node('p', '', PROTECTED_TOOLS_DETAILS.text),
  append(node('ul'), ...PROTECTED_TOOLS_DETAILS.points.map((point) => node('li', '', point))));

const field = (
  row: ConfigRow, t: Copy, openUrl: (url: string) => void, form: ConfigForm | null,
  /** The shorter name and text that a setting has inside an agent card. */
  card?: { label: string; about: string },
): HTMLElement => {
  const restart = RESTART_SETTINGS[row.key] ?? (row.show !== 'unknown' && needsRestart(row.key) ? 'restart' : undefined);
  // The dashboard's text, else the one from the schema. Both are English.
  const about = card?.about ?? (fieldOf(row.key)?.[1] || row.about);
  return append(node('div', row.show === 'default' || row.show === 'unset' ? 'config-field unset' : 'config-field'),
    append(node('div', 'config-field-header'),
      node('span', 'config-field-label', card?.label ?? labelOf(row.key)),
      help(row.key, t, openUrl),
      restart ? node('span', 'config-restart-badge', restart === 'reload' ? t.configReload : t.configRestart) : null,
      node('span', 'config-field-key', row.key)),
    form?.control(row, labelOf(row.key)) ?? control(row, t),
    about ? node('p', 'config-field-desc', about) : null,
    row.key === 'protected_tools' ? details(t, row.key) : null);
};

const HARNESS_TABS = [['opencode', 'OpenCode'], ['pi', 'Pi'], ['omp', 'OMP']] as const;
const AGENTS = [['historian', 'Historian'], ['dreamer', 'Dreamer']] as const;

/** The name and the text of a model setting, as `HarnessModelFields.tsx` of the dashboard has them. */
const cardText = (agent: string, harness: string, name: string): { label: string; about: string } => {
  const level = harness === 'opencode' ? 'variant' : 'thinking level';
  if (name === 'model') return { label: 'Model', about: `Primary model for the ${agent} ${harness} harness` };
  if (name === 'fallback_models') return { label: 'Fallback Models', about: `Fallback entries keep their own ${level} and never inherit the primary entry's value.` };
  return { label: `Default ${level}`, about: 'Used when the primary entry does not specify its own qualifier.' };
};

/** A setting below a model setting, as an entry with its own settings has it, takes its own name. */
const cardRow = (agent: string, harness: string, key: string): { label: string; about: string } => {
  const [, , name, ...below] = key.split('.');
  const card = cardText(agent, harness, name!);
  return below.length ? { label: [card.label, ...below.map(humanize)].join(' · '), about: '' } : card;
};

/**
 * The model settings as the dashboard arranges them: a tab for each harness, and in it a card for
 * the Historian and one for the Dreamer.
 */
const agentCards = (
  rows: ConfigRow[], t: Copy, openUrl: (url: string) => void, form: ConfigForm,
  ui: ConfigPageState, scope: 'user' | 'project',
): HTMLElement[] => {
  const tabs = node('div', 'config-harness-tabs');
  const parts = HARNESS_TABS.map(([harness, name]) => {
    const tab = button('config-harness-tab', name, `config-harness-${harness}`, () => {
      ui.harness = harness;
      mark();
    });
    const own = rows.filter((row) => row.key.split('.')[1] === harness);
    form.section(tab, own);
    tabs.append(tab);
    const grid = node('div', 'config-agent-grid');
    for (const [agent, title] of AGENTS) {
      const list = own.filter((row) => row.key.startsWith(`${agent}.`));
      if (!list.length) continue;
      const card = append(node('div', 'config-agent-card'), node('h3', '', title),
        ...list.map((row) => field(row, t, openUrl, form, cardRow(agent, harness, row.key))));
      grid.append(card);
    }
    return { harness, tab, grid };
  });
  const mark = (): void => {
    const chosen = ui.harness ?? HARNESS_TABS[0][0];
    for (const part of parts) {
      part.grid.hidden = part.harness !== chosen;
      part.tab.setAttribute('aria-pressed', String(part.harness === chosen));
    }
  };
  mark();
  return [tabs, ...parts.map((part) => part.grid),
    ...scope === 'project' ? [node('p', 'note', t.configHistorianUserOnly)] : []];
};

/** A setting of one Dreamer task, which the table of the schedules holds. */
const TASK_KEY = /^dreamer\.(?:(?:opencode|pi|omp)\.)?tasks\./;

/** The rows of the schedules: the settings of the Dreamer itself, then the tasks in a table. */
const scheduleRows = (
  rows: ConfigRow[], t: Copy, openUrl: (url: string) => void, form: ConfigForm, ui: ConfigPageState,
): HTMLElement[] => {
  const table = form.tasks(ui);
  const each = (list: ConfigRow[]) => list.map((row) => field(row, t, openUrl, form));
  if (!table) return each(rows);
  return [...each(rows.filter((row) => !TASK_KEY.test(row.key))), table.element,
    // What the table has no place for, such as the parts of an entry with its own settings.
    ...each(rows.filter((row) => TASK_KEY.test(row.key) && !table.used.has(row.key)))];
};

/** The model of a row that is the value of one model only, else null. */
const singleModel = (key: string): string | null => {
  const base = PER_MODEL.find((name) => key.startsWith(`${name}.`));
  const model = base ? key.slice(base.length + 1) : 'default';
  return model === 'default' ? null : model;
};

/**
 * The rows of a section. While the page writes, the values of single models and the fields that add
 * one stand in one closed line, as in the dashboard.
 */
const sectionRows = (
  rows: ConfigRow[], t: Copy, openUrl: (url: string) => void, form: ConfigForm | null, ui: ConfigPageState,
): HTMLElement[] => {
  const shown: HTMLElement[] = [];
  const inside: HTMLElement[] = [];
  const singles: string[] = [];
  const settings: string[] = [];
  /** Where the line goes: after the last setting that takes values for single models. */
  let after = 0;
  rows.forEach((row, index) => {
    const element = field(row, t, openUrl, form);
    const add = form?.add(row, rows[index + 1]) ?? null;
    const single = form && singleModel(row.key) !== null;
    (single ? inside : shown).push(element);
    if (single) singles.push(row.key);
    if (add) inside.push(add);
    const base = PER_MODEL.find((name) => row.key === name || row.key.startsWith(`${name}.`));
    if (base) {
      after = shown.length;
      if (add) settings.push(base);
    }
  });
  if (!form || !inside.length) return shown;
  const line = node('details', 'config-overrides') as HTMLDetailsElement;
  const models = new Set(singles.map(singleModel)).size;
  line.open = !!ui.overrides;
  line.addEventListener('toggle', () => { ui.overrides = line.open; });
  append(line, append(summary(`config-overrides:${settings[0] ?? singles[0]}`, t.configOverrides),
    node('span', 'config-inherited', fill(t.configOverridesCount, { count: models }))), ...inside);
  form.line(line, singles, settings);
  return [...shown.slice(0, after), line, ...shown.slice(after)];
};

/** The settings of one file in the sections of the dashboard, with the index at the side. */
export const renderConfigFile = (
  file: ConfigFileView,
  locale: Locale,
  ui: ConfigPageState = { section: '', keys: false },
  scope: 'user' | 'project' = 'user',
  openUrl: (url: string) => void = () => undefined,
  /** The controls, while the page can change the file. */
  form: ConfigForm | null = null,
  /** Why it cannot, where the user expects controls. */
  notices: HTMLElement[] = [],
): HTMLElement => {
  const t = copy[locale];
  // With controls, the page takes the arrangement of the dashboard; without them it stays as it was.
  const classes = (): string => ['config-editor', ...form ? ['config-editing'] : [], ...ui.keys ? ['show-config-keys'] : []].join(' ');
  const editor = node('div', classes());
  if (file.state === 'absent' && scope === 'user' && !form) {
    return append(editor, ...notices, emptyState('⚙️', file.path ? fill(t.configNoUser, { path: file.path }) : t.configAbsent, t.configSetupHint));
  }
  const path = node('code', '', file.path);
  path.setAttribute('title', file.path);
  const meta = append(node('div', 'config-file-meta'),
    file.path ? path : null,
    node('span', '', scope === 'user' ? t.configSharedScope : t.configProjectScope));
  const bar = append(node('div', 'config-action-bar'), meta);
  editor.append(bar, ...notices);
  // A file that does not exist yet is created by the first change.
  if (file.state !== 'ready' && !(file.state === 'absent' && form)) return append(editor, node('p', 'note', t[STATE_TEXT[file.state]]));

  const keys = button('config-keys-toggle', '', 'config-keys', () => {
    ui.keys = !ui.keys;
    editor.className = classes();
    keys.setAttribute('aria-pressed', String(ui.keys));
  });
  keys.setAttribute('aria-pressed', String(ui.keys));
  append(keys, node('span', 'toggle-slider'), node('span', '', t.configShowKeys));
  bar.append(keys);
  if (file.truncated) editor.append(node('p', 'note', t.truncated));
  if (form) {
    const { actions, notes } = form.bar();
    bar.append(actions);
    editor.append(notes);
  }
  const rows = form ? form.rows(file.rows) : file.rows;
  if (!rows.length) return append(editor, node('p', 'empty-state', t.configEmpty));

  const present = sectionsOf(rows, scope, form?.keep);
  const active = present.find((entry) => entry.section === ui.section)?.section ?? present[0]!.section;
  const index = node('nav', 'config-section-index');
  index.setAttribute('aria-label', t.configEyebrow);
  index.append(node('span', 'config-index-eyebrow', t.configEyebrow));
  const panels = node('div', 'config-panels');
  const parts = present.map(({ section, rows }, at) => {
    const name = t[`group_${section}`];
    const panel = append(node('section', 'config-section-panel'), node('h2', '', name),
      ...section === 'models' && form ? agentCards(rows, t, openUrl, form, ui, scope)
        : section === 'schedule' && form ? scheduleRows(rows, t, openUrl, form, ui)
          : sectionRows(rows, t, openUrl, form, ui));
    panel.setAttribute('aria-label', name);
    const item = button('config-section-item', '', `config-section-${section}`, () => show(section));
    append(item, node('span', 'config-section-number', String(at + 1).padStart(2, '0')), node('span', '', name));
    form?.section(item, rows);
    index.append(item);
    panels.append(panel);
    return { section, item, panel };
  });
  const mark = (section: Section): void => {
    for (const part of parts) {
      part.panel.hidden = part.section !== section;
      if (part.section === section) part.item.setAttribute('aria-current', 'page');
      else part.item.removeAttribute('aria-current');
    }
  };
  const show = (section: Section): void => {
    ui.section = section;
    mark(section);
  };
  mark(active);
  index.append(node('p', '', t.configNavNote));
  return append(editor, append(node('div', 'config-workspace'), index, panels));
};

export const renderConfigProjects = (data: Pick<ConfigOverview, 'projects' | 'projectCount' | 'truncated'>, selected: string, locale: Locale, onSelect: (id: string) => void): HTMLElement => {
  const t = copy[locale];
  const number = (value: number | null) => value === null ? '—' : new Intl.NumberFormat(locale).format(value);
  const list = node('div', 'list-gap');
  for (const project of data.projects) {
    const choice = button('card config-project', '', `config-project-${project.id}`, () => onSelect(project.id));
    choice.setAttribute('aria-pressed', String(project.id === selected));
    append(choice,
      append(node('span', 'card-title'), node('span', 'pill blue', t.configProjectTag), node('strong', '', project.name)),
      append(node('span', 'card-meta'),
        node('span', '', project.path), node('span', '', '·'), node('span', '', '.cortexkit'),
        project.state === 'ready' ? null : node('span', 'pill amber', t[STATE_TEXT[project.state]])));
    list.append(choice);
  }
  return append(node('div', 'config-projects'),
    node('p', 'config-count', fill(t.configProjectCount, { count: number(data.projectCount === null ? null : data.projects.length), total: number(data.projectCount) })),
    data.truncated ? node('p', 'note', t.truncated) : null,
    data.projects.length ? list : emptyState('📁', t.configNoProjects, t.configNoProjectsHint));
};
