import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { compartment, compartmentPage, detail, openSession, row } from './dashboard-session-harness.js';
import { envelope, settle, type Ask } from './dashboard-view-harness.js';

const message = (id: number, over: object = {}) => ({
  id: `msg_${String(id).padStart(24, '0')}`, time: '2026-03-02T09:05:00.000', role: id % 2 ? 'user' : 'assistant',
  text: `words ${id}`, cut: false, compartment: null, ...over,
});
const messagePage = (messages: object[] | null, older: string | null = null, over: object = {}) => ({ ...envelope, session: row.id, messages, older, ...over });

const answers = {
  '/dashboard/sessions/detail': () => detail({ messagesCount: 7 }),
  '/dashboard/sessions/compartments': () => compartmentPage([compartment(1, { startMessage: 1, endMessage: 2, title: 'Start <i>work</i>' })]),
  '/dashboard/sessions/messages': (query: Record<string, string>) => query.before
    ? messagePage([message(1, { compartment: 1 }), message(2, { compartment: 1 })])
    : messagePage([message(3), message(4, { text: '<img src=x onerror=alert(1)>', cut: true }), message(5, { role: 'tool' })], 'msg_before'),
};

const texts = (view: Awaited<ReturnType<typeof openSession>>) => view.byClass('mcp-message-text').map((element) => element.textContent);
const reads = (asked: Ask[]) => asked.map((ask) => ask.path.replace('/dashboard/sessions/', ''));

