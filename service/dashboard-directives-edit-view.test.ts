// The edit controls of the User Directives view, on the fake DOM.
import assert from 'node:assert/strict';
import { describe, mock, test } from 'node:test';
import { copy } from '../dashboard/copy.js';
import { directivesView } from '../dashboard/controller-directives.js';
import type { Page } from '../dashboard/view.js';
import { envelope, openView, settle, type Ask } from './dashboard-view-harness.js';
import type { FakeElement } from './fake-dom.js';

const memory = (id: number, over: object = {}) => ({
  id, content: `memory ${id}`, status: 'active', promotedAt: null, sourceCandidateIds: [] as number[], createdAt: null, updatedAt: null,
  version: `v${id}`, editable: true, ...over,
});
const candidate = { id: 21, content: 'candidate 21', sessionId: 'ses_a', compartmentStart: 1, compartmentEnd: 2, createdAt: null, version: 'c21' };

const open = async ({ editing = true, memories = [memory(1), memory(2, { status: 'dismissed' }), memory(3, { editable: false })] as object[] } = {}) => {
  const state = { memories, candidates: [candidate] as object[], editing, fail: false };
  let page!: Page;
  const view = await openView((created) => {
    page = created;
    return directivesView(created);
  }, ({ path }: Ask) => path === '/dashboard/editing' ? { ...envelope, editing: state.editing, copies: 0 }
    : state.fail ? null : { ...envelope, active: 2, dismissed: 1, candidateTotal: state.candidates.length, truncated: false, memories: state.memories, candidates: state.candidates });
  const inDialog = (key: string): FakeElement | undefined => (document.body as unknown as FakeElement).find((element) => element.getAttribute('data-focus') === key);
  const answer = async (key: 'confirm-yes' | 'confirm-no') => {
    inDialog(key)!.emit('click');
    await settle();
  };
  const dialogText = () => (document.body as unknown as FakeElement).find((element) => element.getAttribute('role') === 'dialog')?.text ?? '';
  const type = (key: string, text: string) => {
    const field = view.byFocus(`text:${key}`)!;
    field.value = text;
    field.emit('input');
  };
  const writes = () => view.posted.map((post) => ({ name: post.path.replace('/dashboard/write/', ''), body: JSON.parse(post.body) }));
  const buttons = () => view.byTag('button').map((button) => button.getAttribute('data-focus')).filter((key) => !key?.startsWith('directive-filter'));
  return { ...view, state, page, answer, dialogText, type, writes, buttons };
};

describe('directive controls', () => {
  test('are not there while editing is off', async () => {
    const view = await open({ editing: false });
    assert.deepEqual(view.buttons(), []);
    assert.equal(view.byTag('textarea').length, 0);
  });

  test('stand on each card as in the dashboard', async () => {
    const view = await open();
    assert.deepEqual(view.buttons(), [
      'edit:directive:1', 'status:1', 'delete:directive:1',
      'edit:directive:2', 'status:2', 'delete:directive:2',
      'edit:directive:3', 'status:3', 'delete:directive:3',
      'promote:21', 'delete:candidate:21',
    ]);
    assert.equal(view.byFocus('edit:directive:3')!.getAttribute('aria-disabled'), 'true', 'a hidden text cannot be edited');
    // A phone has no hover, so the reason stands on the page, under that row only.
    assert.equal(view.text().split(copy.en.textNotEditable).length, 2);
    // A screen reader says the reason with the button.
    const why = view.byClass('mc-hint').find((line) => line.textContent === copy.en.textNotEditable)!;
    assert.equal(view.byFocus('edit:directive:3')!.getAttribute('aria-describedby'), why.getAttribute('id'));
    assert.ok(why.getAttribute('id'));
    await view.click('edit:directive:3');
    assert.equal(view.byTag('textarea').length, 0);
  });
});

