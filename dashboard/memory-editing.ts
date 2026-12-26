// Changing memories from the Memories tab: the selection with its bar, and the controls of the panel,
// as in the dashboard's MemoryBrowser.tsx and MemoryDetail.tsx. All of it is shown only while editing
// is allowed, and each change is confirmed.
import type { MemoryRecord } from '../dashboard-records-shared.js';
import { confirmDialog, secondClickButton } from './confirm.js';
import { copy } from './copy.js';
import { append, button, fill, node } from './dom.js';
import { writeMessage, type WriteResult } from './editing.js';
import type { Page } from './view.js';

/** The most memories that the service changes at once. */
const MOST = 200;
const STATUSES = ['active', 'permanent', 'archived'] as const;
type Status = (typeof STATUSES)[number];

const CATEGORIES = [
  ['PROJECT_RULES', 'categoryProjectRules'], ['ARCHITECTURE', 'categoryArchitecture'], ['CONSTRAINTS', 'categoryConstraints'],
  ['CONFIG_VALUES', 'categoryConfigValues'], ['NAMING', 'categoryNaming'],
] as const;

/** A text that is not saved yet, with the version of the memory that the edit began with. */
type Draft = { version: string; text: string };

const NOTES = {
  active: ['memoryStatusNoteActive', 'memorySessionsRebuild'],
  permanent: ['memoryStatusNotePermanent', 'memorySessionsRebuild'],
  archived: ['memoryStatusNoteArchived', 'memorySessionsSmall'],
} as const;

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

