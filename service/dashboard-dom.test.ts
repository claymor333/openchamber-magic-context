// What a redraw keeps of the control that has the focus.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { replaceKeepingFocus } from '../dashboard/dom.js';
import { FakeElement, installFakeDocument } from './fake-dom.js';

type Field = FakeElement & { selectionStart: number | null; selectionEnd: number | null; selectionDirection: string | null; scrollTop: number; scrollLeft: number };

/** A field as a browser has it: a redraw makes a new one with the caret at the end and no scroll. */
const field = (over: Partial<Field> = {}): Field => {
  const made = new FakeElement('textarea') as Field;
  made.setAttribute('data-focus', 'box');
  Object.assign(made, {
    selectionStart: 99, selectionEnd: 99, selectionDirection: 'forward', scrollTop: 0, scrollLeft: 0,
    setSelectionRange(start: number, end: number, direction: string) {
      if (this.selectionStart === null) throw new Error('This kind of field has no selection.');
      Object.assign(this, { selectionStart: start, selectionEnd: end, selectionDirection: direction });
    },
  }, over);
  return made;
};

const redraw = (before: Field, after: Field): Field => {
  installFakeDocument();
  const container = new FakeElement('div');
  container.append(before);
  before.focus();
  replaceKeepingFocus(container as unknown as HTMLElement, after as unknown as HTMLElement);
  assert.equal((document as unknown as { activeElement: unknown }).activeElement, after);
  return after;
};

describe('a redraw of the focused control', () => {
  test('keeps the selection with its direction, and the scroll position', () => {
    const after = redraw(field({ selectionStart: 20, selectionEnd: 27, selectionDirection: 'backward', scrollTop: 60, scrollLeft: 5 }), field());
    assert.deepEqual([after.selectionStart, after.selectionEnd, after.selectionDirection, after.scrollTop, after.scrollLeft], [20, 27, 'backward', 60, 5]);
  });

  test('sets no selection on a control that has none, as a checkbox or a button', () => {
    const none = { selectionStart: null, selectionEnd: null, selectionDirection: null };
    assert.doesNotThrow(() => redraw(field(none), field(none)));
    const button = new FakeElement('button') as Field;
    button.setAttribute('data-focus', 'box');
    assert.doesNotThrow(() => redraw(button, field()));
  });
});
