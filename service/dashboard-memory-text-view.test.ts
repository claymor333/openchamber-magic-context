import assert from 'node:assert/strict';
import { afterEach, describe, mock, test } from 'node:test';
import { memory, openEditing, settle, type Opened } from './dashboard-memory-editing-harness.js';

afterEach(() => mock.timers.reset());

const refusal = (code: string, status = 409) => ({ status, body: JSON.stringify({ error: code }) });
const open = async (view: Opened, id = 2) => view.click(`memory:${id}`);
const full = (view: Opened) => view.byClass('mcp-memory-full')[0]?.textContent;
const box = (view: Opened) => view.byFocus('memory-content');
const saveOff = (view: Opened) => view.byFocus('memory-save')!.getAttribute('aria-disabled') === 'true';
/** What the service holds after a write of memory 2. */
const stored = (view: Opened, over: object) => {
  view.stored.memories = view.stored.memories.map((found) => found.id === 2 ? { ...found, version: 'w2', ...over } : found);
};

describe('the category of a memory', () => {
  test('is picked, then applied, and the panel stays open with it', async () => {
    const view = await openEditing();
    await open(view);
    const select = view.byFocus('memory-pick-category')!;
    assert.equal(select.value, 'CONSTRAINTS');
    assert.deepEqual(select.children.map((option) => option.textContent),
      ['Project rules', 'Architecture', 'Constraints', 'Config values', 'Naming']);
    assert.equal(view.byFocus('memory-apply-category'), undefined);
    await view.pick('memory-pick-category', 'NAMING');
    assert.match(view.text(), /rebuild their memory block on the next turn/);
    stored(view, { category: 'NAMING' });
    await view.click('memory-apply-category');
    assert.deepEqual(view.sent(), [['memory-category', { id: 2, version: 'v2', category: 'NAMING' }]]);
    assert.equal(view.byFocus('memory-pick-category')!.value, 'NAMING');
    assert.equal(view.byFocus('memory-apply-category'), undefined);
    // The controls are those of what the list holds now.
    await view.pick('memory-pick-status', 'permanent');
    await view.click('memory-apply-status');
    await view.click('memory-apply-status');
    assert.deepEqual(view.sent(), [['memory-status', { status: 'permanent', entries: [{ id: 2, version: 'w2' }] }]]);
  });

  test('opens a closed category that the memory moves to', async () => {
    const view = await openEditing();
    await view.click('memory-category:NAMING');
    await open(view);
    await view.pick('memory-pick-category', 'NAMING');
    stored(view, { category: 'NAMING' });
    await view.click('memory-apply-category');
    assert.equal(view.byFocus('memory-category:NAMING')!.getAttribute('aria-expanded'), 'true');
    assert.equal(view.byFocus('memory-pick-category')!.value, 'NAMING');
  });

  test('keeps the pick when another memory has the same text there', async () => {
    const view = await openEditing();
    await open(view);
    view.writing.reply = refusal('duplicate');
    await view.pick('memory-pick-category', 'NAMING');
    await view.click('memory-apply-category');
    assert.match(view.messages().join(), /already/);
    assert.equal(view.byFocus('memory-pick-category')!.value, 'NAMING');
  });
});

