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
  const status = node('p', 'mc-copies-done');
  status.setAttribute('role', 'status');
  status.setAttribute('tabindex', '-1');
  status.setAttribute('data-focus', 'recovery-done');

  const clear = async (): Promise<void> => {
    if (busy) return;
    busy = true;
    const left = visit;
    const t = copy[page.locale()];
    if (await confirmDialog({ title: t.clearCopiesTitle, lines: [t.clearCopiesText], confirm: t.clearCopiesConfirm, cancel: t.dialogCancel })) {
      done = false;
      const result = await page.editing.write('recovery-clear', {});
      message = writeMessage(result, page.locale());
      done = result.kind === 'done' && left === visit;
      page.render();
      if (done) status.focus({ preventScroll: true });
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
    },
    render: (): void => {
      const kept = state.data ? state.data.copies : 0;
      const signature = JSON.stringify([page.locale(), kept, message, done]);
      if (signature === drawn) return;
      drawn = signature;
      const t = copy[page.locale()];
      status.textContent = done ? t.copiesDeleted : '';
      if (kept === 0) {
        element.className = done ? 'mc-copies' : '';
        if (done) useStyles(editingStyles);
        replaceKeepingFocus(element, ...done ? [status] : []);
        return;
      }
      useStyles(editingStyles);
      element.className = 'mc-copies';
      const note = node('span', '', kept === null ? t.copiesKeptUnknown : fill(t.copiesKept, { count: kept }));
      const alert = message ? node('span', 'mc-copies-failed', message) : null;
      alert?.setAttribute('role', 'alert');
      replaceKeepingFocus(element, append(node('div', 'mc-copies-row'), note,
        button('btn sm', t.clearCopies, 'recovery-clear', () => { void clear(); }), alert), ...done ? [status] : []);
    },
  };
};
