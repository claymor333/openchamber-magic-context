// The Workspaces page with editing on: the create field, and the cards with their staged changes,
// after components/WorkspacesPanel of the Magic Context dashboard v0.21.7 (MIT License, see
// THIRD_PARTY_NOTICES.md). Nothing is written before Create, Save changes, or the delete dialog.
import { memoryProjectsSchema, type MemoryProjects, type Workspaces } from '../dashboard-records-shared.js';
import { parseDto } from '../dashboard-shared.js';
import type { Locale } from '../command-view.js';
import { confirmDialog, secondClickButton } from './confirm.js';
import { copy, type Copy } from './copy.js';
import { append, button, fill, node } from './dom.js';
import { unsavedNotice, writeMessage, type WriteResult } from './editing.js';
import { filterSelect } from './filter-select.js';
import { createResource, type Resource } from './resource.js';
import { card, CATEGORIES, empty, heading } from './view-workspaces.js';
import type { Page } from './view.js';

type Workspace = NonNullable<Workspaces['workspaces']>[number];
type Member = Workspace['members'][number];

/**
 * What the user changed and did not save. Only that is sent, so another writer's change stays.
 * It holds no stored text: the names and folders of a pending member come from the project list.
 */
type Stage = {
  /** Null: not typed in. */
  name: string | null;
  /** `name` is null unless the user typed one; the service then takes the project's own. */
  add: Array<{ identity: string; name: string | null }>;
  remove: string[];
  names: Record<string, string>;
  categories: string[] | null;
  /** The version of the workspace that stood on the page with these changes last. */
  seen?: string;
  /** The version that they were made on, when editing was turned off since. A save sends this one. */
  kept?: string;
};

type Said =
  | { kind: 'write'; result: WriteResult; added: boolean }
  | { kind: 'text'; key: 'wsNameEmpty' | 'wsMemberNameEmpty' | 'wsInOther' | 'wsGone' | 'wsMemberGone' | 'wsNameNotSaved'; name?: string };

const newStage = (): Stage => ({ name: null, add: [], remove: [], names: {}, categories: null });
const isEmpty = (stage: Stage): boolean => stage.name === null && !stage.add.length && !stage.remove.length
  && !Object.keys(stage.names).length && stage.categories === null;

/** The stage against what is stored now: what a save would send. */
const changesOf = (workspace: Workspace, stage: Stage) => {
  const stored = new Map(workspace.members.map((member) => [member.identity, member]));
  const remove = stage.remove.filter((identity) => stored.has(identity));
  const add = stage.add.filter(({ identity }) => !stored.has(identity));
  const displayNames = Object.entries(stage.names).flatMap(([identity, name]) => {
    const member = stored.get(identity);
    return member && !remove.includes(identity) && member.name !== name ? [{ identity, name }] : [];
  });
  const name = stage.name === null || stage.name.trim() === workspace.name ? undefined : stage.name.trim();
  const fields = {
    ...name === undefined ? {} : { name },
    ...add.length ? { add: add.map((member) => ({ identity: member.identity, ...member.name === null ? {} : { name: member.name } })) } : {},
    ...remove.length ? { remove } : {},
    ...displayNames.length ? { displayNames } : {},
    ...stage.categories === null ? {} : { shareCategories: stage.categories },
  };
  return { fields, add, dirty: Object.keys(fields).length > 0, members: workspace.members.length - remove.length + add.length };
};

const categoryNames = (chosen: string[], t: Copy): string =>
  CATEGORIES.filter(([id]) => chosen.includes(id)).map(([, key]) => t[key]).join(', ') || t.wsNoCategories;