describe('the text of a memory', () => {
  test('has no edit button while editing is off', async () => {
    const view = await openEditing({ editing: false });
    await open(view);
    assert.equal(view.byFocus('memory-edit'), undefined);
    assert.equal(view.byFocus('memory-pick-category'), undefined);
  });

  test('is edited in a box, and saved with the version that the edit began with', async () => {
    const view = await openEditing();
    await open(view);
    assert.equal(view.byFocus('memory-edit')!.textContent, 'Edit Content');
    await view.click('memory-edit');
    assert.equal(box(view)!.value, 'Fact 2');
    assert.equal(full(view), undefined);
    assert.equal(saveOff(view), true, 'nothing to save yet');
    await view.type('memory-content', '  ');
    assert.equal(saveOff(view), true, 'empty');
    await view.type('memory-content', 'A better fact');
    assert.equal(saveOff(view), false);
    // An agent changes the memory meanwhile, and the list is read again.
    stored(view, { retrievalCount: 9 });
    await Promise.all(view.view.resources().map((resource) => resource.reload()));
    await settle();
    await view.type('memory-content', 'A better fact');
    stored(view, { content: 'A better fact', version: 'w3' });
    await view.click('memory-save');
    assert.deepEqual(view.sent(), [['memory-content', { id: 2, version: 't2', content: 'A better fact' }]]);
    assert.equal(box(view), undefined);
    assert.equal(full(view), 'A better fact');
    assert.equal(view.dirty(), false);
    assert.deepEqual(view.messages(), []);
  });

  test('shows the saved text also when no list holds the memory any more', async () => {
    const view = await openEditing();
    await open(view);
    await view.click('memory-edit');
    await view.type('memory-content', 'Gone from the search');
    view.stored.memories = view.stored.memories.filter((found) => found.id !== 2);
    await view.click('memory-save');
    assert.equal(full(view), 'Gone from the search');
    assert.equal(view.byFocus('memory-edit'), undefined, 'nothing to edit it against');
  });

  test('is saved with the version of the text after a category was applied', async () => {
    const view = await openEditing();
    await open(view);
    await view.click('memory-edit');
    await view.type('memory-content', 'A better fact');
    await view.pick('memory-pick-category', 'NAMING');
    stored(view, { category: 'NAMING' });
    await view.click('memory-apply-category');
    view.sent();
    assert.equal(box(view)!.value, 'A better fact');
    await view.click('memory-save');
    assert.deepEqual(view.sent(), [['memory-content', { id: 2, version: 't2', content: 'A better fact' }]]);
  });

  test('is saved with the version of the text after Archive', async () => {
    const view = await openEditing();
    await open(view);
    await view.click('memory-edit');
    await view.type('memory-content', 'A better fact');
    stored(view, { status: 'archived' });
    await view.click('memory-archive');
    await view.click('memory-archive');
    view.sent();
    // The card is archived, so the text stands over the list.
    await view.click('memory-save:2');
    assert.deepEqual(view.sent(), [['memory-content', { id: 2, version: 't2', content: 'A better fact' }]]);
  });

  test('has nothing to save while only the space around the stored text differs', async () => {
    const view = await openEditing();
    await open(view);
    await view.click('memory-edit');
    for (const typed of ['Fact 2 ', '\n Fact 2']) {
      await view.type('memory-content', typed);
      assert.equal(saveOff(view), true, JSON.stringify(typed));
      await view.click('memory-save');
    }
    // The same in the box that stands over the list.
    await view.pick('memory-category', 'NAMING');
    assert.equal(view.byFocus('memory-save:2')!.getAttribute('aria-disabled'), 'true');
    await view.type('memory-content:2', 'Fact 2\n');
    assert.equal(view.byFocus('memory-save:2')!.getAttribute('aria-disabled'), 'true');
    await view.click('memory-save:2');
    assert.deepEqual(view.sent(), []);
    await view.type('memory-content:2', 'Fact two');
    assert.equal(view.byFocus('memory-save:2')!.getAttribute('aria-disabled'), 'false');
  });

  test('is given up with Cancel', async () => {
    const view = await openEditing();
    await open(view);
    await view.click('memory-edit');
    await view.type('memory-content', 'Draft');
    assert.equal(view.dirty(), true);
    await view.click('memory-edit-cancel');
    assert.equal(box(view), undefined);
    assert.equal(full(view), 'Fact 2');
    assert.equal(view.dirty(), false);
    assert.deepEqual(view.sent(), []);
  });

  test('that is not saved stays for the next visit, with the version that it began with', async () => {
    const view = await openEditing();
    await open(view);
    await view.click('memory-edit');
    await view.type('memory-content', 'Not saved yet');
    await view.click('memory-close');
    await view.click('project-tab:sessions');
    assert.equal(view.dirty(), true);
    stored(view, { content: 'Changed by an agent', version: 'w2', textVersion: 'u2' });
    await view.click('project-tab:memories');
    await open(view);
    assert.equal(box(view)!.value, 'Not saved yet');
    view.writing.reply = refusal('changed');
    await view.click('memory-save');
    assert.deepEqual(view.sent(), [['memory-content', { id: 2, version: 't2', content: 'Not saved yet' }]]);
    assert.match(view.messages().join(), /The text of this memory changed after your edit began\. Nothing was changed\. Copy your text, press Cancel, and edit the memory again\./);
    assert.doesNotMatch(view.messages().join(), /Refresh/);
    assert.equal(box(view)!.value, 'Not saved yet');
    await view.click('memory-edit-cancel');
    assert.equal(full(view), 'Changed by an agent');
  });

  test('keeps what was typed when the panel is drawn again', async () => {
    const view = await openEditing();
    await open(view);
    await view.click('memory-edit');
    await view.type('memory-content', 'Half typed');
    stored(view, { retrievalCount: 99 });
    await Promise.all(view.view.resources().map((resource) => resource.reload()));
    await settle();
    assert.equal(box(view)!.value, 'Half typed');
  });

  test('cannot be edited when a part of it is hidden', async () => {
    const view = await openEditing({ memories: [memory(2, { content: 'token <REDACTED>', textHidden: true })] });
    await open(view);
    assert.equal(view.byFocus('memory-edit'), undefined);
    assert.match(view.text(), /A part of this text is hidden, so it cannot be edited here\./);
    assert.ok(view.byFocus('memory-pick-category'), 'the category and status can still change');
  });
});

