import assert from 'node:assert/strict';
import { afterEach, describe, mock, test } from 'node:test';
import { supportedLocales } from '../command-view.js';
import { copy } from '../dashboard/copy.js';
import { envelope, memory, openEditing, settle, type Opened } from './dashboard-memory-editing-harness.js';

afterEach(() => mock.timers.reset());

const reads = ['/dashboard/memories', '/dashboard/memories/mural', '/dashboard/memories/stats'];
const refusal = (code: string, status = 409) => ({ status, body: JSON.stringify({ error: code }) });
const open = async (view: Opened, id = 2) => view.click(`memory:${id}`);
/** The control takes a second click. */
const twice = async (view: Opened, key: string) => {
  await view.click(key);
  assert.equal(view.byFocus(key)!.textContent, 'Click again to confirm');
  assert.deepEqual(view.posted, [], 'the first click changes nothing');
  await view.click(key);
};

describe('the status of one memory', () => {
  test('has no control while editing is off', async () => {
    const view = await openEditing({ editing: false });
    await open(view);
    assert.deepEqual(view.byTag('select').map((select) => select.getAttribute('data-focus')), ['memory-status', 'memory-category']);
    for (const key of ['memory-pick-status', 'memory-archive', 'memory-select:2', 'memory-select-category:CONSTRAINTS']) {
      assert.equal(view.byFocus(key), undefined, key);
    }
    assert.deepEqual(view.byTag('input').filter((input) => input.getAttribute('type') === 'checkbox'), []);
  });

  test('keeps the position of the text box when the panel is drawn again', async () => {
    const view = await openEditing();
    await open(view);
    view.byClass('mcp-memory-full')[0]!.scrollTop = 120;
    await view.pick('memory-pick-status', 'permanent');
    assert.equal(view.byClass('mcp-memory-full')[0]!.scrollTop, 120);
  });

  test('is picked, then applied with a second click, and says what follows', async () => {
    const view = await openEditing();
    await open(view);
    const select = view.byFocus('memory-pick-status')!;
    assert.equal(select.value, 'active');
    assert.deepEqual(select.children.map((option) => option.textContent), ['active', 'permanent', 'archived']);
    assert.equal(view.byFocus('memory-apply-status'), undefined);
    await view.pick('memory-pick-status', 'permanent');
    assert.match(view.text(), /Permanent removes the expiry date, which cannot be restored here\. You can change the status back\./);
    assert.match(view.text(), /rebuild their memory block on the next turn \(one prompt cache miss\)/);
    await view.pick('memory-pick-status', 'archived');
    assert.match(view.text(), /You can restore it later\. Running sessions get a small update the next time they renew their prompt cache\./);
    await view.pick('memory-pick-status', 'active');
    assert.equal(view.byFocus('memory-apply-status'), undefined, 'the status that it has');
    await view.pick('memory-pick-status', 'permanent');
    view.stored.memories = view.stored.memories.map((found) => found.id === 2 ? { ...found, status: 'permanent', version: 'w2' } : found);
    await twice(view, 'memory-apply-status');
    assert.deepEqual(view.sent(), [['memory-status', { status: 'permanent', entries: [{ id: 2, version: 'v2' }] }]]);
    // As in the dashboard, the panel closes and the page reads again.
    assert.deepEqual(view.byClass('slide-panel'), []);
    assert.deepEqual(view.reread(), reads);
    assert.deepEqual(view.messages(), []);
  });

  test('keeps no pick for the panel of a different memory', async () => {
    const view = await openEditing();
    await open(view);
    await view.pick('memory-pick-status', 'archived');
    await view.pick('memory-pick-category', 'NAMING');
    // A card behind the panel is still reached with the keyboard.
    await open(view, 1);
    assert.equal(view.byFocus('memory-pick-status')!.value, 'permanent');
    assert.equal(view.byFocus('memory-pick-category')!.value, 'CONSTRAINTS');
    assert.equal(view.byFocus('memory-apply-status'), undefined);
    assert.equal(view.byFocus('memory-apply-category'), undefined);
  });

  test('can be set to archived from the foot of the panel, unless it is', async () => {
    const view = await openEditing();
    await open(view);
    assert.match(view.text(), /Archive can be undone by restoring the memory\./);
    await twice(view, 'memory-archive');
    assert.deepEqual(view.sent(), [['memory-status', { status: 'archived', entries: [{ id: 2, version: 'v2' }] }]]);
    const gone = await openEditing({ memories: [memory(2, { status: 'archived' })] });
    await gone.pick('memory-status', 'any');
    await open(gone);
    assert.equal(gone.byFocus('memory-archive'), undefined);
  });

  test('says why a change was refused or that the result is unknown, and reads again', async () => {
    const answers = [
      [refusal('changed'), /The entry changed after it was read\. Nothing was changed\./],
      [refusal('busy', 503), /The database is busy\. Nothing was changed\./],
      [refusal('managed-project'), /Magic Context manages this project itself\./],
      [{ status: 502, body: '' }, /No answer came, so the result is unknown\./],
    ] as const;
    for (const [reply, message] of answers) {
      const view = await openEditing();
      await open(view);
      view.writing.reply = reply;
      await view.pick('memory-pick-status', 'permanent');
      await twice(view, 'memory-apply-status');
      assert.match(view.messages().join(), message);
      assert.equal(view.byFocus('memory-pick-status')!.value, 'permanent', 'the pick stays');
      assert.deepEqual(view.reread(), reads);
    }
  });

  test('sends one write however often it is clicked', async () => {
    const view = await openEditing();
    await open(view);
    let answer: (reply: object) => void = () => undefined;
    view.writing.reply = new Promise((resolve) => { answer = resolve; }) as never;
    await twice(view, 'memory-archive');
    await view.click('memory-archive');
    await view.click('memory-archive');
    assert.equal(view.sent().length, 1);
    answer({ status: 200, body: '{"done":true}' });
    await settle();
  });

  test('reads no memory again when the user left the tab before the answer', async () => {
    const view = await openEditing();
    await open(view);
    let answer: (reply: object) => void = () => undefined;
    view.writing.reply = new Promise((resolve) => { answer = resolve; }) as never;
    await twice(view, 'memory-archive');
    await view.click('project-tab:sessions');
    view.asked();
    answer({ status: 200, body: '{"done":true}' });
    await settle();
    assert.deepEqual(view.reread(), []);
  });
});

