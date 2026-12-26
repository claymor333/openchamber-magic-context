import assert from 'node:assert/strict';
import { afterEach, describe, mock, test } from 'node:test';
import { openEditing, type Opened } from './dashboard-memory-editing-harness.js';

afterEach(() => mock.timers.reset());

const open = async (view: Opened, id = 2) => view.click(`memory:${id}`);
const gone = (view: Opened) => { view.stored.memories = view.stored.memories.filter((found) => found.id !== 2); };

describe('deleting a memory', () => {
  test('has no button while editing is off, for one memory or for several', async () => {
    const off = await openEditing({ editing: false });
    assert.equal(off.byFocus('memory-select:2'), undefined);
    assert.equal(off.byFocus('memory-bulk-delete'), undefined);
    await open(off);
    assert.equal(off.byFocus('memory-delete'), undefined);
  });

  test('asks in a dialog that names it, and sends nothing on Cancel', async () => {
    const view = await openEditing();
    await open(view);
    await view.click('memory-delete');
    assert.deepEqual(view.asks(), ['Delete memory #2',
      'It cannot be undone here. The old entry is kept in a recovery copy.',
      'Running sessions get a small update the next time they renew their prompt cache.']);
    await view.cancel();
    assert.deepEqual(view.sent(), []);
    assert.equal(view.byClass('slide-panel').length, 1);
  });

  test('closes the panel and reads the list again', async () => {
    const view = await openEditing();
    await open(view);
    await view.click('memory-delete');
    gone(view);
    await view.confirm();
    assert.deepEqual(view.sent(), [['memory-delete', { id: 2, version: 'v2' }]]);
    assert.deepEqual(view.byClass('slide-panel'), []);
    assert.equal(view.byFocus('memory:2'), undefined);
  });

  test('stays in the panel with why it was refused', async () => {
    const view = await openEditing();
    await open(view);
    view.writing.reply = { status: 409, body: JSON.stringify({ error: 'changed' }) };
    await view.click('memory-delete');
    await view.confirm();
    assert.match(view.messages().join(), /The entry changed after it was read\./);
    assert.equal(view.byClass('slide-panel').length, 1);
  });

  test('gives up the text that was not saved for it', async () => {
    const view = await openEditing();
    await open(view);
    await view.click('memory-edit');
    await view.type('memory-content', 'Half typed');
    assert.equal(view.dirty(), true);
    await view.click('memory-delete');
    gone(view);
    await view.confirm();
    assert.equal(view.dirty(), false);
  });
});