describe('unsaved memory text while editing is off', () => {
  const kept = /changes here that you did not save/i;
  const reread = async (view: Opened) => {
    await Promise.all(view.view.resources().map((resource) => resource.reload()));
    await settle();
  };
  const comeBack = async (view: Opened) => {
    view.view.leave!();
    view.view.render();
    await reread(view);
    await view.click('project:git:abc1234');
    await view.click('project-tab:memories');
  };
  const typed = async () => {
    const view = await openEditing();
    await open(view);
    await view.click('memory-edit');
    await view.type('memory-content', 'A better fact');
    view.stored.editing = false;
    await reread(view);
    await comeBack(view);
    return view;
  };

  test('is said, with Discard changes, and is there again once editing is on', async () => {
    const view = await typed();
    assert.equal(view.dirty(), true);
    assert.equal(box(view), undefined);
    assert.match(view.text(), kept);
    view.stored.editing = true;
    await reread(view);
    assert.doesNotMatch(view.text(), kept);
    await open(view);
    assert.equal(box(view)!.value, 'A better fact');
  });

  test('is given up with Discard changes, and the focus moves to the Memories tab', async () => {
    const view = await typed();
    (document as unknown as { body: { append: (child: unknown) => void } }).body.append(view.view.element);
    await view.press('unsaved-discard');
    assert.equal(view.dirty(), false);
    assert.doesNotMatch(view.text(), kept);
    assert.equal(view.focused(), 'project-tab:memories');
    view.stored.editing = true;
    await reread(view);
    await open(view);
    assert.equal(box(view), undefined);
  });

  test('says nothing without unsaved text', async () => {
    const view = await openEditing({ editing: false });
    assert.doesNotMatch(view.text(), kept);
  });
});

describe('a typed memory text while its save runs', () => {
  const held = async () => {
    const view = await openEditing();
    await open(view);
    await view.click('memory-edit');
    await view.type('memory-content', 'A better fact');
    let release!: () => void;
    view.writing.wait = new Promise<void>((resolve) => { release = resolve; });
    await view.press('memory-save');
    const answer = async (reply = refusal('changed')) => {
      view.writing.reply = reply;
      release();
      await settle();
    };
    return { view, answer };
  };
  const reopen = async (view: Opened) => {
    await view.click('project-back');
    await view.click('project:git:abc1234');
    await view.click('project-tab:memories');
    await open(view);
  };
  const reread = async (view: Opened) => {
    await Promise.all(view.view.resources().map((resource) => resource.reload()));
    await settle();
  };

  test('is not given up by Discard changes when editing was turned off meanwhile', async () => {
    const { view, answer } = await held();
    view.stored.editing = false;
    await reread(view);
    assert.equal(view.byFocus('unsaved-discard')!.getAttribute('aria-disabled'), 'true');
    await view.press('unsaved-discard');
    assert.equal(view.dirty(), true);
    await answer();
    assert.equal(view.byFocus('unsaved-discard')!.getAttribute('aria-disabled'), null);
    view.stored.editing = true;
    await reread(view);
    assert.equal(box(view)!.value, 'A better fact');
  });

  test('is not given up in the project that was closed and opened again, and is free after the answer', async () => {
    const { view, answer } = await held();
    await reopen(view);
    assert.equal(box(view)!.value, 'A better fact');
    assert.equal((box(view) as unknown as { readOnly: boolean }).readOnly, true);
    await view.press('memory-edit-cancel');
    assert.equal(view.dirty(), true);
    assert.equal(box(view)!.value, 'A better fact');
    await answer();
    assert.equal(box(view)!.value, 'A better fact');
    assert.equal((box(view) as unknown as { readOnly: boolean }).readOnly, false);
    await view.press('memory-edit-cancel');
    assert.equal(view.dirty(), false);
  });

  test('is read again by the project that was opened again, once the save is done', async () => {
    const { view, answer } = await held();
    await reopen(view);
    view.stored.memories = view.stored.memories.map((memory) => memory.id === 2 ? { ...memory, content: 'A better fact' } : memory);
    await answer({ status: 200, body: '{"done":true}' });
    assert.equal(box(view), undefined);
    assert.match(view.text(), /A better fact/);
  });
});