describe('editing a directive', () => {
  test('saves the trimmed text with the version of the entry, then reads again', async () => {
    const view = await open();
    await view.click('edit:directive:1');
    assert.equal(view.byFocus('text:directive:1')!.value, 'memory 1');
    assert.ok(view.text().includes(copy.en.directiveEditEffect));
    view.type('directive:1', '  better text ');
    view.asked();
    await view.click('save:directive:1');
    assert.deepEqual(view.writes(), [{ name: 'directive-edit', body: { id: 1, version: 'v1', content: 'better text' } }]);
    assert.ok(view.asked().some((ask) => ask.path === '/dashboard/directives'));
    assert.equal(view.byTag('textarea').length, 0);
  });

  test('keeps the typed text and says why when the write is refused or its result unknown', async () => {
    for (const [status, body, message] of [
      [409, '{"error":"changed"}', copy.en.write_changed],
      [503, '{"error":"busy"}', copy.en.write_busy],
      [403, '{"error":"editing-off"}', copy.en['write_editing-off']],
      [500, '', copy.en.write_unknown],
    ] as const) {
      const view = await open();
      view.writing.reply = { status, body };
      await view.click('edit:directive:1');
      view.type('directive:1', 'typed');
      view.asked();
      await view.click('save:directive:1');
      assert.equal(view.byFocus('text:directive:1')!.value, 'typed', message);
      assert.ok(view.text().includes(message), message);
      assert.ok(view.asked().some((ask) => ask.path === '/dashboard/directives'), 'the page reads again');
    }
  });

  test('shows the stored text of a changed entry, and then saves against what it shows', async () => {
    const view = await open();
    view.writing.reply = { status: 409, body: '{"error":"changed"}' };
    await view.click('edit:directive:1');
    view.type('directive:1', 'typed');
    view.state.memories = [memory(1, { content: 'changed elsewhere', version: 'v1b' })];
    await view.click('save:directive:1');
    assert.ok(view.text().includes('changed elsewhere'));
    view.writing.reply = { status: 200, body: '{"done":true}' };
    await view.click('save:directive:1');
    assert.equal(view.writes().at(-1)!.body.version, 'v1b');
  });

  test('keeps the typed text of an entry that is gone, until it is cancelled', async () => {
    const view = await open();
    view.writing.reply = { status: 409, body: '{"error":"changed"}' };
    await view.click('edit:directive:1');
    view.type('directive:1', 'typed');
    view.state.memories = [];
    await view.click('save:directive:1');
    assert.equal(view.byFocus('text:directive:1')!.value, 'typed');
    assert.equal(view.byFocus('save:directive:1'), undefined);
    await view.click('cancel:directive:1');
    assert.equal(view.byTag('textarea').length, 0);
  });

  test('sends one write for two clicks, and nothing for an empty text', async () => {
    const view = await open();
    await view.click('edit:directive:1');
    view.type('directive:1', ' \n ');
    await view.click('save:directive:1');
    assert.deepEqual(view.writes(), []);
    assert.ok(view.text().includes(copy.en.directiveEmpty));
    view.type('directive:1', 'typed');
    view.byFocus('save:directive:1')!.emit('click');
    view.byFocus('save:directive:1')!.emit('click');
    await settle();
    assert.equal(view.writes().length, 1);
  });

  test('does not take typing while its save runs', async () => {
    const view = await open();
    let answer!: (reply: { status: number; body: string }) => void;
    view.writing.reply = new Promise((resolve) => { answer = resolve; }) as never;
    await view.click('edit:directive:1');
    view.type('directive:1', 'typed');
    await view.click('save:directive:1');
    assert.equal(view.byFocus('text:directive:1')!.readOnly, true);
    answer({ status: 409, body: '{"error":"changed"}' });
    await settle();
    assert.equal(view.byFocus('text:directive:1')!.readOnly, false);
    assert.equal(view.byFocus('text:directive:1')!.value, 'typed');
  });

  test('drops an open text without a change when the view is left, and keeps a changed one', async () => {
    const view = await open();
    const leave = async () => {
      view.view.leave!();
      await view.page.load(view.view);
      await settle();
    };
    await view.click('edit:directive:1');
    view.type('directive:1', 'typed');
    view.type('directive:1', 'memory 1');
    await view.click('edit:directive:2');
    view.type('directive:2', 'typed');
    view.state.memories = [memory(1, { content: 'changed elsewhere', version: 'v1b' }), memory(2, { status: 'dismissed' })];
    await leave();
    assert.equal(view.byFocus('text:directive:1'), undefined);
    assert.ok(view.text().includes('changed elsewhere'));
    assert.equal(view.byFocus('text:directive:2')!.value, 'typed');
  });

  test('keeps the field of a save that runs when the view is left', async () => {
    const view = await open();
    let answer!: (reply: { status: number; body: string }) => void;
    view.writing.reply = new Promise((resolve) => { answer = resolve; }) as never;
    await view.click('edit:directive:1');
    await view.click('save:directive:1');
    view.view.leave!();
    answer({ status: 409, body: '{"error":"changed"}' });
    await settle();
    await view.page.load(view.view);
    await settle();
    assert.equal(view.byFocus('text:directive:1')!.value, 'memory 1');
  });

  test('forgets the directives when the view is left', async () => {
    const view = await open();
    view.view.leave!();
    view.view.render();
    assert.doesNotMatch(view.text(), /memory 1|candidate 21/);
  });

  test('reads no directives for a view that was left while a save ran', async () => {
    const view = await open();
    let answer!: (reply: { status: number; body: string }) => void;
    view.writing.reply = new Promise((resolve) => { answer = resolve; }) as never;
    await view.click('edit:directive:1');
    await view.click('save:directive:1');
    view.view.leave!();
    view.asked();
    answer({ status: 200, body: '{"done":true}' });
    await settle();
    assert.deepEqual(view.asked().filter((ask) => ask.path === '/dashboard/directives'), []);
  });

  test('lists an entry with an open text or a message with each filter', async () => {
    const view = await open();
    const pick = async (filter: string) => {
      await view.click('directive-filter');
      await view.click(`directive-filter-${filter}`);
    };
    await view.click('edit:directive:2');
    view.type('directive:2', 'typed');
    await pick('active');
    assert.equal(view.byFocus('text:directive:2')?.value, 'typed');
    await view.click('cancel:directive:2');
    assert.equal(view.byFocus('edit:directive:2'), undefined, 'without them the filter applies again');

    // A refusal whose entry is dismissed elsewhere stays in sight under Active.
    view.writing.reply = { status: 409, body: '{"error":"changed"}' };
    view.state.memories = [memory(1, { status: 'dismissed', version: 'v1b' })];
    await view.click('status:1');
    await view.click('status:1');
    assert.ok(view.byFocus('edit:directive:1'));
    assert.ok(view.text().includes(copy.en.write_changed));
  });

  test('puts the focus on Edit after Save and Cancel, when it was in the editor', async () => {
    const view = await open();
    document.body.append(view.view.element);
    const focused = () => document.activeElement as unknown as FakeElement;
    for (const control of ['save:directive:1', 'cancel:directive:1', 'text:directive:1']) {
      await view.click('edit:directive:1');
      view.byFocus(control)!.focus();
      await view.click(control === 'text:directive:1' ? 'save:directive:1' : control);
      assert.equal(focused(), view.byFocus('edit:directive:1'), control);
    }
    await view.click('edit:directive:1');
    view.byFocus('edit:directive:3')!.focus();
    await view.click('save:directive:1');
    assert.equal(focused().getAttribute('data-focus'), 'edit:directive:3', 'the focus was elsewhere');
  });

  test('moves the focus to the next entry when the entry leaves the list, and to the one before at the end', async () => {
    const view = await open();
    document.body.append(view.view.element);
    const focused = () => (document.activeElement as unknown as FakeElement).getAttribute('data-focus');
    view.byFocus('delete:directive:1')!.focus();
    await view.click('delete:directive:1');
    view.state.memories = view.state.memories.slice(1);
    await view.answer('confirm-yes');
    assert.equal(focused(), 'edit:directive:2');
    view.byFocus('promote:21')!.focus();
    await view.click('promote:21');
    view.state.candidates = [];
    await view.click('promote:21');
    assert.equal(focused(), 'delete:directive:3');
  });

  test('keeps the focus on the button that dismisses and restores', async () => {
    const view = await open();
    document.body.append(view.view.element);
    view.state.memories = [memory(1)];
    view.byFocus('status:1')?.focus();
    await view.click('status:1');
    view.state.memories = [memory(1, { status: 'dismissed', version: 'v1b' })];
    await view.click('status:1');
    assert.equal((document.activeElement as unknown as FakeElement), view.byFocus('status:1'));
    assert.equal(view.byFocus('status:1')!.textContent, copy.en.directiveRestore);
  });

  test('keeps an open text while the view is left and drawn again, and Cancel writes nothing', async () => {
    const view = await open();
    await view.click('edit:directive:1');
    view.type('directive:1', 'typed');
    assert.equal(view.page.drafts.get('directive:1'), 'typed');
    view.view.leave!();
    await view.page.load(view.view);
    await settle();
    view.view.render();
    assert.equal(view.byFocus('text:directive:1')!.value, 'typed');
    await view.click('cancel:directive:1');
    assert.equal(view.page.drafts.get('directive:1'), undefined);
    assert.deepEqual(view.writes(), []);
  });
});

