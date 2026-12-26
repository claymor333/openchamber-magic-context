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
  /** Takes the place of the status in the table of fields. */
  status: HTMLElement;
  /** Under the memory: what can be done with all of it. */
  actions: HTMLElement[];
};

export const createMemoryEditing = (page: Page, { reload, done }: {
  /** Reads again what a write may have changed. */
  reload: () => void;
  /** A change of this memory is made, so its panel closes, as in the dashboard. */
  done: (id: number) => void;
}) => {
  const selected = new Set<number>();
  /** The status that was picked in the panel and is not applied yet. */
  let picked: string | null = null;
  /** Why the last write was not made. `id` is the memory of the panel that sent it, or null. */
  let failed: { id: number | null; result: WriteResult } | null = null;
  let sending = false;

  const write = async (name: string, body: object, id: number | null): Promise<void> => {
    if (sending) return;
    sending = true;
    failed = null;
    page.render();
    const result = await page.editing.write(name, body);
    sending = false;
    if (result.kind !== 'done') failed = { id, result };
    else if (id === null) selected.clear();
    else {
      picked = null;
      done(id);
    }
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
    await write('memory-status', { status, entries }, null);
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
    state: () => [page.editing.allowed(), picked, failed, sending],
    panel: (memory: MemoryRecord): PanelEditing | undefined => {
      if (!page.editing.allowed()) return undefined;
      const t = copy[page.locale()];
      const select = node('select', 'mcp-select') as HTMLSelectElement;
      select.setAttribute('data-focus', 'memory-pick-status');
      select.setAttribute('aria-label', t.memoryStatus);
      const offered: string[] = STATUSES.includes(memory.status as Status) ? [...STATUSES] : [memory.status, ...STATUSES];
      select.append(...offered.map((value) => {
        const option = node('option', '', value) as HTMLOptionElement;
        option.value = value;
        return option;
      }));
      const chosen = picked ?? memory.status;
      select.value = chosen;
      select.addEventListener('change', () => {
        picked = select.value;
        failed = null;
        page.render();
      });
      const status = append(node('div', 'mcp-edit'), select);
      if (chosen !== memory.status) {
        status.append(secondClickButton({
          className: 'btn sm', label: t.memoryApply, again: t.confirmAgain, focusKey: 'memory-apply-status',
          run: () => write('memory-status', { status: chosen, entries: [named(memory)] }, memory.id),
        }), ...NOTES[chosen as Status].map((key) => node('p', 'mcp-edit-note', t[key])));
      }
      return {
        status,
        actions: memory.status === 'archived' ? [] : [
          secondClickButton({
            className: 'btn sm', label: t.memoryArchive, again: t.confirmAgain, focusKey: 'memory-archive',
            run: () => write('memory-status', { status: 'archived', entries: [named(memory)] }, memory.id),
          }),
          node('p', 'mcp-edit-note', t.memoryArchiveNote),
        ],
      };
    },
    /** The panel closed, so what was picked in it is given up. */
    closed: (): void => {
      picked = null;
      if (failed?.id !== null) failed = null;
    },
    /** A filter changed or the user left: the selection does not carry over. */
    reset: (): void => {
      selected.clear();
      picked = null;
      failed = null;
    },
  };
};
export type MemoryEditing = ReturnType<typeof createMemoryEditing>;
