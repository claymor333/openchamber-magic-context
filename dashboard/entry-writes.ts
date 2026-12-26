// The edit controls of one entry, for User Directives and the notes of a session: the open text of an
// edit, the two confirmations, and the message of a write that did not happen.
import type { Locale } from '../command-view.js';
import { confirmDialog, secondClickButton } from './confirm.js';
import { copy } from './copy.js';
import { append, button, node } from './dom.js';
import { writeMessage, type WriteResult } from './editing.js';
import type { Page } from './view.js';

/** `version` is the one of the entry when the edit started. `text` is what the field holds. */
type Open = { version: string; original: string; text: string; field: HTMLTextAreaElement | null };
/** `empty`: the field was empty, so nothing was sent. */
type Outcome = WriteResult | 'empty';
type State = { open: Map<string, Open>; outcomes: Map<string, Outcome>; busy: Set<string> };

// Kept for the life of the page, so that an open text is there again when its view is.
const states = new WeakMap<Page, State>();
const stateOf = (page: Page): State => {
  let state = states.get(page);
  if (!state) states.set(page, state = { open: new Map(), outcomes: new Map(), busy: new Set() });
  return state;
};

/** How long `secondClickButton` waits for the second click. */
const ARMED_MS = 3_000;

/** The styles of the controls below `scope`. The buttons themselves are those of the view. */
export const entryWriteStyles = (scope: string): string => `
${scope} .card-actions, ${scope} .mc-write-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 8px; }
${scope} .btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
${scope} .btn.danger { background: #dc2626; border-color: var(--red); color: #fff; }
:root[data-theme="light"] ${scope} .btn.danger { background: #991b1b; }
${scope} .mc-note-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-top: 6px; }
${scope} .mc-note-foot > * { margin-top: 0; }
${scope} .mc-note-foot .card-actions { margin-left: auto; }
${scope} .btn.mc-note-delete { color: var(--red); }
${scope} .btn[aria-disabled="true"] { opacity: 0.5; cursor: default; }
${scope} .code-editor { display: block; width: 100%; min-height: 80px; margin: 4px 0 8px; padding: 12px; background: var(--bg-base); border: 1px solid var(--border-control); border-radius: var(--radius-md); font-family: var(--mono-font); font-size: 12px; line-height: 1.6; color: var(--text-primary); resize: vertical; }
${scope} .mc-hint { flex-basis: 100%; font-size: 11px; color: var(--text-secondary); overflow-wrap: anywhere; }
${scope} .mc-hint:empty { display: none; }
${scope} .mc-stored { margin: 4px 0; padding: 6px 8px; border-left: 3px solid var(--amber); white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; }
${scope} .mc-write-message { flex-basis: 100%; margin-top: 6px; font-size: 12px; color: var(--red); overflow-wrap: anywhere; }
${scope} .mc-orphan { margin-bottom: 12px; }
`;

export type EditorLabels = { field: string; save: string; empty: string; stored: string; gone: string; effect: string };

export type EntryWrites = ReturnType<typeof createEntryWrites>;

const control = (key: string): HTMLElement | null => document.body.querySelector<HTMLElement>(`[data-focus="${CSS.escape(key)}"]`);

/**
 * Where the focus is, for after a write that takes its entry off the list. The result puts it on the
 * next control of the view that is still there, or on the one before at the end of the list.
 */
const focusHolder = (): (() => void) => {
  const focused = (document.activeElement as HTMLElement | null)?.getAttribute?.('data-focus');
  if (!focused) return () => undefined;
  const view = document.body.querySelector<HTMLElement>('.mc-view') ?? document.body;
  const order = Array.from(view.querySelectorAll<HTMLElement>('[data-focus]'), (element) => element.getAttribute('data-focus')!);
  const at = order.indexOf(focused);
  return () => {
    const active = document.activeElement;
    // The control is still there, or the user has gone to another one.
    if (at < 0 || control(focused) || (active && active !== document.body && document.body.contains(active))) return;
    const next = [...order.slice(at + 1), ...order.slice(0, at).reverse()].find(control);
    if (next) control(next)!.focus({ preventScroll: true });
  };
};

