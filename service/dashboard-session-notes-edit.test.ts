// The edit controls of the notes of a session, on the fake DOM.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { copy } from '../dashboard/copy.js';
import { detail, openSession, row, type Answers } from './dashboard-session-harness.js';
import { envelope } from './dashboard-view-harness.js';
import type { FakeElement } from './fake-dom.js';

const note = (id: number, over: object = {}) => ({
  id, type: 'session', status: 'active', content: `Note ${id}`, surfaceCondition: null, createdAt: null,
  updatedAt: null, lastCheckedAt: null, readyAt: null, readyReason: null, cut: false, version: `v${id}`, editable: true, ...over,
});

/** `unread` is for a setting that the project cards could not read before the session was opened. */
const open = async ({ editing = true, unread = false } = {}) => {
  let failures = unread ? 1 : 0;
  const state = {
    editing,
    fail: false,
    notes: [note(5), note(6, { cut: true, editable: false })] as object[],
    smart: [note(7, { type: 'smart', status: 'ready', content: 'Watch it', surfaceCondition: 'the release is out' })] as object[],
  };
  const answers: Answers = {
    '/dashboard/editing': () => failures-- > 0 ? null : { ...envelope, editing: state.editing, copies: 0 },
    '/dashboard/sessions/detail': () => detail({ noteCount: state.notes.length, smartNoteCount: state.smart.length }),
    '/dashboard/sessions/notes': (query) => state.fail ? null : ({ ...envelope, offset: 0, hasMore: false, truncated: false, notes: query.smart === '1' ? state.smart : state.notes }),
  };
  const view = await openSession(answers);
  view.asked();
  await view.click('part:notes');
  const body = () => document.body as unknown as FakeElement;
  const dialogText = () => body().find((element) => element.getAttribute('role') === 'dialog')?.text ?? '';
  const answer = async (key: 'confirm-yes' | 'confirm-no') => {
    body().find((element) => element.getAttribute('data-focus') === key)!.emit('click');
    for (let turn = 0; turn < 8; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  };
  const type = (key: string, text: string) => {
    const field = view.byFocus(`text:${key}`)!;
    field.value = text;
    field.emit('input');
  };
  const writes = () => view.posted.map((post) => ({ name: post.path.replace('/dashboard/write/', ''), body: JSON.parse(post.body) }));
  const buttons = () => view.byClass('mcp-part')[0]!.findAll((element) => element.tagName === 'button').map((button) => button.getAttribute('data-focus'));
  return { ...view, state, answer, dialogText, type, writes, buttons };
};

const paths = (asked: Array<{ path: string; query: Record<string, string> }>) => asked.map((ask) => `${ask.path.replace('/dashboard/', '')}${ask.query.smart ? '?smart' : ''}`);

describe('note controls', () => {
  test('keep the focus in an open field that the session moves to its new card', async () => {
    const view = await open();
    await view.click('edit:note:ses_one:5');
    const field = view.byFocus('text:note:ses_one:5')!;
    field.focus();
    view.view.render();
    assert.equal(view.byFocus('text:note:ses_one:5'), field);
    assert.equal(document.activeElement, field);
  });

  test('are not there while editing is off, and the setting is read with the notes', async () => {
    const view = await open({ editing: false, unread: true });
    assert.ok(paths(view.asked()).includes('editing'));
    assert.deepEqual(view.buttons(), []);
    const allowed = await open({ unread: true });
    assert.ok(allowed.buttons().length > 0, 'the read of the notes gives the controls');
  });

  test('stand on each card as in the dashboard', async () => {
    const view = await open();
    assert.deepEqual(view.buttons(), [
      'edit:note:ses_one:5', 'delete:note:ses_one:5',
      'edit:note:ses_one:6', 'delete:note:ses_one:6',
      'dismiss:7', 'delete:note:ses_one:7',
    ]);
    assert.equal(view.byFocus('edit:note:ses_one:6')!.getAttribute('aria-disabled'), 'true', 'a cut text cannot be edited');
    // A phone has no hover, so the reason stands on the page, under that row only.
    assert.equal(view.byClass('mcp-part')[0]!.text.split(copy.en.textNotEditable).length, 2);
    // A screen reader says the reason with the button.
    const why = view.byClass('mc-hint').find((line) => line.textContent === copy.en.textNotEditable)!;
    assert.equal(view.byFocus('edit:note:ses_one:6')!.getAttribute('aria-describedby'), why.getAttribute('id'));
    assert.ok(why.getAttribute('id'));
    await view.click('edit:note:ses_one:6');
    assert.equal(view.byTag('textarea').length, 0);
  });
});

describe('the look of the note controls', () => {
  test('puts them at the end of the line of the number, with a red text for Delete, as in the dashboard', async () => {
    const view = await open();
    for (const key of ['delete:note:ses_one:5', 'delete:note:ses_one:7']) {
      const control = view.byFocus(key)!;
      assert.equal(control.className, 'btn sm mc-note-delete');
      const line = control.parent!.parent!;
      assert.equal(line.className, 'mc-note-foot');
    }
    assert.equal(view.byFocus('delete:note:ses_one:5')!.parent!.parent!.children[0]!.className, 'card-meta');
    assert.ok(view.byFocus('dismiss:7')!.parent!.parent!.children[0]!.className.includes('mcp-note-state'));
  });

  test('adds nothing to a card while editing is off', async () => {
    const view = await open({ editing: false });
    assert.equal(view.byClass('mc-note-foot').length, 0);
  });
});

describe('editing a note', () => {
  test('saves the text as typed with the version of the note, then reads the notes and counts again', async () => {
    const view = await open();
    await view.click('edit:note:ses_one:5');
    assert.equal(view.byFocus('text:note:ses_one:5')!.value, 'Note 5');
    assert.ok(view.text().includes(copy.en.noteEditEffect));
    view.type('note:ses_one:5', ' better\n');
    view.asked();
    await view.click('save:note:ses_one:5');
    assert.deepEqual(view.writes(), [{ name: 'note-edit', body: { id: 5, version: 'v5', content: ' better\n' } }]);
    const asked = paths(view.asked());
    for (const path of ['sessions/notes', 'sessions/notes?smart', 'sessions/detail']) assert.ok(asked.includes(path), path);
    assert.equal(view.byTag('textarea').length, 0);
  });

  test('keeps the typed text on a refusal or an unknown result, also after the session was left', async () => {
    for (const [status, body, message] of [
      [409, '{"error":"changed"}', copy.en.write_changed],
      [409, '{"error":"managed-project"}', copy.en['write_managed-project']],
      [503, '{"error":"busy"}', copy.en.write_busy],
      [500, '', copy.en.write_unknown],
    ] as const) {
      const view = await open();
      view.writing.reply = { status, body };
      await view.click('edit:note:ses_one:5');
      view.type('note:ses_one:5', 'typed');
      await view.click('save:note:ses_one:5');
      assert.equal(view.byFocus('text:note:ses_one:5')!.value, 'typed', message);
      assert.ok(view.text().includes(message), message);
      await view.click('session-back');
      await view.click(`session:${row.id}`);
      await view.click('part:notes');
      assert.equal(view.byFocus('text:note:ses_one:5')!.value, 'typed', message);
      await view.click('cancel:note:ses_one:5');
    }
  });

  test('shows a changed note and saves against it, and keeps the text of a note that is gone', async () => {
    const view = await open();
    view.writing.reply = { status: 409, body: '{"error":"changed"}' };
    await view.click('edit:note:ses_one:5');
    view.type('note:ses_one:5', 'typed');
    view.state.notes = [note(5, { content: 'changed elsewhere', version: 'v5b' })];
    await view.click('save:note:ses_one:5');
    assert.ok(view.text().includes('changed elsewhere'));
    view.state.notes = [];
    await view.click('save:note:ses_one:5');
    assert.equal(view.writes().at(-1)!.body.version, 'v5b');
    assert.equal(view.byFocus('text:note:ses_one:5')!.value, 'typed');
    assert.equal(view.byFocus('save:note:ses_one:5'), undefined);
    await view.click('cancel:note:ses_one:5');
    assert.equal(view.byTag('textarea').length, 0);
  });

  test('drops an open text without a change when the session is left', async () => {
    const view = await open();
    await view.click('edit:note:ses_one:5');
    await view.click('session-back');
    await view.click(`session:${row.id}`);
    await view.click('part:notes');
    assert.equal(view.byTag('textarea').length, 0);
    assert.ok(view.byFocus('edit:note:ses_one:5'));
  });

  test('puts the focus on Edit after Save and Cancel', async () => {
    const view = await open();
    document.body.append(view.root() as unknown as HTMLElement);
    for (const control of ['save', 'cancel']) {
      await view.click('edit:note:ses_one:5');
      view.byFocus(`${control}:note:ses_one:5`)!.focus();
      await view.click(`${control}:note:ses_one:5`);
      assert.equal(document.activeElement as unknown as FakeElement, view.byFocus('edit:note:ses_one:5'), control);
    }
  });

  test('closes the field without waiting for the session header', async () => {
    const view = await open();
    await view.click('edit:note:ses_one:5');
    view.type('note:ses_one:5', 'typed');
    view.hold('/dashboard/sessions/detail');
    await view.click('save:note:ses_one:5');
    assert.equal(view.byTag('textarea').length, 0);
    await view.release();
  });

  test('moves the focus to the next note when a note is deleted', async () => {
    const view = await open();
    document.body.append(view.root() as unknown as HTMLElement);
    view.byFocus('delete:note:ses_one:5')!.focus();
    await view.click('delete:note:ses_one:5');
    view.state.notes = view.state.notes.slice(1);
    await view.answer('confirm-yes');
    assert.equal((document.activeElement as unknown as FakeElement).getAttribute('data-focus'), 'edit:note:ses_one:6');
  });

  test('sends nothing for an empty text', async () => {
    const view = await open();
    await view.click('edit:note:ses_one:5');
    view.type('note:ses_one:5', ' \n ');
    await view.click('save:note:ses_one:5');
    assert.deepEqual(view.writes(), []);
    assert.ok(view.text().includes(copy.en.noteEmpty));
  });
});

describe('the confirmations of a note', () => {
  test('ask in a dialog before a delete, and send nothing on Cancel', async () => {
    for (const [key, id] of [['delete:note:ses_one:5', 5], ['delete:note:ses_one:7', 7]] as const) {
      const view = await open();
      await view.click(key);
      for (const line of [copy.en.noteNoUndo, copy.en.noteNextRead]) assert.ok(view.dialogText().includes(line), line);
      await view.answer('confirm-no');
      assert.deepEqual(view.writes(), []);
      await view.click(key);
      await view.answer('confirm-yes');
      assert.deepEqual(view.writes(), [{ name: 'note-delete', body: { id, version: `v${id}` } }]);
    }
  });

  test('ask for a second click to dismiss a smart note, and say what follows', async () => {
    const view = await open();
    await view.click('dismiss:7');
    assert.deepEqual(view.writes(), []);
    assert.ok(view.text().includes(copy.en.noteDismissEffect));
    await view.click('dismiss:7');
    assert.deepEqual(view.writes(), [{ name: 'note-dismiss', body: { id: 7, version: 'v7' } }]);
  });

  test('show the refusal of a delete at the top when the note is gone', async () => {
    const view = await open();
    view.writing.reply = { status: 409, body: '{"error":"changed"}' };
    await view.click('delete:note:ses_one:5');
    view.state.notes = [];
    await view.answer('confirm-yes');
    assert.ok(view.text().includes(copy.en.write_changed));
    await view.click('close:note:ses_one:5');
    assert.equal(view.text().includes(copy.en.write_changed), false);
    assert.equal(view.byClass('mc-orphan').length, 0);
  });
});

describe('unsaved note text where the notes cannot be read', () => {
  const kept = /changes here that you did not save/i;
  const comeBack = async (view: Awaited<ReturnType<typeof open>>) => {
    await view.click('session-back');
    await view.click(`session:${row.id}`);
    await view.click('part:notes');
  };

  test('is said, with Discard changes, and is there again once they are read', async () => {
    const view = await open();
    await view.click('edit:note:ses_one:5');
    view.type('note:ses_one:5', 'typed');
    view.state.fail = true;
    await comeBack(view);
    assert.equal(view.unsaved(), true);
    assert.equal(view.byTag('textarea').length, 0);
    assert.match(view.text(), kept);
    view.state.fail = false;
    await comeBack(view);
    assert.equal(view.byFocus('text:note:ses_one:5')!.value, 'typed');
    assert.doesNotMatch(view.text(), kept);
  });

  test('is given up with Discard changes, and the focus moves to the Notes tab', async () => {
    const view = await open();
    (document.body as unknown as FakeElement).append(view.view.element as unknown as FakeElement);
    await view.click('edit:note:ses_one:5');
    view.type('note:ses_one:5', 'typed');
    view.state.fail = true;
    await comeBack(view);
    view.byFocus('unsaved-discard')!.focus();
    await view.click('unsaved-discard');
    assert.equal(view.unsaved(), false);
    assert.doesNotMatch(view.text(), kept);
    assert.equal((document.activeElement as unknown as FakeElement).getAttribute('data-focus'), 'part:notes');
    view.state.fail = false;
    await comeBack(view);
    assert.equal(view.byTag('textarea').length, 0);
  });

  test('says nothing without unsaved text', async () => {
    const view = await open();
    view.state.fail = true;
    await comeBack(view);
    assert.doesNotMatch(view.text(), kept);
  });
});