describe('a memory that a merge replaced', () => {
  const merged = [memory(3), memory(2, { status: 'archived', supersededBy: 3 }), memory(1, { status: 'archived', supersededBy: 3 })];
  const note = /Memory #3 replaced this one in a merge\. Restored, both can be injected\./;

  test('names the one that replaced it before a restore', async () => {
    const view = await openEditing({ memories: merged });
    await view.pick('memory-status', 'any');
    await open(view);
    assert.doesNotMatch(view.text(), note);
    for (const status of ['active', 'permanent']) {
      await view.pick('memory-pick-status', status);
      assert.match(view.text(), note, status);
    }
    await view.pick('memory-pick-status', 'archived');
    assert.doesNotMatch(view.text(), note);
    await view.click('memory-close');
    await open(view, 3);
    await view.pick('memory-pick-status', 'permanent');
    assert.doesNotMatch(view.text(), /replaced this one/);
  });

  test('is counted in the dialogs of Restore and Make permanent', async () => {
    const view = await openEditing({ memories: merged });
    await view.pick('memory-status', 'any');
    await view.check('memory-select-category:CONSTRAINTS');
    for (const key of ['memory-bulk-restore', 'memory-bulk-permanent']) {
      await view.click(key);
      assert.ok(view.asks()!.includes('Merged memories in this selection, each replaced by another memory: 2.'), key);
      await view.cancel();
    }
    await view.click('memory-bulk-archive');
    assert.doesNotMatch(view.asks()!.join(), /Merged memories/);
    await view.cancel();
    await view.click('memory-bulk-clear');
    await view.check('memory-select:3');
    await view.click('memory-bulk-restore');
    assert.doesNotMatch(view.asks()!.join(), /Merged memories/);
  });
});

