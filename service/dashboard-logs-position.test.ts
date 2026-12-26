// The text of a long log entry scrolls in its own box. A new read draws the list again.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { logsView } from '../dashboard/controller-logs.js';
import { envelope, openView, settle } from './dashboard-view-harness.js';

const entry = (id: number) => ({ id, key: `k${id}`, at: null, level: null, component: 'plugin', session: null, text: `long entry ${id}`, truncated: false });

describe('the position in a long log entry', () => {
  test('stays when a read brings a new entry', async () => {
    let entries = [entry(1), entry(2)];
    const view = await openView(logsView, () => ({ ...envelope, path: '/tmp/log', cursor: null, reset: true, skipped: false, entries }));
    view.byClass('mc-log-text')[1]!.scrollTop = 80;
    entries = [entry(1), entry(2), entry(3)];
    await Promise.all(view.view.resources().map((resource) => resource.reload()));
    await settle();
    assert.deepEqual(view.byClass('mc-log-text').map((text) => text.textContent), ['long entry 1', 'long entry 2', 'long entry 3']);
    assert.equal(view.byClass('mc-log-text')[1]!.scrollTop, 80);
  });
});
