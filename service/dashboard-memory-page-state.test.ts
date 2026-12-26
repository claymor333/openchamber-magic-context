// What the Memories tab keeps, shows, and focuses around a write.
import assert from 'node:assert/strict';
import { afterEach, describe, mock, test } from 'node:test';
import { openEditing, settle, type Opened } from './dashboard-memory-editing-harness.js';

afterEach(() => mock.timers.reset());

const refusal = (code: string, status = 409) => ({ status, body: JSON.stringify({ error: code }) });
const open = async (view: Opened, id = 2) => view.press(`memory:${id}`);
const box = (view: Opened) => view.byFocus('memory-content') as unknown as { value: string; readOnly?: boolean } | undefined;
const gone = (view: Opened, id = 2) => { view.stored.memories = view.stored.memories.filter((found) => found.id !== id); };
const type = async (view: Opened, text: string) => {
  await view.press('memory-edit');
  await view.type('memory-content', text);
};
/** Makes the next write wait, and returns what answers it. */
const holdWrite = (view: Opened) => {
  let answer: (reply: object) => void = () => undefined;
  view.writing.reply = new Promise((resolve) => { answer = resolve; }) as never;
  return async (reply: object = { status: 200, body: '{"done":true}' }) => {
    answer(reply);
    await settle();
  };
};

describe('text typed around a save', () => {
  test('is in a read-only box while the save runs, and Cancel does nothing then', async () => {
    const view = await openEditing();
    await open(view);
    await type(view, 'Sent text');
    const answer = holdWrite(view);
    await view.press('memory-save');
    assert.equal(box(view)!.readOnly, true);
    await view.press('memory-edit-cancel');
    assert.equal(box(view)!.value, 'Sent text');
    assert.equal(view.dirty(), true);
    await answer(refusal('database-busy', 503));
    assert.equal(box(view)!.readOnly, false);
  });

  test('is read-only also in a panel that is opened again while the save runs', async () => {
    const view = await openEditing();
    await open(view);
    await type(view, 'Sent text');
    const answer = holdWrite(view);
    await view.press('memory-save');
    await view.press('memory-close');
    await open(view);
    assert.equal(box(view)!.readOnly, true);
    await answer();
  });

  test('is not lost in another editor by the answer of an earlier save', async () => {
    const view = await openEditing();
    await open(view);
    await type(view, 'Sent text');
    const answer = holdWrite(view);
    await view.press('memory-save');
    await view.press('memory-close');
    await open(view, 3);
    await view.press('memory-edit');
    await answer();
    assert.equal(box(view)?.value, 'Fact 3');
  });
});

describe('a confirmed action while a different write runs', () => {
  const busy = /The service is busy\. Nothing was changed\. Try again\./;

  test('is not sent, and says so', async () => {
    const view = await openEditing();
    await open(view);
    await type(view, 'Sent text');
    const answer = holdWrite(view);
    await view.press('memory-save');
    view.sent();
    await view.press('memory-delete');
    await view.confirm();
    assert.deepEqual(view.sent(), []);
    assert.match(view.messages().join(), busy);
    await answer();
    assert.match(view.messages().join(), busy, 'it stays after the other one is done');
  });

  test('says nothing for the same action sent again', async () => {
    const view = await openEditing();
    await open(view);
    await view.pick('memory-pick-status', 'permanent');
    const answer = holdWrite(view);
    for (let click = 0; click < 4; click += 1) await view.press('memory-apply-status');
    assert.equal(view.sent().length, 1);
    assert.deepEqual(view.messages(), []);
    await answer();
  });
});

describe('after the user left', () => {
  for (const [way, key] of [['the tab', 'project-tab:sessions'], ['the project', 'project-back']] as const) {
    test(`${way}, no stored text is on the page, also with an editor that was open without a change`, async () => {
      const view = await openEditing();
      await open(view);
      await view.press('memory-edit');
      assert.equal(view.holds('Fact 2'), true);
      // The element of the tab, which the next visit shows again when it is the same page.
      const tab = view.byClass('mcp-memories')[0]!;
      await view.press(key);
      assert.equal(view.holds('Fact 2'), false);
      assert.deepEqual(tab.findAll((element) => element.textContent.includes('Fact') || element.value.includes('Fact')), []);
      assert.equal(view.dirty(), false);
    });

    test(`${way}, a late answer reads no memory`, async () => {
      const view = await openEditing();
      await open(view);
      await type(view, 'Sent text');
      const answer = holdWrite(view);
      await view.press('memory-save');
      await view.press(key);
      view.asked();
      await answer();
      assert.deepEqual(view.reread(), []);
      assert.equal(view.holds('Fact'), false);
    });
  }
});