describe('the status of selected memories', () => {
  const pickTwo = async (view: Opened) => {
    await view.check('memory-select:2');
    await view.check('memory-select:1');
  };
  const bar = (view: Opened) => view.byClass('bulk-action-bar')[0];

  test('shows the bar of the dashboard only with a selection', async () => {
    const view = await openEditing();
    assert.equal(bar(view), undefined);
    await view.check('memory-select:2');
    assert.match(view.text(), /1 selected Select all 3 visible/);
    assert.deepEqual(bar(view)!.findAll((element) => element.tagName === 'button').map((element) => element.textContent),
      ['Select all 3 visible', 'Archive', 'Restore', 'Make permanent', 'Delete', 'Clear']);
    assert.equal(view.byClass('slide-panel').length, 0, 'a checkbox does not open the memory');
    await view.click('memory-select-visible');
    assert.match(view.text(), /3 selected/);
    await view.click('memory-bulk-clear');
    assert.equal(bar(view), undefined);
    await view.check('memory-select-category:CONSTRAINTS');
    assert.match(view.text(), /2 selected/);
  });

  test('holds only memories of open categories, and a closed one has no checkbox', async () => {
    const view = await openEditing();
    await view.check('memory-select:3');
    await view.check('memory-select:2');
    await view.click('memory-category:CONSTRAINTS');
    assert.equal(view.byFocus('memory-select-category:CONSTRAINTS'), undefined);
    assert.ok(view.byFocus('memory-select-category:NAMING'), 'an open one has it');
    assert.match(view.text(), /1 selected/);
    await view.click('memory-category:CONSTRAINTS');
    assert.match(view.text(), /1 selected/, 'it does not come back');
    assert.equal((view.byFocus('memory-select:2') as unknown as { checked: boolean }).checked, false);
    await view.click('memory-bulk-archive');
    await view.confirm();
    assert.deepEqual(view.sent(), [['memory-status', { status: 'archived', entries: [{ id: 3, version: 'v3' }] }]]);
    await view.check('memory-select:2');
    await view.click('memory-collapse-all');
    assert.equal(bar(view), undefined);
  });

  test('asks with the number, the undo, and the effect, and sends nothing on Cancel', async () => {
    const view = await openEditing();
    await pickTwo(view);
    await view.click('memory-bulk-archive');
    assert.deepEqual(view.asks(), ['Archive selected memories: 2',
      'Archived memories are hidden from injection and can be restored later.',
      'Running sessions get a small update the next time they renew their prompt cache.']);
    await view.cancel();
    assert.deepEqual(view.sent(), []);
    assert.match(view.text(), /2 selected/);

    await view.click('memory-bulk-restore');
    assert.deepEqual(view.asks(), ['Restore selected memories: 2',
      'They become active. You can change the status back, but an expiry date that has passed is removed and cannot be restored here.',
      'Permanent memories in this selection that become active and can expire again: 1.',
      'Running sessions of this project and its workspace rebuild their memory block on the next turn (one prompt cache miss).']);
    await view.cancel();

    await view.click('memory-bulk-permanent');
    assert.deepEqual(view.asks(), ['Make selected memories permanent: 2',
      'Permanent memories never expire. Each expiry date is removed and cannot be restored here. You can change the status back.',
      'Running sessions of this project and its workspace rebuild their memory block on the next turn (one prompt cache miss).']);
    view.stored.memories = view.stored.memories.map((found) => found.id === 3 ? found : { ...found, status: 'permanent' });
    await view.confirm();
    assert.deepEqual(view.sent(), [['memory-status', { status: 'permanent', entries: [{ id: 2, version: 'v2' }, { id: 1, version: 'v1' }] }]]);
    assert.equal(bar(view), undefined, 'the selection is done with');
    assert.deepEqual(view.reread(), reads);
  });

  test('keeps the selection and says why when it is refused', async () => {
    const view = await openEditing();
    await pickTwo(view);
    view.writing.reply = refusal('changed');
    await view.click('memory-bulk-archive');
    await view.confirm();
    assert.match(view.messages().join(), /The entry changed after it was read\./);
    assert.match(view.text(), /2 selected/);
    assert.deepEqual(view.reread(), reads);
  });

  test('keeps a memory of a later page selected when it is refused', async () => {
    const view = await openEditing({ size: 2, memories: [5, 4, 3, 2, 1].map((id) => memory(id)) });
    await view.click('memory-more:CONSTRAINTS');
    await view.click('memory-more:CONSTRAINTS');
    await view.check('memory-select:1');
    view.writing.reply = refusal('changed');
    await view.click('memory-bulk-archive');
    await view.confirm();
    assert.match(view.text(), /1 selected/);
    assert.equal(view.byClass('memory-card').length, 5, 'the pages that were read are there again');
    assert.equal(view.byFocus('memory-more:CONSTRAINTS'), undefined);
  });

  test('drops the selection when a filter changes, and a memory that left the list', async () => {
    const view = await openEditing();
    await pickTwo(view);
    await view.pick('memory-status', 'any');
    assert.equal(bar(view), undefined);
    await pickTwo(view);
    view.stored.memories = view.stored.memories.filter((found) => found.id !== 1);
    // As the Refresh button does.
    await Promise.all(view.view.resources().map((resource) => resource.reload()));
    await settle();
    assert.match(view.text(), /1 selected/);
  });

  test('takes 200 at once and says so for more', async () => {
    const view = await openEditing({ memories: Array.from({ length: 201 }, (_, at) => memory(at + 1)) });
    await view.check('memory-select-category:CONSTRAINTS');
    assert.match(view.text(), /201 selected/);
    assert.match(view.text(), /Select 200 memories at most\./);
    for (const key of ['memory-bulk-archive', 'memory-bulk-restore', 'memory-bulk-permanent', 'memory-bulk-delete']) {
      await view.click(key);
      assert.equal(view.dialog(), undefined, key);
    }
  });

  const small = 'Running sessions get a small update the next time they renew their prompt cache.';
const effect = 'This page cannot undo the delete. A recovery copy of each memory is kept in the data folder of the service.';
  const rebuild = 'Running sessions of this project and its workspace rebuild their memory block on the next turn (one prompt cache miss).';

  test('deletes them after a dialog with the number, which starts on Cancel', async () => {
    const view = await openEditing();
    await pickTwo(view);
    assert.match(view.byFocus('memory-bulk-delete')!.className, /\bdanger\b/);
    await view.press('memory-bulk-delete');
    assert.deepEqual(view.asks(), ['Delete selected memories: 2', effect, small]);
    assert.equal(view.dialog()!.find((element) => element.getAttribute('data-focus') === 'confirm-yes')!.textContent, 'Delete 2');
    assert.equal((globalThis.document as unknown as { activeElement: { textContent: string } }).activeElement.textContent, 'Cancel');
    await view.cancel();
    assert.deepEqual(view.sent(), []);
    assert.match(view.text(), /2 selected/);

    await view.press('memory-bulk-delete');
    // What a read brings while the dialog is up is not what the user chose to delete.
    view.stored.memories = view.stored.memories.map((found) => ({ ...found, version: `new${found.id}` }));
    await Promise.all(view.view.resources().map((resource) => resource.reload()));
    await settle();
    view.reread();
    await view.confirm();
    assert.deepEqual(view.sent(), [['memory-bulk-delete', { entries: [{ id: 2, version: 'v2' }, { id: 1, version: 'v1' }] }]]);
    assert.equal(bar(view), undefined, 'the selection is done with');
    assert.equal(view.focused(), 'memory-search');
    assert.deepEqual(view.reread(), reads);
  });

  test('names the number of each project when the memories are of more than one', async () => {
    const view = await openEditing({ memories: [memory(3, { sourceName: 'api' }), memory(2, { sourceName: 'web' }),
      memory(1, { sourceName: 'web' }), memory(4, { project: 'git:def5678' })] });
    await view.check('memory-select-category:CONSTRAINTS');
    await view.click('memory-bulk-delete');
    assert.deepEqual(view.asks(), ['Delete selected memories: 4', 'api: 1', 'web: 2', 'git:def5678: 1', effect, small]);
  });

  test('says it for the archiving of more than 40 as well, counting no archived one', async () => {
    for (const [active, more] of [[40, []], [41, ['A session that has more than 40 of them in its memory block then rebuilds that block.']]] as const) {
      const view = await openEditing({ memories: Array.from({ length: 42 }, (_, at) => memory(at + 1, at < active ? {} : { status: 'archived' })) });
      await view.pick('memory-status', 'any');
      await view.check('memory-select-category:CONSTRAINTS');
      await view.click('memory-bulk-archive');
      assert.deepEqual(view.asks().slice(-1 - more.length),
        ['Running sessions get a small update the next time they renew their prompt cache.', ...more]);
    }
  });

  test('says that a session with more than 40 of them rebuilds its block, counting no archived one', async () => {
    const many = (active: number) => Array.from({ length: 42 }, (_, at) => memory(at + 1, at < active ? {} : { status: 'archived' }));
    for (const [active, more] of [[40, []], [41, ['A session that has more than 40 of them in its memory block then rebuilds that block.']]] as const) {
      const view = await openEditing({ memories: many(active) });
      await view.pick('memory-status', 'any');
      await view.check('memory-select-category:CONSTRAINTS');
      await view.click('memory-bulk-delete');
      assert.deepEqual(view.asks(), ['Delete selected memories: 42', effect, small, ...more]);
    }
  });

  test('says the same when all of them were archived', async () => {
    const view = await openEditing({ memories: [memory(2, { status: 'archived' }), memory(1, { status: 'archived' })] });
    await view.pick('memory-status', 'any');
    await view.check('memory-select-category:CONSTRAINTS');
    await view.click('memory-bulk-delete');
    assert.deepEqual(view.asks(), ['Delete selected memories: 2', effect, small]);
  });

  test('keeps every memory on screen and selected when the delete is refused, and says why', async () => {
    for (const [code, message] of [['changed', /The entry changed after it was read\. Nothing was changed\./],
      ['managed-project', /Magic Context manages this project itself\. Nothing was changed\./]] as const) {
      const view = await openEditing();
      await pickTwo(view);
      view.writing.reply = refusal(code);
      await view.press('memory-bulk-delete');
      await view.confirm();
      assert.match(view.messages().join(), message);
      assert.match(view.text(), /2 selected/);
      assert.ok(view.byFocus('memory:2') && view.byFocus('memory:1'));
    }
  });

  test('gives up the unsaved text of a deleted memory, and says that before', async () => {
    const view = await openEditing();
    await view.click('memory:2');
    await view.click('memory-edit');
    await view.type('memory-content', 'Typed for two');
    await view.click('memory-close');
    await pickTwo(view);
    await view.press('memory-bulk-delete');
    const note = 'Text that you typed for these memories and did not save is given up.';
    assert.ok(view.asks()!.includes(note));
    await view.cancel();
    assert.equal(view.dirty(), true);
    await view.press('memory-bulk-delete');
    view.stored.memories = view.stored.memories.filter((found) => found.id === 3);
    await view.confirm();
    assert.equal(view.dirty(), false);
    assert.equal(view.holds('Typed for two'), false);
    await view.check('memory-select:3');
    await view.click('memory-bulk-delete');
    assert.ok(!view.asks()!.includes(note));
  });

  test('closes the panel of a deleted memory', async () => {
    const view = await openEditing();
    await pickTwo(view);
    await view.click('memory:2');
    await view.press('memory-bulk-delete');
    view.stored.memories = view.stored.memories.filter((found) => found.id === 3);
    await view.confirm();
    assert.equal(view.byClass('slide-panel').length, 0);
  });

  test('has its texts in every language', () => {
    for (const locale of supportedLocales) {
      for (const key of Object.keys(copy.en).filter((name) => name.startsWith('memory'))) {
        assert.ok(copy[locale][key as keyof typeof copy.en], `${locale} ${key}`);
      }
    }
    assert.ok(envelope);
  });
});
