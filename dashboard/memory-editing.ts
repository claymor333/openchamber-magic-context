// Changing memories from the Memories tab: the selection with its bar, and the controls of the panel,
// as in the dashboard's MemoryBrowser.tsx and MemoryDetail.tsx. All of it is shown only while editing
// is allowed, and each change is confirmed.
import type { MemoryRecord } from '../dashboard-records-shared.js';
import { confirmDialog, secondClickButton } from './confirm.js';
import { copy } from './copy.js';
import { append, button, fill, node } from './dom.js';
import { unsavedNotice, writeMessage, type WriteResult, runningWrites } from './editing.js';
import type { Page } from './view.js';

/** The most memories that the service changes at once. */
const MOST = 200;
const STATUSES = ['active', 'permanent', 'archived'] as const;
type Status = (typeof STATUSES)[number];

const CATEGORIES = [
  ['PROJECT_RULES', 'categoryProjectRules'], ['ARCHITECTURE', 'categoryArchitecture'], ['CONSTRAINTS', 'categoryConstraints'],
  ['CONFIG_VALUES', 'categoryConfigValues'], ['NAMING', 'categoryNaming'],
] as const;

/** The controls of the panel that send a write. */
type From = 'category' | 'status' | 'content' | 'actions';

/** A text that is not saved yet, with the stored text that the edit began with and its version. */
type Draft = { version: string; was: string; text: string };

/** The memories of each project that have such a text. It outlives the tab, as the texts do. */
const unsavedOf = new WeakMap<Page, Map<string, Set<number>>>();
const draftKey = (id: number): string => `memory:${id}`;
const runningOf = runningWrites<string | null>(null);

const NOTES = {
  active: ['memoryStatusNoteActive', 'memorySessionsRebuild'],
  permanent: ['memoryStatusNotePermanent', 'memorySessionsRebuild'],
  archived: ['memoryStatusNoteArchived', 'memorySessionsSmall'],
} as const;

/** Magic Context builds a session's memory block again when it has more than 40 changes to take in. */
const manyChanges = (t: (typeof copy)[keyof typeof copy], count: number): string[] => count > 40 ? [t.memorySessionsMany] : [];

export type Selecting = {
  has: (id: number) => boolean;
  toggle: (id: number) => void;
  /** Selects all of these, or none of them when all are selected. */
  toggleAll: (ids: number[]) => void;
};

/** A checkbox for none, some, or all of what it stands for. */
export const checkbox = (ids: number[], selecting: Selecting, label: string, focusKey: string): HTMLElement => {
  const input = node('input', 'tri-checkbox') as HTMLInputElement;
  input.setAttribute('type', 'checkbox');
  input.setAttribute('aria-label', label);
  input.setAttribute('data-focus', focusKey);
  const count = ids.filter((id) => selecting.has(id)).length;
  input.checked = count > 0 && count === ids.length;
  input.indeterminate = count > 0 && count < ids.length;
  input.addEventListener('change', () => selecting.toggleAll(ids));
  return input;
};

export type PanelEditing = {
  /** Take the place of the category and the status in the table of fields. */
  category: HTMLElement;
  status: HTMLElement;
  /** Takes the place of the memory's text while it is edited, or goes under it. */
  content: { box: HTMLElement | null; below: HTMLElement[] };
  /** Under the memory: what can be done with all of it. */
  actions: HTMLElement[];
};

