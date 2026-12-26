// The line under the Config view that says that old values are kept, with the button that removes
// them. It is there only when something is kept, also while editing is off.
import { confirmDialog } from './confirm.js';
import { copy } from './copy.js';
import { append, button, fill, node, replaceKeepingFocus, useStyles } from './dom.js';
import { writeMessage } from './editing.js';
import { editingStyles } from './styles-editing.js';
import type { Page } from './view.js';

export const createRecoveryCopies = (page: Page) => {
  const element = node('div');
  let drawn = '';
  let busy = false;
  let message: string | null = null;
  // The delete button goes away with the copies, so this line says that it worked and takes the focus.
  let done = false;
  let visit = 0;
  // The read that still counts the copies of before a delete that worked.
  let deleted: unknown = null;
  const status = node('p', 'mc-copies-done');
  status.setAttribute('role', 'status');
  status.setAttribute('tabindex', '-1');
  status.setAttribute('data-focus', 'recovery-done');
  // What went wrong, or that nobody knows. It also stands alone, when nothing is kept any more.
  const alert = node('p', 'mc-copies-failed');
  alert.setAttribute('role', 'alert');
  alert.setAttribute('tabindex', '-1');
  alert.setAttribute('data-focus', 'recovery-failed');

  const onButtonOrNowhere = (): boolean => !document.activeElement || document.activeElement === document.body
    || document.activeElement.getAttribute('data-focus') === 'recovery-clear';

  const clear = async (): Promise<void> => {
    if (busy) return;
    busy = true;
    const left = visit;
    const t = copy[page.locale()];
    if (await confirmDialog({ title: t.clearCopiesTitle, lines: [t.clearCopiesText], confirm: t.clearCopiesConfirm, cancel: t.dialogCancel })) {
      done = false;
      const result = await page.editing.write('recovery-clear', {});
      message = left === visit ? writeMessage(result, page.locale()) : null;
      done = result.kind === 'done' && left === visit;
      // `write` has started the next read, so what is here now is the old count.
      if (result.kind === 'done') deleted = state.data;
      page.render();
      // A field that the user went to in the meantime keeps the focus. The read of the new count may
      // have taken the button away before the answer was here.
      const line = done ? status : message && !element.querySelector('[data-focus="recovery-clear"]') ? alert : null;
      if (onButtonOrNowhere()) line?.focus({ preventScroll: true });
    }
    busy = false;
  };

  const state = page.editing.state;

  return {
    element,
    resource: state,
    /** The result of a delete is for the visit that asked for it. */
    leave: (): void => {
      visit += 1;
      done = false;
      message = null;
    },
    render: (): void => {
      const kept = state.data && state.data !== deleted ? state.data.copies : 0;
      const signature = JSON.stringify([page.locale(), kept, message, done]);
      if (signature === drawn) return;
      drawn = signature;
      const t = copy[page.locale()];
      status.textContent = done ? t.copiesDeleted : '';
      alert.textContent = message ?? '';
      const result = done ? [status] : [];
      const failed = message ? [alert] : [];
      const shown = kept !== 0 || done || !!message;
      if (shown) useStyles(editingStyles);
      element.className = shown ? 'mc-copies' : '';
      if (kept === 0) {
        // The button goes away here, so the focus it held goes to the line that says what happened.
        const held = document.activeElement?.getAttribute('data-focus') === 'recovery-clear';
        replaceKeepingFocus(element, ...failed, ...result);
        if (held) failed[0]?.focus({ preventScroll: true });
        return;
      }
      const note = node('span', '', kept === null ? t.copiesKeptUnknown : fill(t.copiesKept, { count: kept }));
      replaceKeepingFocus(element, append(node('div', 'mc-copies-row'), note,
        button('btn sm', t.clearCopies, 'recovery-clear', () => { void clear(); }), ...failed), ...result);
    },
  };
};
