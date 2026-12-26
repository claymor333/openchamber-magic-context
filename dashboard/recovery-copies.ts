// The line under the Config view that says that old values are kept, with the button that removes
// them. It is there only when something is kept, also while editing is off.
import type { EditingDto } from '../dashboard-editing-shared.js';
import { confirmDialog } from './confirm.js';
import { copy } from './copy.js';
import { append, button, fill, node, replaceKeepingFocus, useStyles } from './dom.js';
import { writeMessage } from './editing.js';
import type { Resource } from './resource.js';
import { editingStyles } from './styles-editing.js';
import type { Page } from './view.js';

export const createRecoveryCopies = (page: Page) => {
  const element = node('div');
  let drawn = '';
  let busy = false;
  let message: string | null = null;

  const clear = async (): Promise<void> => {
    if (busy) return;
    busy = true;
    const t = copy[page.locale()];
    if (await confirmDialog({ title: t.clearCopiesTitle, lines: [t.clearCopiesText], confirm: t.clearCopiesConfirm, cancel: t.dialogCancel })) {
      message = writeMessage(await page.editing.write('recovery-clear', {}), page.locale());
      page.render();
    }
    busy = false;
  };

  const state = page.editing.state;
  /** A read that fails here does not mark the view as old: the view itself was read. */
  const resource: Resource<EditingDto> = {
    get data() { return state.data; },
    get readAt() { return state.readAt; },
    failure: null,
    loading: false,
    reload: () => state.reload(),
    reset: () => state.reset(),
  };

  return {
    element,
    resource,
    render: (): void => {
      const kept = state.data ? state.data.copies : 0;
      const signature = JSON.stringify([page.locale(), kept, message]);
      if (signature === drawn) return;
      drawn = signature;
      const t = copy[page.locale()];
      if (kept === 0) {
        element.className = '';
        replaceKeepingFocus(element);
        return;
      }
      useStyles(editingStyles);
      element.className = 'mc-copies';
      const note = node('span', '', kept === null ? t.copiesKeptUnknown : fill(t.copiesKept, { count: kept }));
      const alert = message ? node('span', 'mc-copies-failed', message) : null;
      alert?.setAttribute('role', 'alert');
      replaceKeepingFocus(element, append(node('div', 'mc-copies-row'), note,
        button('mc-button', t.clearCopies, 'recovery-clear', () => { void clear(); }), alert));
    },
  };
};
