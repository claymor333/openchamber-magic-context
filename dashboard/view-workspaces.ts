// The Workspaces page of the Magic Context dashboard v0.21.7 (components/WorkspacesPanel, MIT
// License, see THIRD_PARTY_NOTICES.md), for reading. The dashboard's page also creates, renames,
// and deletes workspaces and changes their members; none of that is here.
import type { Locale } from '../command-view.js';
import type { Workspaces } from '../dashboard-records-shared.js';
import { copy, type Copy } from './copy.js';
import { append, fill, node } from './dom.js';

type Workspace = NonNullable<Workspaces['workspaces']>[number];

/** The categories that a workspace can share, in the dashboard's order. */
const CATEGORIES = [
  ['PROJECT_RULES', 'wsProjectRules'], ['ARCHITECTURE', 'wsArchitecture'], ['CONSTRAINTS', 'wsConstraints'],
  ['CONFIG_VALUES', 'wsConfigValues'], ['NAMING', 'wsNaming'],
] as const;

const empty = (text: string, extra = ''): HTMLElement =>
  append(node('div', `empty-state ${extra}`.trim()), node('span', 'empty-state-icon', '🗂️'), node('span', '', text));

/** A mark, not a checkbox: it cannot be changed here. */
const category = (label: string, shared: boolean, t: Copy): HTMLElement => {
  const row = append(node('li', 'share-category-label'),
    node('span', 'ws-mark'),
    node('span', '', label),
    node('span', 'ws-hidden-text', shared ? t.wsShared : t.wsNotShared));
  row.setAttribute('data-shared', String(shared));
  return row;
};

const heading = (text: string, count?: number): HTMLElement =>
  append(node('h3', 'category-header'), node('span', '', text), count === undefined ? null : node('span', 'category-count', `(${count})`));

const card = (workspace: Workspace, locale: Locale): HTMLElement => {
  const t = copy[locale];
  const number = new Intl.NumberFormat(locale);
  return append(node('div', 'card'),
    node('span', 'ws-label', t.wsName),
    node('h2', 'ws-name', workspace.name),
    heading(t.wsSharedCategories),
    append(node('ul', 'share-categories-row'),
      ...CATEGORIES.map(([id, key]) => category(t[key], workspace.shareCategories.includes(id), t))),
    heading(t.wsMembers, workspace.members.length),
    ...workspace.members.map((member) => append(node('div', 'card ws-member'),
      node('span', 'pill blue', member.name),
      node('span', 'ws-member-meta',
        `${fill(t.wsMemories, { count: member.memories === null ? '—' : number.format(member.memories) })} · ${member.path}`))));
};

/** The page below its title. `failure` is why the last read failed, and `data` what was read before. */
export const renderWorkspaces = (data: Workspaces | null, failure: string | null, locale: Locale): HTMLElement[] => {
  const t = copy[locale];
  if (failure === 'unsupported' && !data) return [empty(t.wsNotReady, 'ws-not-ready')];
  if (!data?.workspaces) return failure ? [] : [node('div', 'empty-state', t.wsLoading)];
  if (!data.workspaces.length) return [empty(t.wsNone)];
  return [
    ...data.truncated ? [node('p', 'note', t.wsCut)] : [],
    append(node('div', 'list-gap'), ...data.workspaces.map((workspace) => card(workspace, locale))),
  ];
};