describe('the reading position', () => {
  const writes: Array<[string, (view: Awaited<ReturnType<typeof open>>) => Promise<void>, (view: Awaited<ReturnType<typeof open>>) => Promise<void>]> = [
    ['a save', async (view) => { await view.click('edit:directive:1'); view.type('directive:1', 'better'); }, (view) => view.click('save:directive:1')],
    ['a confirmed delete', (view) => view.click('delete:directive:1'), (view) => view.answer('confirm-yes')],
    ['a second click', (view) => view.click('status:1'), (view) => view.click('status:1')],
  ];
  for (const [name, before, write] of writes) {
    test(`stays after ${name}`, async () => {
      const view = await open();
      await before(view);
      view.byClass('scroll-area')[0]!.scrollTop = 200;
      await write(view);
      assert.equal(view.writes().length, 1);
      assert.equal(view.byClass('scroll-area')[0]!.scrollTop, 200);
    });
  }
});

describe('the confirmations of a directive', () => {
  test('ask for a second click to dismiss, restore and promote, and say what follows', async () => {
    for (const [key, name, body, effect] of [
      ['status:1', 'directive-dismiss', { id: 1, version: 'v1' }, copy.en.directiveDismissEffect],
      ['status:2', 'directive-restore', { id: 2, version: 'v2' }, copy.en.directiveRestoreEffect],
      ['promote:21', 'candidate-promote', { id: 21, version: 'c21' }, copy.en.candidatePromoteEffect],
    ] as const) {
      const view = await open();
      await view.click(key);
      assert.deepEqual(view.writes(), []);
      assert.equal(view.byFocus(key)!.textContent, copy.en.confirmAgain);
      assert.ok(view.text().includes(effect), effect);
      await view.click(key);
      assert.deepEqual(view.writes(), [{ name, body }]);
      assert.equal(view.text().includes(effect), false);
    }
  });

  test('forget the first click after 3 seconds', async () => {
    const view = await open();
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      view.byFocus('status:1')!.emit('click');
      mock.timers.tick(3_000);
      assert.equal(view.byFocus('status:1')!.textContent, copy.en.directiveDismiss);
      assert.equal(view.text().includes(copy.en.directiveDismissEffect), false);
    } finally {
      mock.timers.reset();
    }
  });

  test('ask in a dialog before a delete, and send nothing on Cancel', async () => {
    for (const [key, name, body, effect] of [
      ['delete:directive:1', 'directive-delete', { id: 1, version: 'v1' }, copy.en.directiveDeleteEffect],
      ['delete:candidate:21', 'candidate-delete', { id: 21, version: 'c21' }, copy.en.candidateDeleteEffect],
    ] as const) {
      const view = await open();
      await view.click(key);
      assert.ok(view.dialogText().includes(effect), effect);
      assert.ok(view.dialogText().includes(copy.en.directiveNoUndo));
      await view.answer('confirm-no');
      assert.deepEqual(view.writes(), []);
      await view.click(key);
      await view.answer('confirm-yes');
      assert.deepEqual(view.writes(), [{ name, body }]);
    }
  });

  test('show a refusal of an entry that is gone at the top of the view', async () => {
    const view = await open();
    view.writing.reply = { status: 409, body: '{"error":"changed"}' };
    await view.click('delete:directive:1');
    view.state.memories = [];
    await view.answer('confirm-yes');
    assert.ok(view.text().includes(copy.en.write_changed));
    await view.click('close:directive:1');
    assert.equal(view.text().includes(copy.en.write_changed), false);
    assert.equal(view.byClass('mc-orphan').length, 0);
  });

  test('call a dismissed memory what the Dismiss button does, in Korean and Turkish', () => {
    for (const [locale, stem] of [['ko', '기각'], ['tr', 'oksay']] as const) {
      const t = copy[locale];
      for (const text of [t.directiveDismiss, t.statusDismissed, t.filterDismissed, t.directiveCounts]) assert.ok(text.includes(stem), `${locale}: ${text}`);
    }
  });
});