/** `reread` reads again what the view shows, after every write. */
export const createEntryWrites = (page: Page, reread: () => Promise<unknown>) => {
  const state = stateOf(page);
  const t = () => copy[page.locale()];

  const close = (key: string): void => {
    state.open.delete(key);
    state.outcomes.delete(key);
    page.drafts.clear(key);
  };

  /** Closes the field of an entry and draws. Focus that was in the field goes to its Edit button. */
  const closeEditor = (key: string): void => {
    const focused = (document.activeElement as HTMLElement | null)?.getAttribute?.('data-focus');
    const inside = [`text:${key}`, `save:${key}`, `cancel:${key}`].includes(focused ?? '');
    close(key);
    page.render();
    if (inside) control(`edit:${key}`)?.focus({ preventScroll: true });
  };

  /** Sends one write for an entry. A second click while it runs sends nothing. */
  const send = async (key: string, name: string, body: object): Promise<void> => {
    if (state.busy.has(key)) return;
    const restoreFocus = focusHolder();
    state.busy.add(key);
    state.outcomes.delete(key);
    page.render();
    const result = await page.editing.write(name, body);
    // The entry stays as it is on screen until it was read again.
    await reread();
    state.busy.delete(key);
    if (result.kind === 'done') {
      closeEditor(key);
      return restoreFocus();
    }
    state.outcomes.set(key, result);
    page.render();
  };

  const messageText = (key: string, empty: string, locale: Locale): string | null => {
    const outcome = state.outcomes.get(key);
    if (!outcome) return null;
    return outcome === 'empty' ? empty : writeMessage(outcome, locale);
  };

  const alert = (text: string | null): HTMLElement | null => {
    if (!text) return null;
    const element = node('p', 'mc-write-message', text);
    element.setAttribute('role', 'alert');
    return element;
  };

  const markBusy = (key: string, element: HTMLElement): HTMLElement => {
    if (state.busy.has(key)) element.setAttribute('aria-disabled', 'true');
    return element;
  };

  return {
    busy: (key: string): boolean => state.busy.has(key),
    /** For a view that is left: a changed text stays; an unchanged one and a message do not. */
    leave: (prefix: string): void => {
      for (const [key, open] of [...state.open]) if (key.startsWith(prefix) && !state.busy.has(key) && open.text === open.original) close(key);
      for (const key of [...state.outcomes.keys()]) if (key.startsWith(prefix) && !state.open.has(key)) state.outcomes.delete(key);
    },
    isOpen: (key: string): boolean => state.open.has(key),
    /** Whether a text of this kind was typed and not saved. */
    unsaved: (prefix: string): boolean => [...state.open].some(([key, open]) => key.startsWith(prefix) && open.text !== open.original),
    /** Gives up the open texts of this kind, except one whose write runs. */
    discard: (prefix: string): void => {
      for (const key of [...state.open.keys()]) if (key.startsWith(prefix) && !state.busy.has(key)) close(key);
    },
    /** Whether the entry holds typed text or says why a write did not happen. */
    holds: (key: string): boolean => state.open.has(key) || state.outcomes.has(key),
    /** Why the last write of an entry did not happen. */
    message: (key: string): HTMLElement | null => alert(messageText(key, '', page.locale())),
    /** The message of an entry that is gone, which only the user can remove. */
    closable: (key: string): HTMLElement[] => {
      const shown = alert(messageText(key, '', page.locale()));
      return shown ? [shown, button('btn sm', t().memoryClose, `close:${key}`, () => {
        state.outcomes.delete(key);
        page.render();
      })] : [];
    },
    /** The keys with an open text or a message whose entry is not in `listed`. */
    orphans: (prefix: string, listed: ReadonlySet<string>): string[] =>
      [...new Set([...state.open.keys(), ...state.outcomes.keys()])].filter((key) => key.startsWith(prefix) && !listed.has(key)),

    edit: (key: string, version: string, text: string): void => {
      state.outcomes.delete(key);
      state.open.set(key, { version, original: text, text, field: null });
      page.render();
      state.open.get(key)?.field?.focus();
    },

    /**
     * The field of an open text with its buttons. `entry` is what the entry is now, or null when it
     * is no longer listed. `save` sends the text; the version is the one of what is on screen.
     */
    editor: (key: string, entry: { version: string; content: string } | null, labels: EditorLabels, save: (text: string, version: string) => { name: string; body: object } | null): { field: HTMLElement[]; actions: HTMLElement } => {
      const open = state.open.get(key)!;
      if (!open.field) {
        const field = document.createElement('textarea');
        field.className = 'code-editor';
        field.value = open.text;
        field.setAttribute('data-focus', `text:${key}`);
        field.addEventListener('input', () => {
          open.text = field.value;
          if (open.text === open.original) page.drafts.clear(key);
          else page.drafts.set(key, open.text);
        });
        open.field = field;
      }
      open.field.setAttribute('aria-label', labels.field);
      // What is typed while a save runs would be dropped when the save closes the field.
      open.field.readOnly = state.busy.has(key);
      const changed = entry !== null && entry.version !== open.version && !state.busy.has(key);
      const field = [
        ...entry ? [] : [node('p', 'mc-hint', labels.gone)],
        ...changed ? [node('p', 'mc-hint', labels.stored), node('div', 'mc-stored', entry.content)] : [],
        open.field,
      ];
      const saveButton = entry && markBusy(key, button('btn primary sm', labels.save, `save:${key}`, () => {
        if (state.busy.has(key)) return;
        const write = save(open.text, entry.version);
        if (!write) {
          state.outcomes.set(key, 'empty');
          return page.render();
        }
        void send(key, write.name, write.body);
      }));
      const cancel = markBusy(key, button('btn sm', t().dialogCancel, `cancel:${key}`, () => {
        if (!state.busy.has(key)) closeEditor(key);
      }));
      const effect = entry ? node('p', 'mc-hint', labels.effect) : null;
      const actions = append(node('div', 'mc-write-actions'), saveButton, cancel, effect, alert(messageText(key, labels.empty, page.locale())));
      return { field, actions };
    },

    /** A second click within 3 seconds acts. The hint says what follows while the first one waits. */
    twice: (key: string, { className, label, focusKey, hint, name, body }: { className: string; label: string; focusKey: string; hint: string; name: string; body: object }): HTMLElement[] => {
      const note = node('p', 'mc-hint');
      note.setAttribute('role', 'status');
      const again = t().confirmAgain;
      const control = secondClickButton({ className, label, again, focusKey, run: () => send(key, name, body) });
      // Runs after the handler of the button, which has changed its text.
      control.addEventListener('click', () => {
        const armed = control.textContent === again;
        note.textContent = armed ? hint : '';
        if (armed) setTimeout(() => { if (control.textContent !== again) note.textContent = ''; }, ARMED_MS);
      });
      return [markBusy(key, control), note];
    },

    /** A dialog names the action and says what follows. */
    ask: (key: string, { className, label, focusKey, title, lines, name, body }: { className: string; label: string; focusKey: string; title: string; lines: string[]; name: string; body: object }): HTMLElement =>
      markBusy(key, button(className, label, focusKey, () => {
        if (state.busy.has(key)) return;
        void confirmDialog({ title, lines, confirm: label, cancel: t().dialogCancel }).then((yes) => { if (yes) void send(key, name, body); });
      })),
  };
};