describe('dashboard session messages', () => {
  test('reads messages only when the Messages tab is opened', async () => {
    const view = await openSession(answers);
    assert.deepEqual(view.byClass('tab-pill').map((tab) => tab.textContent),
      ['Compartments (2)', 'Messages (7)', 'Facts (0)', 'Notes (2)', 'Historian (0)', 'Meta']);
    assert.ok(!view.asked().some((ask) => ask.path.endsWith('/messages')));
    await view.click('part:messages');
    assert.deepEqual(view.asked(), [{ path: '/dashboard/sessions/messages', query: { session: row.id } }]);
  });

  test('shows role, time, ID, and text, as text only', async () => {
    const view = await openSession(answers);
    await view.click('part:messages');
    assert.deepEqual(texts(view), ['words 3', '<img src=x onerror=alert(1)>', 'words 5']);
    assert.match(view.text(), /user Mar 2 09:05 msg_00000000000… words 3/);
    assert.match(view.text(), /This text is cut\./);
    assert.equal(view.byClass('id-text').at(-1)!.getAttribute('title'), message(5).id);
    assert.deepEqual(view.byClass('mcp-role').map((pill) => pill.className.split(' ').at(-1)), ['blue', 'green', 'purple']);
  });

  test('reads older messages on request and keeps them in order under their compartment', async () => {
    const view = await openSession(answers);
    await view.click('part:messages');
    view.asked();
    await view.click('messages-older');
    assert.deepEqual(view.asked(), [{ path: '/dashboard/sessions/messages', query: { session: row.id, before: 'msg_before' } }]);
    assert.equal(view.byFocus('messages-older'), undefined, 'there is no older page');
    assert.deepEqual(texts(view), ['words 3', '<img src=x onerror=alert(1)>', 'words 5'], 'a compartment is closed');
    assert.match(view.text(), /#1 Start <i>work<\/i> 2 msgs · ordinals 1-2 ▶ click to show compartment messages/);
    await view.click('message-compartment:1');
    assert.deepEqual(texts(view), ['words 1', 'words 2', 'words 3', '<img src=x onerror=alert(1)>', 'words 5']);
    await view.click('message-compartment:1');
    assert.equal(texts(view).length, 3);
  });

  // The older messages go in above what is on screen, so the page has to scroll by their height.
  test('keeps what was on screen in its place when older messages arrive', async () => {
    const view = await openSession(answers);
    await view.click('part:messages');
    const scrolled = { scrollTop: 40, get scrollHeight() { return 100 * view.byClass('card').length; } };
    Object.assign(document, { scrollingElement: scrolled });
    const height = scrolled.scrollHeight;
    await view.click('messages-older');
    assert.ok(scrolled.scrollHeight > height, 'the older messages made the page higher');
    assert.equal(scrolled.scrollTop, 40 + scrolled.scrollHeight - height);
  });

  test('does not scroll by a group that the user opened while older messages were on the way', async () => {
    const view = await openSession({ ...answers, '/dashboard/sessions/messages': (query) => query.before
      ? messagePage([message(1), message(2)])
      : messagePage([message(3, { compartment: 2 }), message(4, { compartment: 2 }), message(5)], 'msg_before') });
    await view.click('part:messages');
    const scrolled = { scrollTop: 40, get scrollHeight() { return 100 * view.byClass('card').length; } };
    Object.assign(document, { scrollingElement: scrolled });
    view.hold();
    await view.click('messages-older');
    await view.click('message-compartment:2');
    const opened = scrolled.scrollHeight;
    await view.release();
    assert.ok(scrolled.scrollHeight > opened, 'the older messages made the page higher');
    assert.equal(scrolled.scrollTop, 40 + scrolled.scrollHeight - opened);
  });

  // Above 600 px the content beside the menu scrolls, and the document does not. See styles-frame.ts.
  for (const [name, opened] of [['', false], [', also with a group that the user opens meanwhile', true]] as const) {
    test(`keeps what was on screen in its place on a wide page${name}`, async () => {
      const view = await openSession({ ...answers, '/dashboard/sessions/messages': (query) => query.before
        ? messagePage([message(1), message(2)])
        : messagePage([message(3, { compartment: 2 }), message(4, { compartment: 2 }), message(5)], 'msg_before') });
      await view.click('part:messages');
      const content = { scrollTop: 40, get scrollHeight() { return 100 * view.byClass('card').length; } };
      const outer = { scrollTop: 0, scrollHeight: 800 };
      Object.assign(document, { scrollingElement: outer, querySelector: (selector: string) => selector === '.mc-content' ? content : null });
      Object.assign(globalThis, { getComputedStyle: () => ({ overflowY: 'auto' }) });
      view.hold();
      await view.click('messages-older');
      if (opened) await view.click('message-compartment:2');
      const height = content.scrollHeight;
      await view.release();
      assert.ok(content.scrollHeight > height, 'the older messages made the content higher');
      assert.equal(content.scrollTop, 40 + content.scrollHeight - height);
      assert.equal(outer.scrollTop, 0);
    });
  }

  // Up to 600 px the content is on the page too, but it does not scroll: the document does.
  test('keeps what was on screen in its place on a narrow page, where the content does not scroll', async () => {
    const view = await openSession(answers);
    await view.click('part:messages');
    const outer = { scrollTop: 40, get scrollHeight() { return 100 * view.byClass('card').length; } };
    const content = { scrollTop: 0, scrollHeight: 800 };
    Object.assign(document, { scrollingElement: outer, querySelector: (selector: string) => selector === '.mc-content' ? content : null });
    Object.assign(globalThis, { getComputedStyle: () => ({ overflowY: 'visible' }) });
    const height = outer.scrollHeight;
    await view.click('messages-older');
    assert.ok(outer.scrollHeight > height, 'the older messages made the page higher');
    assert.deepEqual([outer.scrollTop, content.scrollTop], [40 + outer.scrollHeight - height, 0]);
  });

  test('says when there is no message and when messages cannot be read', async () => {
    const empty = await openSession({ ...answers, '/dashboard/sessions/messages': () => messagePage([]) });
    await empty.click('part:messages');
    assert.match(empty.text(), /💬 No messages/);
    const unreadable = await openSession({ ...answers, '/dashboard/sessions/messages': () => messagePage(null, null, { state: 'unsupported' }) });
    await unreadable.click('part:messages');
    assert.match(unreadable.text(), /Unavailable: this page cannot read the form/);
    assert.doesNotMatch(unreadable.text(), /No messages/);
  });

  test('keeps the messages on screen when an older page fails', async () => {
    const view = await openSession({ ...answers, '/dashboard/sessions/messages': (query) => query.before ? null : answers['/dashboard/sessions/messages'](query) });
    await view.click('part:messages');
    await view.click('messages-older');
    assert.equal(texts(view).length, 3);
    assert.match(view.text(), /Unavailable/);
    assert.ok(view.byFocus('messages-older'), 'the user can try again');
  });

  for (const [name, leave] of [
    ['another part is selected', async (view: Awaited<ReturnType<typeof openSession>>) => view.click('part:facts')],
    ['the session is left', async (view: Awaited<ReturnType<typeof openSession>>) => view.click('session-back')],
    ['the page is left', async (view: Awaited<ReturnType<typeof openSession>>) => { view.view.leave!(); await settle(); }],
  ] as const) {
    test(`forgets the message text when ${name}`, async () => {
      const view = await openSession(answers);
      await view.click('part:messages');
      await leave(view);
      assert.doesNotMatch(view.root().text, /words|onerror/);
    });
  }

  test('reads the messages again when the user comes back to the tab', async () => {
    const view = await openSession(answers);
    await view.click('part:messages');
    await view.click('part:compartments');
    view.asked();
    await view.click('part:messages');
    assert.deepEqual(reads(view.asked()), ['messages']);
  });

  test('drops an answer that arrives after the session was left', async () => {
    const view = await openSession(answers);
    view.hold();
    await view.click('part:messages');
    await view.click('session-back');
    await view.release();
    await settle();
    assert.doesNotMatch(view.root().text, /words|onerror/);
  });
});