/** `root` is the element of the view. */
export const createWorkspaceEditor = (page: Page, resource: Resource<Workspaces>, root: HTMLElement) => {
  const picker = createResource<MemoryProjects>(() => page.get('/dashboard/memories/projects'), (text) => parseDto(memoryProjectsSchema, text), () => page.render());
  const stages = new Map<number, Stage>();
  // The fields stay the same elements, so that a redraw keeps the caret and an input method. Each
  // drawing gives its field a new handler: the old one compares with what was stored then.
  const fields = new Map<string, { input: HTMLInputElement; onInput: (value: string) => void }>();
  let newName = '';
  let adding: { id: number; project: string; name: string } | null = null;
  /** `from` is the name when the field opened, and null after the user left with another one. */
  let renaming: { id: number; identity: string; value: string; from: string | null } | null = null;
  let said: Said | null = null;
  let busy = false;
  /** The page was drawn for reading since the cards were last drawn. */
  let wasLocked = false;
  /** How often the user left the view. */
  let left = 0;

  const projectOf = (identity: string) => picker.data?.projects?.find((project) => project.identity === identity);
  /** The name of a pending member: the typed one, or the project's. */
  const pendingName = (member: Stage['add'][number]): string => member.name ?? projectOf(member.identity)?.name ?? '…';

  const focusOn = (key: string): void =>
    root.querySelector<HTMLElement>(`[data-focus="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  /** After a write, which takes time: the focus stays where the user went meanwhile. */
  const focusAfter = (from: string, to: string): void => {
    const current = document.activeElement as HTMLElement | null;
    if (!current || current === document.body || current.isConnected === false || current.getAttribute('data-focus') === from) focusOn(to);
  };

  const stageOf = (id: number): Stage => {
    let stage = stages.get(id);
    if (!stage) stages.set(id, stage = newStage());
    return stage;
  };

  /** OpenChamber asks before it closes a page with unsaved text. */
  const isUnsaved = () => newName.trim() !== '' || (renaming !== null && renaming.value !== renaming.from) || adding?.name.trim()
      || [...stages].some(([id, stage]) => {
        const workspace = resource.data?.workspaces?.find((item) => item.id === id);
        return workspace ? changesOf(workspace, stage).dirty : !isEmpty(stage);
      });
  const mark = (): void => {
    if (isUnsaved()) page.drafts.set('workspaces', 'unsaved');
    else page.drafts.clear('workspaces');
  };

  const changed = (): void => {
    mark();
    page.render();
  };

  const forget = (id: number): void => {
    stages.delete(id);
    fields.delete(`ws-name:${id}`);
    if (adding?.id === id) adding = null;
    if (renaming?.id === id) renaming = null;
  };

  /** `from` has the focus now, and `to` is the control to go on with when the write is done. */
  const send = async (name: string, body: object, done: () => void, from: string, to: string, added = false, moved: () => void = () => undefined): Promise<void> => {
    if (busy) return;
    busy = true;
    said = null;
    page.render();
    const visit = left;
    const result = await page.editing.write(name, body);
    busy = false;
    if (result.kind === 'done') done();
    else {
      said = { kind: 'write', result, added };
      if (result.kind === 'refused' && result.code === 'changed') moved();
    }
    changed();
    // A closed view reads nothing; the next visit reads. It is closed when nothing was read since the user left.
    if (left !== visit && !resource.data && !resource.loading) return;
    const focus = (): void => { if (result.kind === 'done' && left === visit) focusAfter(from, to); };
    focus();
    await Promise.all([resource.reloadFresh(), ...picker.data ? [picker.reloadFresh()] : []]);
    focus();
    mark();
  };

  const control = (className: string, label: string, focusKey: string, onClick: () => void): HTMLElement => {
    const element = button(className, label, focusKey, () => { if (!busy) onClick(); });
    if (busy) element.setAttribute('aria-disabled', 'true');
    return element;
  };

  const field = (key: string, value: string, label: string, onInput: (value: string) => void, placeholder = ''): HTMLInputElement => {
    let entry = fields.get(key);
    if (!entry) {
      const created = node('input', 'search-input') as HTMLInputElement;
      const made = { input: created, onInput };
      created.type = 'text';
      created.setAttribute('data-focus', key);
      created.addEventListener('input', () => made.onInput(created.value));
      fields.set(key, entry = made);
    }
    entry.onInput = onInput;
    const { input } = entry;
    // What is typed while a write runs would be dropped with the stage.
    input.readOnly = busy;
    input.setAttribute('aria-label', label);
    input.placeholder = placeholder;
    if (input.value !== value) input.value = value;
    return input;
  };

  const banner = (locale: Locale): HTMLElement | null => {
    if (!said) return null;
    const t = copy[locale];
    const text = said.kind === 'text' ? fill(t[said.key], { name: said.name ?? '' })
      : [writeMessage(said.result, locale), said.added && said.result.kind === 'refused' && said.result.code === 'not-allowed' ? t.wsCannotAdd : null].filter(Boolean).join(' ');
    const dismiss = button('btn sm', '✕', 'ws-dismiss', () => {
      said = null;
      page.render();
      // The read-only page has no field to go to.
      if (root.querySelector('[data-focus="ws-new"]')) focusOn('ws-new');
      else document.body.querySelector<HTMLElement>('[data-focus="refresh"]')?.focus({ preventScroll: true });
    });
    dismiss.setAttribute('aria-label', t.wsDismiss);
    const element = append(node('div', 'ws-error'), node('span', '', text), dismiss);
    element.setAttribute('role', 'alert');
    return element;
  };

  const createRow = (t: Copy): HTMLElement[] => {
    const input = field('ws-new', newName, t.wsNewName, (value) => { newName = value; mark(); }, t.wsNewName);
    const create = control('btn primary sm', t.wsCreate, 'ws-create', () => {
      const name = newName.trim();
      if (!name) return;
      void send('workspace-create', { name }, () => { if (newName.trim() === name) newName = ''; }, 'ws-create', 'ws-new');
    });
    return [append(node('div', 'ws-create'), input, create), node('p', 'ws-hint ws-create-hint', t.wsCreateHint)];
  };

  const remove = async (workspace: Workspace, locale: Locale): Promise<void> => {
    const t = copy[locale];
    const count = new Intl.NumberFormat(locale).format(workspace.members.length);
    const version = workspace.version!;
    const confirmed = await confirmDialog({
      title: fill(t.wsDeleteTitle, { name: workspace.name }),
      lines: [fill(t.wsDeleteMembers, { count }), t.wsDeleteUndo, t.wsDeleteSessions],
      confirm: t.wsDelete,
      cancel: t.dialogCancel,
    });
    if (confirmed) await send('workspace-delete', { id: workspace.id, version }, () => forget(workspace.id), `ws-delete:${workspace.id}`, 'ws-new');
  };

  const save = (workspace: Workspace): void => {
    const stage = stageOf(workspace.id);
    const { fields: changes, add } = changesOf(workspace, stage);
    if (changes.name === '') {
      said = { kind: 'text', key: 'wsNameEmpty' };
      return page.render();
    }
    // The list offers every project, as the dashboard's does; one workspace can hold it only.
    const elsewhere = new Set((resource.data?.workspaces ?? []).filter((other) => other.id !== workspace.id)
      .flatMap((other) => other.members.map((member) => member.identity)));
    const taken = add.find(({ identity }) => elsewhere.has(identity));
    if (taken) {
      said = { kind: 'text', key: 'wsInOther', name: pendingName(taken) };
      return page.render();
    }
    void send('workspace-save', { id: workspace.id, version: stage.kept ?? workspace.version, ...changes }, () => {
      // A name that was typed for a member and not confirmed is not in the save.
      if (renaming?.id === workspace.id && renaming.value !== renaming.from) said = { kind: 'text', key: 'wsNameNotSaved' };
      forget(workspace.id);
    }, `ws-save:${workspace.id}`, `ws-name:${workspace.id}`, add.length > 0,
    // The page reads again, and a save after that uses what it read.
    () => { delete stage.kept; });
  };

  const memberRow = (workspace: Workspace, member: Member & { pending?: boolean }, locale: Locale): HTMLElement => {
    const t = copy[locale];
    const stage = stageOf(workspace.id);
    const key = `${workspace.id}:${member.identity}`;
    const removed = !member.pending && stage.remove.includes(member.identity);
    const name = member.pending ? member.name : stage.names[member.identity] ?? member.name;
    const row = node('div', 'card ws-member');
    if (removed) row.setAttribute('data-removed', 'true');

    if (renaming && renaming.id === workspace.id && renaming.identity === member.identity) {
      const commit = (): void => {
        const value = renaming!.value.trim();
        if (!value) {
          said = { kind: 'text', key: 'wsMemberNameEmpty' };
          return page.render();
        }
        const stored = workspace.members.find(({ identity }) => identity === member.identity);
        const pending = stageOf(workspace.id).add.find(({ identity }) => identity === member.identity);
        if (pending) {
          if (value !== name) pending.name = value;
        } else if (stored?.name === value) delete stageOf(workspace.id).names[member.identity];
        else stageOf(workspace.id).names[member.identity] = value;
        renaming = null;
        said = null;
        changed();
        focusOn(`ws-edit:${key}`);
      };
      append(row,
        field(`ws-member:${key}`, renaming.value, t.wsEditName, (value) => { if (renaming) renaming.value = value; mark(); }),
        control('btn sm', t.wsNameSave, `ws-member-ok:${key}`, commit),
        control('btn sm', t.wsCancel, `ws-member-cancel:${key}`, () => {
          renaming = null;
          changed();
          focusOn(`ws-edit:${key}`);
        }));
    } else {
      const label = member.pending ? fill(t.wsPendingName, { name }) : removed ? fill(t.wsRemoving, { name }) : name;
      const memories = member.pending ? t.wsPending
        : fill(t.wsMemories, { count: member.memories === null ? '—' : new Intl.NumberFormat(locale).format(member.memories) });
      const edit = control('btn sm ghost', t.wsEditName, `ws-edit:${key}`, () => {
        fields.delete(`ws-member:${key}`);
        renaming = { id: workspace.id, identity: member.identity, value: name, from: name };
        changed();
        focusOn(`ws-member:${key}`);
      });
      if (removed) edit.setAttribute('disabled', '');
      append(row, node('span', 'pill blue', label), node('span', 'ws-member-meta', `${memories} · ${member.path}`), removed ? null : edit);
    }

    const end = 'btn sm ws-push';
    if (removed) {
      append(row, control(end, t.wsUndoRemove, `ws-undo:${key}`, () => {
        stage.remove = stage.remove.filter((identity) => identity !== member.identity);
        changed();
        focusOn(`ws-remove:${key}`);
      }));
    } else if (member.pending) {
      append(row, control(`${end} danger`, t.wsRemovePending, `ws-remove:${key}`, () => {
        stage.add = stage.add.filter(({ identity }) => identity !== member.identity);
        if (renaming?.identity === member.identity) renaming = null;
        changed();
        focusOn(`ws-add:${workspace.id}`);
      }));
    } else {
      append(row, secondClickButton({
        className: `${end} danger`, label: t.wsRemove, again: t.wsConfirmRemove, focusKey: `ws-remove:${key}`,
        run: () => {
          if (busy) return;
          stage.remove.push(member.identity);
          if (renaming?.identity === member.identity) renaming = null;
          changed();
          focusOn(`ws-undo:${key}`);
        },
      }));
    }
    return row;
  };

  const addPanel = (workspace: Workspace, t: Copy): HTMLElement => {
    const id = workspace.id;
    if (adding?.id !== id) {
      return control('btn sm ws-add-button', t.wsAddMember, `ws-add:${id}`, () => {
        fields.delete(`ws-add-name:${id}`);
        adding = { id, project: '', name: '' };
        void picker.reload();
        changed();
        focusOn(`ws-pick:${id}`);
      });
    }
    const stage = stageOf(id);
    const here = new Set([...workspace.members, ...stage.add].map((member) => member.identity));
    const offered = (picker.data?.projects ?? []).filter((project) => !here.has(project.identity));
    const add = (): void => {
      const project = offered.find(({ identity }) => identity === adding?.project);
      if (!project || !adding) return;
      stage.add.push({ identity: project.identity, name: adding.name.trim() || null });
      adding = null;
      changed();
      focusOn(`ws-add:${id}`);
    };
    return append(node('div', 'ws-add'),
      filterSelect({
        label: t.wsSelectProject, focusKey: `ws-pick:${id}`, value: adding.project, align: 'left',
        options: [['', t.wsSelectProject], ...offered.map((project) => [project.identity, project.name] as const)],
        onChange: (value) => { if (adding && !busy) adding.project = value; page.render(); },
      }),
      field(`ws-add-name:${id}`, adding.name, t.wsDisplayName, (value) => { if (adding) adding.name = value; mark(); }, t.wsDisplayName),
      control('btn sm primary', t.wsAdd, `ws-add-ok:${id}`, add),
      control('btn sm', t.wsCancel, `ws-add-cancel:${id}`, () => {
        adding = null;
        changed();
        focusOn(`ws-add:${id}`);
      }),
      picker.data?.truncated ? node('p', 'ws-hint', t.wsProjectsCut) : null);
  };

  const editable = (workspace: Workspace, locale: Locale): HTMLElement => {
    const t = copy[locale];
    const id = workspace.id;
    const stage = stageOf(id);
    stage.seen = workspace.version!;
    // With nothing typed or staged there is nothing that was made on an older version.
    if (!changesOf(workspace, stage).dirty && renaming?.id !== id && adding?.id !== id) delete stage.kept;
    const chosen = () => stage.categories ?? workspace.shareCategories;
    const unsaved = node('span', 'ws-unsaved');
    const hint = node('p', 'ws-hint', t.wsSaveHint);
    const saveButton = control('btn sm primary', t.wsSave, `ws-save:${id}`, () => save(workspace));
    const discard = control('btn sm', t.wsDiscard, `ws-discard:${id}`, () => {
      forget(id);
      said = null;
      changed();
      focusOn(`ws-name:${id}`);
    });
    /** Typing changes these only; a redraw would take the field from the input method. */
    const show = (): void => {
      const { dirty, members } = changesOf(workspace, stage);
      for (const element of [unsaved, hint, saveButton, discard]) element.hidden = !dirty;
      unsaved.textContent = fill(t.wsUnsaved, { count: members, categories: categoryNames(chosen(), t) });
    };
    show();

    const name = field(`ws-name:${id}`, stage.name ?? workspace.name, t.wsName, (value) => {
      // Typed back to the stored name, it is no change, also when another writer renames it later.
      stage.name = value === workspace.name ? null : value;
      show();
      mark();
    });
    name.className = 'search-input ws-name-input';
    const shown = chosen();
    const categories = CATEGORIES.map(([category, key]) => {
      const box = node('input', '') as HTMLInputElement;
      box.type = 'checkbox';
      box.checked = shown.includes(category);
      box.setAttribute('data-focus', `ws-cat:${id}:${category}`);
      if (busy) box.setAttribute('aria-disabled', 'true');
      box.addEventListener('change', () => {
        if (busy) {
          box.checked = chosen().includes(category);
          return;
        }
        const next = new Set(chosen());
        if (!next.delete(category)) next.add(category);
        const same = next.size === workspace.shareCategories.length && workspace.shareCategories.every((item) => next.has(item as never));
        stage.categories = same ? null : CATEGORIES.map(([item]) => item).filter((item) => next.has(item));
        box.checked = next.has(category);
        show();
        mark();
      });
      return append(node('label', 'share-category-label'), box, node('span', '', t[key]));
    });

    const rows: Array<Member & { pending?: boolean }> = [...workspace.members, ...changesOf(workspace, stage).add.map((member) =>
      ({ identity: member.identity, name: pendingName(member), path: projectOf(member.identity)?.path ?? '', memories: 0, addedAt: null, pending: true }))];
    return append(node('div', 'card'),
      append(node('div', 'ws-head'),
        append(node('div', 'ws-head-name'), node('span', 'ws-label', t.wsName), name, unsaved),
        append(node('div', 'ws-actions'), saveButton, discard,
          control('btn sm danger', t.wsDelete, `ws-delete:${id}`, () => void remove(workspace, locale)))),
      hint,
      heading(t.wsSharedCategories),
      append(node('div', 'share-categories-row'), ...categories),
      heading(t.wsMembers, changesOf(workspace, stage).members),
      ...rows.map((member) => memberRow(workspace, member, locale)),
      addPanel(workspace, t));
  };

  /** The user gives it up: nothing typed is kept, and the page is as without this file. */
  const reset = (): void => {
    stages.clear();
    fields.clear();
    newName = '';
    adding = renaming = said = null;
    picker.reset();
    mark();
  };

  const notice = (locale: Locale): HTMLElement => unsavedNotice(locale, 'refresh', () => {
    reset();
    page.render();
  }, busy);

  return {
    /** The project list is read while its picker is open, and for the names of pending members. */
    resources: (): Resource<{ state: string }>[] => adding || [...stages.values()].some((stage) => stage.add.length) ? [picker] : [],
    /**
     * The user opens another view. Only what the user changed stays; no stored text does. A message
     * that the user saw goes; one of a write that still runs comes later.
     */
    leave: (): void => {
      left += 1;
      if (renaming && renaming.value === renaming.from) renaming = null;
      else if (renaming) renaming.from = null;
      if (adding && !adding.project && !adding.name.trim()) adding = null;
      said = null;
      fields.clear();
      mark();
      picker.reset();
    },
    /** Editing is off: what was typed or staged is kept. This stands above the read-only cards. */
    locked: (locale: Locale): HTMLElement[] => {
      for (const stage of stages.values()) stage.kept ??= stage.seen;
      wasLocked = true;
      mark();
      return [banner(locale), isUnsaved() ? notice(locale) : null].filter((part): part is HTMLElement => part !== null);
    },
    render: (data: Workspaces | null, failure: string | null, locale: Locale): HTMLElement[] => {
      const t = copy[locale];
      // Editing is on again, so a refusal for that reason no longer holds.
      if (wasLocked && said?.kind === 'write' && said.result.kind === 'refused' && ['editing-off', 'setting-unreadable'].includes(said.result.code)) said = null;
      wasLocked = false;
      // Without the list of this schema there is nothing to create in.
      if (!data?.workspaces) {
        if (!failure) return [node('div', 'empty-state', t.wsLoading)];
        // What was typed or staged stands in the cards, which there are none of.
        return [...failure === 'unsupported' ? [empty(t.wsNotReady, 'ws-not-ready')] : [], ...isUnsaved() ? [notice(locale)] : []];
      }
      const present = new Set(data.workspaces.map((workspace) => workspace.id));
      // Another writer can take a workspace away, with what the user changed in it.
      for (const [id, stage] of [...stages]) {
        if (present.has(id)) continue;
        const changedByUser = !isEmpty(stage) || (renaming?.id === id && renaming.value !== renaming.from)
          || (adding?.id === id && (adding.project !== '' || adding.name.trim() !== ''));
        forget(id);
        if (changedByUser) said = { kind: 'text', key: 'wsGone' };
        mark();
      }
      // Or a member, with the name that the user typed for it or its staged removal.
      for (const workspace of data.workspaces) {
        const stage = stages.get(workspace.id);
        const here = new Set([...workspace.members, ...stage?.add ?? []].map((member) => member.identity));
        const named = Object.keys(stage?.names ?? {}).filter((identity) => !here.has(identity));
        const removing = (stage?.remove ?? []).filter((identity) => !here.has(identity));
        const opened = renaming?.id === workspace.id && !here.has(renaming.identity) ? renaming : null;
        if (!named.length && !removing.length && !opened) continue;
        for (const identity of named) delete stage!.names[identity];
        if (removing.length) stage!.remove = stage!.remove.filter((identity) => here.has(identity));
        if (opened) {
          fields.delete(`ws-member:${workspace.id}:${opened.identity}`);
          renaming = null;
        }
        if (named.length || (opened && opened.value !== opened.from)) said = { kind: 'text', key: 'wsMemberGone', name: workspace.name };
        mark();
      }
      return [
        banner(locale),
        ...createRow(t),
        data.truncated ? node('p', 'note', t.wsCut) : null,
        data.workspaces.length
          ? append(node('div', 'list-gap'), ...data.workspaces.map((workspace) => workspace.version ? editable(workspace, locale) : card(workspace, locale)))
          : empty(t.wsNoneYet),
      ].filter((part): part is HTMLElement => part !== null);
    },
  };
};
