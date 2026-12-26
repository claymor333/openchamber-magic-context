// The button on the Config view that removes the kept copies.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { configView } from '../dashboard/controller-config.js';
import { openView, settle } from './dashboard-view-harness.js';
import type { FakeElement } from './fake-dom.js';

const envelope = { schemaVersion: 1 as const, observedAt: '2026-01-01T00:00:00.000Z', state: 'ready' as const };

/** The Config view with `copies` kept, or with an editing state that cannot be read for null. */
const open = async (copies: number | null, editing = false) => {
  const service = { copies };
  const page = await openView(configView, ({ path }) => path === '/dashboard/editing' && service.copies !== null
    ? { ...envelope, editing, copies: service.copies }
    : null);
  const body = () => (document as unknown as { body: FakeElement }).body;
  const inDialog = (key: string) => body().find((element) => element.getAttribute('data-focus') === key);
  return { page, service, inDialog };
};

describe('the button that removes the kept copies', () => {
  test('is not there without copies, so the page is as it was, also when the state cannot be read', async () => {
    for (const copies of [0, null]) {
      const { page } = await open(copies);
      assert.equal(page.byFocus('recovery-clear'), undefined);
      assert.doesNotMatch(page.text(), /cop(y|ies)/i);
      // A failed read of the editing state does not mark the view as old.
      assert.deepEqual(page.view.resources().map((resource) => resource.failure).filter(Boolean), ['error']);
    }
  });

  test('is there when something is kept, also while editing is off', async () => {
    const { page } = await open(3);
    assert.ok(page.byFocus('recovery-clear'));
    assert.match(page.text(), /kept: 3/);
    assert.match(page.byFocus('recovery-clear')!.className, /\bbtn\b/);
  });

  test('asks first, and sends nothing on Cancel', async () => {
    const { page, inDialog } = await open(3);
    await page.click('recovery-clear');
    assert.ok(inDialog('confirm-no'));
    inDialog('confirm-no')!.emit('click');
    await settle();
    assert.deepEqual(page.posted, []);
  });

  test('removes them once after the confirmation, and then goes away', async () => {
    const { page, service, inDialog } = await open(3);
    await page.click('recovery-clear');
    service.copies = 0;
    inDialog('confirm-yes')!.emit('click');
    await settle();
    assert.deepEqual(page.posted, [{ path: '/dashboard/write/recovery-clear', body: '{}' }]);
    assert.equal(page.byFocus('recovery-clear'), undefined);
  });

  test('says when they could not be removed', async () => {
    const { page, inDialog } = await open(3);
    page.writing.reply = { status: 500, body: '{"error":"clear-failed"}' };
    await page.click('recovery-clear');
    inDialog('confirm-yes')!.emit('click');
    await settle();
    assert.match(page.text(), /Not all copies could be deleted/);
    assert.ok(page.byFocus('recovery-clear'));
  });
});
