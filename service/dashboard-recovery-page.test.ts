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

  const deleteAll = async () => {
    const opened = await open(3);
    (document as unknown as { body: FakeElement }).body.append(opened.page.view.element as unknown as FakeElement);
    opened.page.byFocus('recovery-clear')!.focus();
    await opened.page.click('recovery-clear');
    opened.service.copies = 0;
    opened.inDialog('confirm-yes')!.emit('click');
    await settle();
    const statuses = () => (opened.page.view.element as unknown as FakeElement)
      .findAll((element) => element.getAttribute('role') === 'status' && element.getAttribute('data-focus') === 'recovery-done');
    return { ...opened, statuses };
  };

  test('says that they were removed, and puts the focus on that line', async () => {
    const { page, statuses } = await deleteAll();
    assert.equal(page.byFocus('recovery-clear'), undefined);
    assert.equal(statuses().length, 1);
    assert.match(statuses()[0]!.textContent, /recovery copies and settings backups were deleted/);
    assert.equal(document.activeElement, statuses()[0]);
    assert.equal(statuses()[0]!.getAttribute('tabindex'), '-1');
  });

  test('keeps that line while the view is open, also after another read', async () => {
    const { page, statuses } = await deleteAll();
    page.view.render();
    await settle();
    page.view.render();
    assert.equal(statuses().length, 1);
    assert.equal(document.activeElement, statuses()[0]);
  });

  test('drops that line when the user leaves the view', async () => {
    const { page, statuses } = await deleteAll();
    page.view.leave!();
    page.view.render();
    await settle();
    assert.equal(statuses().length, 0);
    assert.doesNotMatch(page.text(), /recovery copies and settings backups were deleted/);
  });

  test('says nothing and takes no focus when the view was left while they were removed', async () => {
    const { page, service, inDialog } = await open(3);
    (document as unknown as { body: FakeElement }).body.append(page.view.element as unknown as FakeElement);
    await page.click('recovery-clear');
    service.copies = 0;
    inDialog('confirm-yes')!.emit('click');
    page.view.leave!();
    await settle();
    page.view.render();
    assert.doesNotMatch(page.text(), /recovery copies and settings backups were deleted/);
    assert.notEqual((document.activeElement as unknown as FakeElement | null)?.getAttribute?.('data-focus'), 'recovery-done');
  });

  /** The service deletes the copies, and no answer comes back. */
  const unanswered = async () => {
    const opened = await open(3);
    (document as unknown as { body: FakeElement }).body.append(opened.page.view.element as unknown as FakeElement);
    opened.page.byFocus('recovery-clear')!.focus();
    await opened.page.click('recovery-clear');
    const lost = Promise.reject(new Error('no answer'));
    lost.catch(() => undefined);
    opened.page.writing.wait = lost;
    opened.service.copies = 0;
    opened.inDialog('confirm-yes')!.emit('click');
    await settle();
    const alerts = () => (opened.page.view.element as unknown as FakeElement).findAll((element) => element.getAttribute('role') === 'alert');
    return { ...opened, alerts };
  };

  test('says that the result of a delete is unknown when no answer comes, also when nothing is kept now', async () => {
    const { page, alerts } = await unanswered();
    assert.equal(page.byFocus('recovery-clear'), undefined);
    assert.equal(alerts().length, 1);
    assert.match(alerts()[0]!.textContent, /No answer came, so the result is unknown/);
    // The button went away with the copies, so the focus goes to that line.
    assert.equal(document.activeElement, alerts()[0]);
  });

  test('moves the focus to that line also when the new count arrives after the answer', async () => {
    const opened = await open(3);
    (document as unknown as { body: FakeElement }).body.append(opened.page.view.element as unknown as FakeElement);
    opened.page.byFocus('recovery-clear')!.focus();
    await opened.page.click('recovery-clear');
    opened.page.writing.reply = { status: 504, body: '' };
    opened.service.copies = 0;
    opened.page.hold('/dashboard/editing');
    opened.inDialog('confirm-yes')!.emit('click');
    await settle();
    assert.equal((document.activeElement as unknown as FakeElement).getAttribute('data-focus'), 'recovery-clear');
    await opened.page.release();
    assert.equal(opened.page.byFocus('recovery-clear'), undefined);
    assert.equal((document.activeElement as unknown as FakeElement).getAttribute('data-focus'), 'recovery-failed');
    assert.match(opened.page.text(), /No answer came/);
  });

  test('forgets that line when the user leaves the view, also after new copies', async () => {
    const { page, service, alerts } = await unanswered();
    page.view.leave!();
    service.copies = 1;
    await Promise.all(page.view.resources().map((resource) => resource.reload()));
    page.view.render();
    assert.ok(page.byFocus('recovery-clear'));
    assert.equal(alerts().length, 0);
  });

  /** A delete that waits, while the user goes to a field of the page. */
  const moved = async (reply: { status: number; body: string }) => {
    const opened = await open(3);
    const body = (document as unknown as { body: FakeElement }).body;
    const field = (document as unknown as { createElement: (tag: string) => FakeElement }).createElement('input');
    field.setAttribute('data-focus', 'some-field');
    body.append(opened.page.view.element as unknown as FakeElement, field);
    opened.page.byFocus('recovery-clear')!.focus();
    await opened.page.click('recovery-clear');
    let answer = (): void => undefined;
    opened.page.writing.wait = new Promise<void>((resolve) => { answer = resolve; });
    opened.page.writing.reply = reply;
    opened.service.copies = 0;
    opened.inDialog('confirm-yes')!.emit('click');
    await settle();
    field.focus();
    answer();
    await settle();
    return { ...opened, field };
  };

  for (const [how, reply, said] of [
    ['worked', { status: 200, body: '{"done":true}' }, /were deleted/],
    ['has no known result', { status: 504, body: '' }, /No answer came/],
  ] as const) {
    test(`leaves the focus in a field that the user went to while a delete that ${how} was running`, async () => {
      const { page, field } = await moved(reply);
      assert.match(page.text(), said);
      assert.equal(document.activeElement, field);
    });
  }

  test('shows no copies after a delete that worked, until a newer count arrives', async () => {
    const { page, service, inDialog } = await open(3);
    await page.click('recovery-clear');
    service.copies = 0;
    page.hold('/dashboard/editing');
    inDialog('confirm-yes')!.emit('click');
    await settle();
    assert.equal(page.byFocus('recovery-clear'), undefined);
    assert.doesNotMatch(page.text(), /kept: 3/);
    assert.match(page.text(), /were deleted/);
    // A change after the delete keeps a new copy.
    service.copies = 1;
    await page.release();
    assert.match(page.text(), /kept: 1/);
  });
});