describe('unsaved directive text where the view cannot be read', () => {
  const kept = /changes here that you did not save/i;
  type Opened = Awaited<ReturnType<typeof open>>;
  const comeBack = async (view: Opened) => {
    view.view.leave!();
    view.view.render();
    await Promise.all(view.view.resources().map((resource) => resource.reload()));
    await settle();
  };
  const menu = () => {
    const entry = (document as unknown as { createElement: (tag: string) => FakeElement }).createElement('button');
    entry.setAttribute('data-focus', 'nav-directives');
    (document as unknown as { body: FakeElement }).body.append(entry);
    return entry;
  };

  test('is said, with Discard changes, and is there again once the view is read', async () => {
    const view = await open();
    await view.click('edit:directive:1');
    view.type('directive:1', 'better text');
    view.state.fail = true;
    await comeBack(view);
    assert.equal(view.unsaved(), true);
    assert.equal(view.byTag('textarea').length, 0);
    assert.match(view.text(), kept);
    const discard = view.byFocus('unsaved-discard')!;
    discard.focus();
    view.view.render();
    assert.equal((document.activeElement as unknown as FakeElement).getAttribute('data-focus'), 'unsaved-discard');
    view.state.fail = false;
    await comeBack(view);
    assert.equal(view.byFocus('text:directive:1')!.value, 'better text');
    assert.doesNotMatch(view.text(), kept);
  });

  test('is given up with Discard changes, and the focus moves to the view in the menu', async () => {
    const view = await open();
    await view.click('edit:directive:1');
    view.type('directive:1', 'better text');
    view.state.fail = true;
    await comeBack(view);
    const entry = menu();
    view.byFocus('unsaved-discard')!.focus();
    await view.click('unsaved-discard');
    assert.equal(view.unsaved(), false);
    assert.doesNotMatch(view.text(), kept);
    assert.equal(document.activeElement, entry);
    view.state.fail = false;
    await comeBack(view);
    assert.equal(view.byTag('textarea').length, 0);
  });

  test('says nothing without unsaved text', async () => {
    const view = await open();
    await view.click('edit:directive:1');
    view.state.fail = true;
    await comeBack(view);
    assert.equal(view.unsaved(), false);
    assert.doesNotMatch(view.text(), kept);
    assert.equal(view.byFocus('unsaved-discard'), undefined);
  });
});
