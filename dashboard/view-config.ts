import type { Locale } from '../command-view.js';
import { CONFIG_GROUP_IDS, type ConfigFileState, type ConfigFileView, type ConfigOverview, type ConfigRow } from '../dashboard-shared.js';
import { copy, type Copy } from './copy.js';
import { append, button, fill, node } from './dom.js';

const STATE_TEXT: Record<Exclude<ConfigFileState, 'ready'>, keyof Copy> = {
  absent: 'configAbsent', unreadable: 'configUnreadable', too_large: 'configTooLarge', cannot_parse: 'configCannotParse', refused: 'configRefused',
};

/** The description opens on request, so that the list stays short. */
const settingRow = (row: ConfigRow, t: Copy): HTMLElement => {
  const badge = { set: t.configSetHidden, unknown: t.configUnknown, unset: t.configNotSet, default: t.configDefault, value: '' }[row.show];
  const head = append(node(row.about ? 'summary' : 'div', 'mc-setting-head'),
    node('code', 'mc-setting-key', row.key),
    append(node('span', 'mc-setting-value'),
      row.value === null ? null : node('code', '', row.value),
      badge ? node('span', 'mc-tag', badge) : null));
  if (row.about) head.setAttribute('data-focus', `config-${row.key}`);
  return append(node(row.about ? 'details' : 'div', row.show === 'default' || row.show === 'unset' ? 'mc-setting unset' : 'mc-setting'),
    head,
    // Descriptions come from Magic Context and are English.
    row.about ? node('p', 'mc-muted mc-setting-about', row.about) : null);
};

/** One file: its path, then its settings under the dashboard's eight headings. */
export const renderConfigFile = (file: ConfigFileView, locale: Locale): HTMLElement => {
  const t = copy[locale];
  const box = append(node('div', 'mc-view'), file.path ? node('code', 'mc-muted mc-path', file.path) : null);
  if (file.state !== 'ready') return append(box, node('p', 'mc-empty', t[STATE_TEXT[file.state]]));
  if (file.truncated) box.append(node('p', 'mc-note', t.truncated));
  if (!file.rows.length) box.append(node('p', 'mc-empty', t.configEmpty));
  for (const group of CONFIG_GROUP_IDS) {
    const rows = file.rows.filter((row) => row.group === group);
    if (!rows.length) continue;
    append(box, node('h2', 'mc-heading', t[`group_${group}`]),
      append(node('div', 'mc-settings'), ...rows.map((row) => settingRow(row, t))));
  }
  return box;
};

export const renderConfigProjects = (data: Pick<ConfigOverview, 'projects' | 'projectCount' | 'truncated'>, selected: string, locale: Locale, onSelect: (id: string) => void): HTMLElement => {
  const t = copy[locale];
  const number = (value: number | null) => value === null ? '—' : new Intl.NumberFormat(locale).format(value);
  const list = node('div', 'mc-projects');
  for (const project of data.projects) {
    const choice = button('mc-project', '', `config-project-${project.id}`, () => onSelect(project.id));
    choice.setAttribute('aria-pressed', String(project.id === selected));
    append(choice, node('span', 'mc-name', project.name), node('span', 'mc-muted mc-path', project.path),
      project.state === 'ready' ? null : node('span', 'mc-tag', t[STATE_TEXT[project.state]]));
    list.append(choice);
  }
  return append(node('div', 'mc-view'),
    node('div', 'mc-muted', fill(t.configProjectCount, { count: number(data.projectCount === null ? null : data.projects.length), total: number(data.projectCount) })),
    data.truncated ? node('p', 'mc-note', t.truncated) : null,
    data.projects.length ? list : null);
};