export const createMemoryEditing = (page: Page, { project, reload, done, focus }: {
  /** The identity of the project of the tab. */
  project: string;
  /** Draws the page and then gives the panel's control of this key the focus, when it is there. */
  focus: (key: string) => void;
  /** Reads again what a write may have changed. */
  reload: () => void;
  /**
   * A change of this memory is made, which was sent with `version`. As in the dashboard, the panel
   * stays open with `changed`, or closes when only the status changed.
   */
  done: (id: number, version: string, changed?: Partial<MemoryRecord>) => void;
}) => {
  const selected = new Set<number>();
  /** The status that was picked in the panel and is not applied yet. */
  let picked: string | null = null;
  let pickedCategory: string | null = null;
  /** The memory whose text is in the box. One with a draft is in the box too. */
  let editingText: number | null = null;
  const projects = unsavedOf.get(page) ?? new Map<string, Set<number>>();
  unsavedOf.set(page, projects);
  const unsaved = projects.get(project) ?? new Set<number>();
  projects.set(project, unsaved);
  /** The memories whose text is shown over the list, because no card of theirs is there. */
  let hidden: number[] = [];
  /** The memory whose panel was drawn last, to which its picks belong. */
  let shown: number | null = null;
  /** Counts the texts that were given up, so that a panel is drawn again after one. */
  let dropped = 0;
  const draftOf = (id: number): Draft | null => {
    const text = page.drafts.get(draftKey(id));
    return text === undefined ? null : JSON.parse(text) as Draft;
  };
  const keepDraft = (id: number, draft: Draft): void => {
    unsaved.add(id);
    page.drafts.set(draftKey(id), JSON.stringify(draft));
  };
  const dropDraft = (id: number): void => {
    dropped += 1;
    unsaved.delete(id);
    page.drafts.clear(draftKey(id));
  };
  /**
   * Why the last write was not made. `id` is the memory of the panel that sent it, or null, and `at`
   * the control that sent it, beside which the reason is shown.
   */
  let failed: { id: number | null; at: From; result: WriteResult } | null = null;
  /** The write that runs, as its name and what it sends. */
  const running = runningOf(page, project);
  /** What this tab does when a write ends that an earlier tab of the project sent. */
  const reread = (): void => {
    reload();
    page.render();
  };

  /** `id` and `version` are those of the panel that sends it; `then` runs when it is done. */
  const write = async (name: string, body: object, id: number | null, at: From, then: () => void): Promise<void> => {
    const request = JSON.stringify([name, body]);
    if (running.write !== null) {
      // The same action once more is that action. A different one was confirmed and is dropped.
      if (running.write !== request) {
        failed = { id, at, result: { kind: 'refused', code: 'service-busy' } };
        page.render();
      }
      return;
    }
    running.write = request;
    failed = null;
    page.render();
    const result = await page.editing.write(name, body);
    running.write = null;
    if (result.kind !== 'done') failed = { id, at, result };
    else then();
    // Also after a refusal: what is on screen is older than what made the service refuse.
    reload();
    page.render();
    // The project was closed and opened again meanwhile.
    if (running.reread !== reread) running.reread?.();
  };

  const named = ({ id, version }: MemoryRecord) => ({ id, version: version ?? '' });

  const selecting: Selecting = {
    has: (id) => selected.has(id),
    toggle: (id) => selecting.toggleAll([id]),
    toggleAll: (ids) => {
      const all = ids.every((id) => selected.has(id));
      for (const id of ids) {
        if (all) selected.delete(id);
        else selected.add(id);
      }
      failed = null;
      page.render();
    },
  };

  /** Several memories at once. The dialog names how many, what can be undone, and what follows. */
  const bulk = async (status: Status, memories: MemoryRecord[]): Promise<void> => {
    const t = copy[page.locale()];
    // As the user saw them when the button was pressed: a later change is refused.
    const entries = memories.map(named);
    const permanent = memories.filter((memory) => memory.status === 'permanent').length;
    const count = memories.length;
    const merged = memories.filter((memory) => memory.supersededBy != null).length;
    // An archived memory was taken out of the blocks when it was archived.
    const inBlocks = memories.filter((memory) => memory.status !== 'archived').length;
    const beside = merged ? [fill(t.memoryRestoreMerged, { count: merged })] : [];
    const [title, lines, confirm] = status === 'archived'
      ? [t.memoryArchiveTitle, [t.memoryArchiveText, t.memorySessionsSmall, ...manyChanges(t, inBlocks)], t.memoryArchive]
      : status === 'active'
        ? [t.memoryRestoreTitle, [t.memoryRestoreText, ...permanent ? [fill(t.memoryRestorePermanent, { count: permanent })] : [], ...beside, t.memorySessionsRebuild], t.memoryRestore]
        : [t.memoryPermanentTitle, [t.memoryPermanentText, ...beside, t.memorySessionsRebuild], t.memoryMakePermanent];
    if (!await confirmDialog({ title: fill(title, { count }), lines, confirm, cancel: t.dialogCancel })) return;
    await write('memory-status', { status, entries }, null, 'actions', () => selected.clear());
  };

  /** Several memories are deleted as one action. The dashboard asks too, without the projects. */
  const removeSeveral = async (memories: MemoryRecord[]): Promise<void> => {
    const t = copy[page.locale()];
    // As the user saw them when the button was pressed: a later change is refused.
    const entries = memories.map(named);
    const count = memories.length;
    const projects = new Map<string, number>();
    for (const memory of memories) {
      const name = memory.sourceName ?? memory.project;
      projects.set(name, (projects.get(name) ?? 0) + 1);
    }
    const ask = {
      title: fill(t.memoryBulkDeleteTitle, { count }),
      lines: [
        ...projects.size > 1 ? [...projects].map(([name, of]) => `${name}: ${of}`) : [],
        t.memoryBulkDeleteText,
        ...memories.some((memory) => unsaved.has(memory.id)) ? [t.memoryBulkDeleteDrafts] : [],
        t.memorySessionsSmall,
        // As for the bulk archive, an archived memory is in no block that was built since.
        ...manyChanges(t, memories.filter((memory) => memory.status !== 'archived').length),
      ],
      confirm: fill(t.memoryBulkDeleteCount, { count }),
      cancel: t.dialogCancel,
    };
    if (!await confirmDialog(ask)) return;
    await write('memory-bulk-delete', { entries }, null, 'actions', () => {
      selected.clear();
      for (const memory of memories) {
        dropDraft(memory.id);
        done(memory.id, memory.version!);
      }
    });
  };

  const setStatus = (memory: MemoryRecord, status: string, at: From): Promise<void> =>
    write('memory-status', { status, entries: [named(memory)] }, memory.id, at, () => {
      if (shown === memory.id) picked = null;
      done(memory.id, memory.version!);
    });

  const menu = (focusKey: string, label: string, options: Array<[string, string]>, value: string, pick: (value: string) => void): HTMLElement => {
    const select = node('select', 'mcp-select') as HTMLSelectElement;
    select.setAttribute('data-focus', focusKey);
    select.setAttribute('aria-label', label);
    select.append(...options.map(([name, text]) => {
      const option = node('option', '', text) as HTMLOptionElement;
      option.value = name;
      return option;
    }));
    select.value = value;
    select.addEventListener('change', () => {
      pick(select.value);
      failed = null;
      page.render();
    });
    return select;
  };

  const categoryCell = (memory: MemoryRecord): HTMLElement => {
    const t = copy[page.locale()];
    const offered: Array<[string, string]> = CATEGORIES.map(([name, key]) => [name, t[key]]);
    if (!CATEGORIES.some(([name]) => name === memory.category)) offered.unshift([memory.category, memory.category]);
    const chosen = pickedCategory ?? memory.category;
    const cell = append(node('div', 'mcp-edit'),
      menu('memory-pick-category', t.memoryCategory, offered, chosen, (value) => { pickedCategory = value; }));
    if (chosen !== memory.category) {
      cell.append(button('btn sm', t.memoryApply, 'memory-apply-category', () => {
        void write('memory-category', { ...named(memory), category: chosen }, memory.id, 'category', () => {
          if (shown === memory.id) pickedCategory = null;
          done(memory.id, memory.version!, { category: chosen });
        });
      }), node('p', 'mcp-edit-note', t.memorySessionsRebuild));
    }
    return cell;
  };

  /**
   * The box of a text, with Save and Cancel. `memory` is null for one whose card no list shows: then
   * there is a draft, and `suffix` tells its controls from those of the panel.
   */
  const editor = (id: number, memory: MemoryRecord | null, suffix = ''): PanelEditing['content'] => {
    const t = copy[page.locale()];
    const box = node('textarea', 'mcp-editor') as HTMLTextAreaElement;
    box.setAttribute('data-focus', `memory-content${suffix}`);
    box.setAttribute('aria-label', suffix ? fill(t.memoryUnsaved, { id }) : t.memoryEditContent);
    box.value = draftOf(id)?.text ?? memory!.content;
    // What is typed while the save runs would be lost with its answer.
    box.readOnly = running.write !== null;
    /** Nothing to save: the text is empty, or the stored one but for the space around it. */
    const off = (): boolean => {
      const typed = draftOf(id);
      return running.write !== null || !typed?.text.trim() || typed.text.trim() === typed.was.trim();
    };
    const save = button('btn sm primary', t.memorySave, `memory-save${suffix}`, () => {
      const typed = draftOf(id);
      if (!typed || off()) return;
      void write('memory-content', { id, version: typed.version, content: typed.text }, id, 'content', () => {
        dropDraft(id);
        if (editingText === id) editingText = null;
        // A box over the list has no panel that could take the new text.
        if (memory) done(id, memory.version!, { content: typed.text.trim() });
      });
    });
    save.setAttribute('aria-disabled', String(off()));
    // The panel is not drawn again while the user types, so the button follows here.
    box.addEventListener('input', () => {
      if (memory && box.value === memory.content) dropDraft(id);
      else {
        const began = draftOf(id) ?? { version: memory!.textVersion!, was: memory!.content };
        keepDraft(id, { version: began.version, was: began.was, text: box.value });
      }
      save.setAttribute('aria-disabled', String(off()));
    });
    const cancel = button('btn sm', t.dialogCancel, `memory-edit-cancel${suffix}`, () => {
      if (running.write !== null) return;
      dropDraft(id);
      if (editingText === id) editingText = null;
      failed = null;
      if (memory) focus('memory-edit');
      else page.render();
    });
    cancel.setAttribute('aria-disabled', String(running.write !== null));
    return { box, below: [append(node('div', 'mcp-edit'), save, cancel), node('p', 'mcp-edit-note', `${t.memorySaveNote} ${t.memorySessionsSmall}`)] };
  };

  const textParts = (memory: MemoryRecord): PanelEditing['content'] => {
    if (draftOf(memory.id) || editingText === memory.id) return editor(memory.id, memory);
    const t = copy[page.locale()];
    return {
      box: null,
      below: [memory.textHidden ? node('p', 'mcp-edit-note', t.memoryTextHidden) : button('btn sm', t.memoryEditContent, 'memory-edit', () => {
        editingText = memory.id;
        focus('memory-content');
      })],
    };
  };

  const remove = async (memory: MemoryRecord): Promise<void> => {
    const t = copy[page.locale()];
    // As the user saw it when the button was pressed: a later change is refused.
    const entry = named(memory);
    const ask = { title: fill(t.memoryDeleteTitle, { id: memory.id }), lines: [t.memoryDeleteText, t.memorySessionsSmall], confirm: t.memoryDelete, cancel: t.dialogCancel };
    if (!await confirmDialog(ask)) return;
    await write('memory-delete', entry, memory.id, 'actions', () => {
      // A text that was not saved has no memory to go to.
      dropDraft(memory.id);
      done(memory.id, entry.version);
    });
  };

  /** The reason of the last failed write, for the panel of memory `open` or, with null, for the list. */
  const reason = (open: number | null): HTMLElement | null => {
    if (!failed || (open === null ? false : failed.id !== open)) return null;
    // A refused text was changed by another: a new read does not bring the edit up to date.
    const textChanged = failed.at === 'content' && failed.result.kind === 'refused' && failed.result.code === 'changed';
    const element = node('p', 'mcp-note mcp-write-message',
      textChanged ? copy[page.locale()].memoryTextChanged : writeMessage(failed.result, page.locale())!);
    element.setAttribute('role', 'alert');
    return element;
  };

  return {
    /** Null while editing is not allowed: the list then has no checkboxes. */
    selecting: (): Selecting | null => page.editing.allowed() ? selecting : null,
    /**
     * The bar over the list while something is selected. `visible` are the memories of the open
     * categories, and `settled` says that no list is being read.
     */
    bar: (visible: MemoryRecord[], settled: boolean): HTMLElement | null => {
      const listed = new Map(visible.map((memory) => [memory.id, memory]));
      if (!page.editing.allowed()) selected.clear();
      // A memory that left the lists, or whose category was closed, is no longer selected.
      else if (settled) for (const id of selected) if (!listed.has(id)) selected.delete(id);
      if (!selected.size) return null;
      const t = copy[page.locale()];
      const memories = [...selected].flatMap((id) => listed.get(id) ?? []);
      const ids = visible.map((memory) => memory.id);
      const tooMany = selected.size > MOST;
      const count = node('span', 'bulk-action-count', fill(t.memorySelected, { count: selected.size }));
      if (ids.some((id) => !selected.has(id))) {
        count.append(button('bulk-action-link', fill(t.memorySelectVisible, { count: ids.length }), 'memory-select-visible', () => selecting.toggleAll(ids)));
      }
      const action = (text: string, focusKey: string, run: () => Promise<void>, className = 'btn sm'): HTMLElement => {
        const off = !settled || tooMany || running.write !== null;
        const element = button(className, text, focusKey, () => { if (!off) void run(); });
        element.setAttribute('aria-disabled', String(off));
        return element;
      };
      return append(node('div', 'bulk-action-bar'),
        append(node('div', 'bulk-action-left'), checkbox(ids, selecting, t.memorySelectAll, 'memory-select-all'), count),
        append(node('div', 'bulk-action-right'),
          action(t.memoryArchive, 'memory-bulk-archive', () => bulk('archived', memories)),
          action(t.memoryRestore, 'memory-bulk-restore', () => bulk('active', memories)),
          action(t.memoryMakePermanent, 'memory-bulk-permanent', () => bulk('permanent', memories)),
          action(t.memoryDelete, 'memory-bulk-delete', () => removeSeveral(memories), 'btn sm danger'),
          button('btn sm ghost', t.memoryClear, 'memory-bulk-clear', () => {
            selected.clear();
            failed = null;
            page.render();
          })),
        tooMany ? node('p', 'mcp-note', t.memoryBulkLimit) : null);
    },
    /** Why a write was not made, for the panel of memory `id`, or for the list when `id` is null. */
    message: reason,
    /** What the panel has to be drawn again for. */
    state: () => [page.editing.allowed(), picked, pickedCategory, editingText, failed, running.write !== null, dropped],
    /** The tab is left. */
    leave: (): void => {
      if (running.reread === reread) running.reread = null;
    },
    /**
     * Text that was typed and not saved, for each memory with no card among the `visible` ones, so that
     * a filter or a closed category does not hide it. `open` is the memory of the panel.
     */
    unsaved: (visible: Set<number>, open: number | null, settled: boolean): HTMLElement[] => {
      // The tab draws this each time, so it is the one on screen.
      running.reread = reread;
      // With editing off there is no box for a text that was typed, so it is said here.
      if (!page.editing.allowed()) return !unsaved.size ? [] : [unsavedNotice(page.locale(), 'project-tab:memories', () => {
        for (const id of [...unsaved]) dropDraft(id);
        editingText = null;
        failed = null;
        page.render();
      }, running.write !== null)];
      // While a list is read, what was shown stays.
      if (settled) hidden = [...unsaved].filter((id) => !visible.has(id));
      const t = copy[page.locale()];
      return hidden.filter((id) => unsaved.has(id) && id !== open).map((id) => {
        const { box, below } = editor(id, null, `:${id}`);
        return append(node('div', 'mcp-draft'), node('p', 'mcp-edit-note', fill(t.memoryUnsaved, { id })), box, ...below);
      });
    },
    panel: (memory: MemoryRecord): PanelEditing | undefined => {
      // No version: the memory was just saved and no list holds it anew, so there is nothing to check against.
      if (!page.editing.allowed() || !memory.version) return undefined;
      shown = memory.id;
      const t = copy[page.locale()];
      const chosen = picked ?? memory.status;
      const offered: string[] = STATUSES.includes(memory.status as Status) ? [...STATUSES] : [memory.status, ...STATUSES];
      const status = append(node('div', 'mcp-edit'),
        menu('memory-pick-status', t.memoryStatus, offered.map((value) => [value, value]), chosen, (value) => { picked = value; }));
      if (chosen !== memory.status) {
        status.append(secondClickButton({
          className: 'btn sm', label: t.memoryApply, again: t.confirmAgain, focusKey: 'memory-apply-status',
          run: () => setStatus(memory, chosen, 'status'),
        }), ...chosen !== 'archived' && memory.supersededBy != null
          ? [node('p', 'mcp-edit-note', fill(t.memoryMergedNote, { id: memory.supersededBy }))] : [],
        ...NOTES[chosen as Status].map((key) => node('p', 'mcp-edit-note', t[key])));
      }
      const archive = memory.status === 'archived' ? null : secondClickButton({
        className: 'btn sm', label: t.memoryArchive, again: t.confirmAgain, focusKey: 'memory-archive',
        run: () => setStatus(memory, 'archived', 'actions'),
      });
      const category = categoryCell(memory);
      const content = textParts(memory);
      const note = reason(memory.id);
      const beside = (from: From): HTMLElement[] => note && failed!.at === from ? [note] : [];
      category.append(...beside('category'));
      status.append(...beside('status'));
      return {
        category,
        status,
        // Directly under Save, before the note about what saving does.
        content: { box: content.box, below: [...content.below.slice(0, 1), ...beside('content'), ...content.below.slice(1)] },
        actions: [
          ...beside('actions'),
          ...archive ? [archive] : [],
          button('btn sm danger', t.memoryDelete, 'memory-delete', () => void remove(memory)),
          ...archive ? [node('p', 'mcp-edit-note', t.memoryArchiveNote)] : [],
        ],
      };
    },
    /** A panel opens: what was picked in another one is not for it. */
    opening: (): void => {
      picked = pickedCategory = null;
    },
    /** The panel closed, so what was picked in it is given up. A text that is not saved stays. */
    closed: (): void => {
      picked = pickedCategory = editingText = null;
      if (failed?.id !== null) failed = null;
    },
    /** A filter changed: the selection does not carry over. Why a write was not made stays. */
    filtered: (): void => {
      selected.clear();
      picked = pickedCategory = editingText = null;
    },
    /** The user left. */
    reset: (): void => {
      selected.clear();
      picked = pickedCategory = editingText = null;
      failed = null;
      hidden = [];
    },
  };
};
export type MemoryEditing = ReturnType<typeof createMemoryEditing>;