export const createMemoryEditing = (page: Page, { reload, done }: {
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
  const draftKey = (id: number): string => `memory:${id}`;
  const draftOf = (id: number): Draft | null => {
    const text = page.drafts.get(draftKey(id));
    return text === undefined ? null : JSON.parse(text) as Draft;
  };
  /** Why the last write was not made. `id` is the memory of the panel that sent it, or null. */
  let failed: { id: number | null; result: WriteResult } | null = null;
  let sending = false;

  /** `id` and `version` are those of the panel that sends it; `then` runs when it is done. */
  const write = async (name: string, body: object, id: number | null, then: () => void): Promise<void> => {
    if (sending) return;
    sending = true;
    failed = null;
    page.render();
    const result = await page.editing.write(name, body);
    sending = false;
    if (result.kind !== 'done') failed = { id, result };
    else then();
    // Also after a refusal: what is on screen is older than what made the service refuse.
    reload();
    page.render();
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
    const [title, lines, confirm] = status === 'archived'
      ? [t.memoryArchiveTitle, [t.memoryArchiveText, t.memorySessionsSmall], t.memoryArchive]
      : status === 'active'
        ? [t.memoryRestoreTitle, [t.memoryRestoreText, ...permanent ? [fill(t.memoryRestorePermanent, { count: permanent })] : [], t.memorySessionsRebuild], t.memoryRestore]
        : [t.memoryPermanentTitle, [t.memoryPermanentText, t.memorySessionsRebuild], t.memoryMakePermanent];
    if (!await confirmDialog({ title: fill(title, { count }), lines, confirm, cancel: t.dialogCancel })) return;
    await write('memory-status', { status, entries }, null, () => selected.clear());
  };

  const setStatus = (memory: MemoryRecord, status: string): Promise<void> =>
    write('memory-status', { status, entries: [named(memory)] }, memory.id, () => {
      picked = null;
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
        void write('memory-category', { ...named(memory), category: chosen }, memory.id, () => {
          pickedCategory = null;
          done(memory.id, memory.version!, { category: chosen });
        });
      }), node('p', 'mcp-edit-note', t.memorySessionsRebuild));
    }
    return cell;
  };

  const textParts = (memory: MemoryRecord): PanelEditing['content'] => {
    const t = copy[page.locale()];
    const draft = draftOf(memory.id);
    if (!draft && editingText !== memory.id) {
      return {
        box: null,
        below: [memory.textHidden ? node('p', 'mcp-edit-note', t.memoryTextHidden) : button('btn sm', t.memoryEditContent, 'memory-edit', () => {
          editingText = memory.id;
          page.render();
          document.querySelector?.<HTMLElement>('[data-focus="memory-content"]')?.focus();
        })],
      };
    }
    const box = node('textarea', 'mcp-editor') as HTMLTextAreaElement;
    box.setAttribute('data-focus', 'memory-content');
    box.setAttribute('aria-label', t.memoryEditContent);
    box.value = draft?.text ?? memory.content;
    /** Nothing to save: the text is the old one, or empty. */
    const off = (): boolean => sending || !draftOf(memory.id)?.text.trim();
    const save = button('btn sm primary', t.memorySave, 'memory-save', () => {
      const typed = draftOf(memory.id);
      if (!typed || off()) return;
      void write('memory-content', { id: memory.id, version: typed.version, content: typed.text }, memory.id, () => {
        page.drafts.clear(draftKey(memory.id));
        editingText = null;
        done(memory.id, typed.version, { content: typed.text.trim() });
      });
    });
    save.setAttribute('aria-disabled', String(off()));
    // The panel is not drawn again while the user types, so the button follows here.
    box.addEventListener('input', () => {
      if (box.value === memory.content) page.drafts.clear(draftKey(memory.id));
      else page.drafts.set(draftKey(memory.id), JSON.stringify({ version: draftOf(memory.id)?.version ?? memory.version!, text: box.value }));
      save.setAttribute('aria-disabled', String(off()));
    });
    const cancel = button('btn sm', t.dialogCancel, 'memory-edit-cancel', () => {
      page.drafts.clear(draftKey(memory.id));
      editingText = null;
      failed = null;
      page.render();
    });
    return { box, below: [append(node('div', 'mcp-edit'), save, cancel), node('p', 'mcp-edit-note', `${t.memorySaveNote} ${t.memorySessionsSmall}`)] };
  };

  const remove = async (memory: MemoryRecord): Promise<void> => {
    const t = copy[page.locale()];
    // As the user saw it when the button was pressed: a later change is refused.
    const entry = named(memory);
    const ask = { title: fill(t.memoryDeleteTitle, { id: memory.id }), lines: [t.memoryDeleteText, t.memorySessionsSmall], confirm: t.memoryDelete, cancel: t.dialogCancel };
    if (!await confirmDialog(ask)) return;
    await write('memory-delete', entry, memory.id, () => {
      // A text that was not saved has no memory to go to.
      page.drafts.clear(draftKey(memory.id));
      done(memory.id, entry.version);
    });
  };

  return {
    /** Null while editing is not allowed: the list then has no checkboxes. */
    selecting: (): Selecting | null => page.editing.allowed() ? selecting : null,
    /**
     * The bar over the list while something is selected. `visible` are the memories of the open
     * categories, `loaded` all that are held, and `settled` says that no list is being read.
     */
    bar: (visible: MemoryRecord[], loaded: Map<number, MemoryRecord>, settled: boolean): HTMLElement | null => {
      if (!page.editing.allowed()) selected.clear();
      // A memory that left the lists is no longer selected.
      else if (settled) for (const id of selected) if (!loaded.has(id)) selected.delete(id);
      if (!selected.size) return null;
      const t = copy[page.locale()];
      const memories = [...selected].flatMap((id) => loaded.get(id) ?? []);
      const ids = visible.map((memory) => memory.id);
      const tooMany = selected.size > MOST;
      const count = node('span', 'bulk-action-count', fill(t.memorySelected, { count: selected.size }));
      if (ids.some((id) => !selected.has(id))) {
        count.append(button('bulk-action-link', fill(t.memorySelectVisible, { count: ids.length }), 'memory-select-visible', () => selecting.toggleAll(ids)));
      }
      const action = (text: string, focusKey: string, status: Status): HTMLElement => {
        const off = !settled || tooMany || sending;
        const element = button('btn sm', text, focusKey, () => { if (!off) void bulk(status, memories); });
        element.setAttribute('aria-disabled', String(off));
        return element;
      };
      return append(node('div', 'bulk-action-bar'),
        append(node('div', 'bulk-action-left'), checkbox(ids, selecting, t.memorySelectAll, 'memory-select-all'), count),
        append(node('div', 'bulk-action-right'),
          action(t.memoryArchive, 'memory-bulk-archive', 'archived'),
          action(t.memoryRestore, 'memory-bulk-restore', 'active'),
          action(t.memoryMakePermanent, 'memory-bulk-permanent', 'permanent'),
          button('btn sm ghost', t.memoryClear, 'memory-bulk-clear', () => {
            selected.clear();
            failed = null;
            page.render();
          })),
        tooMany ? node('p', 'mcp-note', t.memoryBulkLimit) : null);
    },
    /** Why a write was not made, for the panel of memory `id`, or for the list when `id` is null. */
    message: (open: number | null): HTMLElement | null => {
      if (!failed || (open === null ? false : failed.id !== open)) return null;
      const element = node('p', 'mcp-note mcp-write-message', writeMessage(failed.result, page.locale())!);
      element.setAttribute('role', 'alert');
      return element;
    },
    /** What the panel has to be drawn again for. */
    state: () => [page.editing.allowed(), picked, pickedCategory, editingText, failed, sending],
    panel: (memory: MemoryRecord): PanelEditing | undefined => {
      // No version: the memory was just saved and no list holds it anew, so there is nothing to check against.
      if (!page.editing.allowed() || !memory.version) return undefined;
      const t = copy[page.locale()];
      const chosen = picked ?? memory.status;
      const offered: string[] = STATUSES.includes(memory.status as Status) ? [...STATUSES] : [memory.status, ...STATUSES];
      const status = append(node('div', 'mcp-edit'),
        menu('memory-pick-status', t.memoryStatus, offered.map((value) => [value, value]), chosen, (value) => { picked = value; }));
      if (chosen !== memory.status) {
        status.append(secondClickButton({
          className: 'btn sm', label: t.memoryApply, again: t.confirmAgain, focusKey: 'memory-apply-status',
          run: () => setStatus(memory, chosen),
        }), ...NOTES[chosen as Status].map((key) => node('p', 'mcp-edit-note', t[key])));
      }
      const archive = memory.status === 'archived' ? null : secondClickButton({
        className: 'btn sm', label: t.memoryArchive, again: t.confirmAgain, focusKey: 'memory-archive',
        run: () => setStatus(memory, 'archived'),
      });
      return {
        category: categoryCell(memory),
        status,
        content: textParts(memory),
        actions: [
          ...archive ? [archive] : [],
          button('btn sm danger', t.memoryDelete, 'memory-delete', () => void remove(memory)),
          ...archive ? [node('p', 'mcp-edit-note', t.memoryArchiveNote)] : [],
        ],
      };
    },
    /** The panel closed, so what was picked in it is given up. A text that is not saved stays. */
    closed: (): void => {
      picked = pickedCategory = editingText = null;
      if (failed?.id !== null) failed = null;
    },
    /** A filter changed or the user left: the selection does not carry over. */
    reset: (): void => {
      selected.clear();
      picked = pickedCategory = editingText = null;
      failed = null;
    },
  };
};
export type MemoryEditing = ReturnType<typeof createMemoryEditing>;