describe('a filter', () => {
  test('leaves the reason of a refusal on the page', async () => {
    const view = await openEditing();
    await view.check('memory-select:2');
    view.writing.reply = refusal('changed');
    await view.press('memory-bulk-archive');
    await view.confirm();
    await view.pick('memory-status', 'any');
    assert.match(view.messages().join(), /The entry changed after it was read\./);
    await view.pick('memory-category', 'NAMING');
    assert.match(view.messages().join(), /The entry changed after it was read\./);
  });

  /** Types in memory 2, closes its panel, and picks the other category. */
  const hide = async () => {
    const view = await openEditing();
    await open(view);
    await type(view, 'Typed, not saved');
    await view.press('memory-close');
    assert.equal(view.byFocus('memory-content:2'), undefined, 'its card is there');
    await view.pick('memory-category', 'NAMING');
    return view;
  };

  test('that hides a memory leaves its unsaved text, which can be saved', async () => {
    const view = await hide();
    assert.match(view.text(), /Memory #2 is not saved/);
    assert.equal(view.byFocus('memory-content:2')!.value, 'Typed, not saved');
    await view.type('memory-content:2', 'Typed, then changed');
    view.writing.reply = refusal('changed');
    await view.press('memory-save:2');
    assert.deepEqual(view.sent(), [['memory-content', { id: 2, version: 't2', content: 'Typed, then changed' }]]);
    assert.match(view.messages().join(), /The text of this memory changed after your edit began\./);
    assert.equal(view.byFocus('memory-content:2')!.value, 'Typed, then changed');
    view.writing.reply = { status: 200, body: '{"done":true}' };
    await view.press('memory-save:2');
    assert.equal(view.byFocus('memory-content:2'), undefined);
    assert.equal(view.dirty(), false);
  });

  test('that hides a memory leaves its unsaved text, which can be given up', async () => {
    const view = await hide();
    await view.press('memory-edit-cancel:2');
    assert.equal(view.byFocus('memory-content:2'), undefined);
    assert.equal(view.dirty(), false);
  });

  test('that shows the card again takes the unsaved text back to it', async () => {
    const view = await hide();
    await view.pick('memory-category', '');
    assert.equal(view.byFocus('memory-content:2'), undefined);
    await open(view);
    assert.equal(box(view)!.value, 'Typed, not saved');
  });

  test('leaves unsaved text on the page also after the project was opened again', async () => {
    const view = await hide();
    await view.press('project-back');
    assert.equal(view.holds('Typed'), false);
    await view.press('project:git:abc1234');
    await view.press('project-tab:memories');
    gone(view);
    await view.press('memory-collapse-all');
    assert.equal(view.byFocus('memory-content:2')!.value, 'Typed, not saved');
  });
});

describe('a text that was not saved', () => {
  test('is gone with Cancel, also in a panel that was closed in between', async () => {
    const view = await openEditing();
    await open(view);
    await type(view, 'Draft');
    await view.press('memory-close');
    await open(view);
    await view.press('memory-edit-cancel');
    assert.equal(box(view), undefined);
  });
});

describe('the keyboard focus', () => {
  test('goes to the box for Edit Content, and back after Cancel', async () => {
    const view = await openEditing();
    await open(view);
    await view.press('memory-edit');
    assert.equal(view.focused(), 'memory-content');
    await view.press('memory-edit-cancel');
    assert.equal(view.focused(), 'memory-edit');
  });

  test('goes to Close after Save, and to Edit Content once the list is read anew', async () => {
    const view = await openEditing();
    await open(view);
    await type(view, 'Better');
    view.hold();
    await view.press('memory-save');
    assert.equal(view.focused(), 'memory-close');
    view.stored.memories = view.stored.memories.map((found) => found.id === 2 ? { ...found, content: 'Better', version: 'w2' } : found);
    await view.release();
    assert.equal(view.focused(), 'memory-edit');
  });

  test('stays on Save after a refusal', async () => {
    const view = await openEditing();
    await open(view);
    await type(view, 'Better');
    view.writing.reply = refusal('duplicate');
    await view.press('memory-save');
    assert.equal(view.focused(), 'memory-save');
  });

  test('goes to the category menu after Apply', async () => {
    const view = await openEditing();
    await open(view);
    await view.pick('memory-pick-category', 'NAMING');
    view.stored.memories = view.stored.memories.map((found) => found.id === 2 ? { ...found, category: 'NAMING', version: 'w2' } : found);
    await view.press('memory-apply-category');
    assert.equal(view.focused(), 'memory-pick-category');
  });

  test('goes to the search box when an archived memory leaves the list', async () => {
    const view = await openEditing();
    await open(view);
    await view.press('memory-archive');
    gone(view);
    await view.press('memory-archive');
    assert.equal(view.focused(), 'memory-search');
  });

  test('goes back to Delete after Cancel, and to the search box after the delete', async () => {
    const view = await openEditing();
    await open(view);
    await view.press('memory-delete');
    await view.cancel();
    assert.equal(view.focused(), 'memory-delete');
    await view.press('memory-delete');
    gone(view);
    await view.confirm();
    assert.equal(view.focused(), 'memory-search');
  });

  test('goes to the search box when the bar of the selection goes away', async () => {
    const view = await openEditing();
    await view.check('memory-select:2');
    await view.press('memory-bulk-clear');
    assert.equal(view.focused(), 'memory-search');
    await view.check('memory-select:2');
    await view.press('memory-bulk-archive');
    await view.confirm();
    assert.equal(view.focused(), 'memory-search');
  });

  test('goes to the checkbox of all when the link to select the shown ones goes away', async () => {
    const view = await openEditing();
    await view.check('memory-select:2');
    await view.press('memory-select-visible');
    assert.equal(view.focused(), 'memory-select-all');
  });

  test('goes to Close when the controls of the panel go away', async () => {
    const view = await openEditing();
    await open(view);
    await view.pick('memory-pick-category', 'NAMING');
    view.writing.reply = refusal('editing-off', 403);
    view.stored.editing = false;
    await view.press('memory-apply-category');
    assert.equal(view.byFocus('memory-apply-category'), undefined);
    assert.equal(view.focused(), 'memory-close');
  });
});

describe('the reason of a refusal', () => {
  /** The message stands in the same block as the control of this key, where the user looks. */
  const beside = (view: Opened, block: string, key: string) => {
    assert.equal(view.byClass('mcp-write-message').length, 1);
    const holds = view.byClass(block).filter((found) => found.findAll((element) => element.getAttribute('data-focus') === key).length);
    assert.equal(holds.length, 1, `a ${block} with ${key}`);
    assert.equal(holds[0]!.findAll((element) => String(element.className).includes('mcp-write-message')).length, 1, `beside ${key}`);
  };
  const refused = async () => {
    const view = await openEditing();
    await open(view);
    view.writing.reply = refusal('changed');
    return view;
  };

  test('stands under Save', async () => {
    const view = await refused();
    await type(view, 'Sent text');
    await view.press('memory-save');
    beside(view, 'mcp-text-actions', 'memory-save');
  });

  test('stands by the category menu', async () => {
    const view = await refused();
    await view.pick('memory-pick-category', 'NAMING');
    await view.press('memory-apply-category');
    beside(view, 'mcp-edit', 'memory-pick-category');
  });

  test('stands by the status menu', async () => {
    const view = await refused();
    await view.pick('memory-pick-status', 'permanent');
    await view.press('memory-apply-status');
    await view.press('memory-apply-status');
    beside(view, 'mcp-edit', 'memory-pick-status');
  });

  test('stands at the top of the panel when its controls are gone', async () => {
    const view = await refused();
    await type(view, 'Sent text');
    view.writing.reply = refusal('editing-off', 403);
    view.stored.editing = false;
    await view.press('memory-save');
    assert.equal(view.byFocus('memory-save'), undefined);
    assert.equal(view.byClass('mcp-write-message').length, 1);
    const panel = view.byClass('slide-panel')[0]!;
    assert.match(String(panel.children[1]!.className), /mcp-write-message/, 'right under the title');
  });

  test('stands by Archive and Delete', async () => {
    const view = await refused();
    await view.press('memory-archive');
    await view.press('memory-archive');
    beside(view, 'mcp-panel-actions', 'memory-archive');
    await view.press('memory-delete');
    await view.confirm();
    beside(view, 'mcp-panel-actions', 'memory-delete');
  });
});
