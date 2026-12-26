// The page's own confirmations. A sandboxed guest frame has no window.confirm.
import { append, button, node, useStyles } from './dom.js';
import { editingStyles } from './styles-editing.js';

export type Ask = {
  /** Names the action and how much it takes. */
  title: string;
  lines: string[];
  confirm: string;
  cancel: string;
};

let shown: HTMLElement | null = null;

/** True only for the confirm button. A second dialog is not opened while one is up. */
export const confirmDialog = ({ title, lines, confirm, cancel }: Ask): Promise<boolean> => {
  if (shown && document.body.contains(shown)) return Promise.resolve(false);
  useStyles(editingStyles);
  const opener = document.activeElement as HTMLElement | null;
  const openerKey = opener?.getAttribute?.('data-focus');

  return new Promise((resolve) => {
    const finish = (answer: boolean): void => {
      document.removeEventListener('keydown', onKey, true);
      back.remove();
      shown = null;
      // A redraw may have put another button in the place of the one that opened the dialog.
      const again = openerKey ? document.body.querySelector<HTMLElement>(`[data-focus="${CSS.escape(openerKey)}"]`) : null;
      (again ?? opener)?.focus?.({ preventScroll: true });
      resolve(answer);
    };
    const no = button('mc-button', cancel, 'confirm-no', () => finish(false));
    const yes = button('mc-button mc-danger', confirm, 'confirm-yes', () => finish(true));
    const onKey = (event: KeyboardEvent): void => {
      // Escape must not also close what is under the dialog.
      if (event.key === 'Escape') {
        event.stopPropagation?.();
        finish(false);
      } else if (event.key === 'Tab') {
        event.preventDefault();
        (document.activeElement === no ? yes : no).focus();
      }
    };

    const heading = node('h2', 'mc-dialog-title', title);
    heading.setAttribute('id', 'mc-dialog-title');
    const dialog = append(node('div', 'mc-dialog'), heading, ...lines.map((line) => node('p', '', line)),
      append(node('div', 'mc-dialog-actions'), no, yes));
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'mc-dialog-title');
    const back = append(node('div', 'mc-dialog-back'), dialog);
    back.addEventListener('click', (event) => { if (event.target === back) finish(false); });

    document.addEventListener('keydown', onKey, true);
    document.body.append(back);
    shown = back;
    no.focus();
  });
};

const REMEMBER_MS = 3_000;

/** For a change that is small or easy to take back: the first click asks, a second within 3 seconds acts. */
export const secondClickButton = ({ className, label, again, focusKey, run }: {
  className: string;
  label: string;
  again: string;
  focusKey: string;
  run: () => unknown;
}): HTMLElement => {
  let armed: ReturnType<typeof setTimeout> | null = null;
  let busy = false;
  const disarm = (): void => {
    if (armed) clearTimeout(armed);
    armed = null;
    element.textContent = label;
  };
  const element = button(className, label, focusKey, () => {
    if (busy) return;
    if (!armed) {
      element.textContent = again;
      armed = setTimeout(disarm, REMEMBER_MS);
      return;
    }
    disarm();
    busy = true;
    element.setAttribute('aria-disabled', 'true');
    const done = (): void => {
      busy = false;
      element.removeAttribute('aria-disabled');
    };
    void new Promise((resolve) => resolve(run())).then(done, done);
  });
  return element;
};
