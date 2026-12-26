import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { detail, openSession, row } from './dashboard-session-harness.js';
import { envelope, type Ask } from './dashboard-view-harness.js';

const page = (key: 'facts' | 'notes', entries: object[] | null, over: object = {}) => ({ ...envelope, offset: 0, hasMore: false, truncated: false, [key]: entries, ...over });
const fact = (id: number, category: string, content: string, cut = false) => ({ id, category, content, createdAt: null, updatedAt: null, cut });
const note = (id: number, over: object = {}) => ({
  id, type: 'session', status: 'active', content: `Note ${id}`, surfaceCondition: null, createdAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
  updatedAt: null, lastCheckedAt: null, readyAt: null, readyReason: null, cut: false, ...over,
});

const answers = {
  '/dashboard/sessions/detail': () => detail({ factCount: 3, noteCount: 1, smartNoteCount: 2 }),
  '/dashboard/sessions/facts': () => page('facts', [fact(1, 'CONSTRAINTS', 'first rule'), fact(2, 'CONSTRAINTS', 'second <b>rule</b>', true), fact(3, 'NAMING', 'a name')]),
  '/dashboard/sessions/notes': (query: Record<string, string>) => query.smart === '1'
    ? page('notes', [note(7, { type: 'smart', status: 'ready', content: 'Watch it', surfaceCondition: 'the release is out', readyReason: 'v2 was tagged' }),
      note(8, { type: 'smart', status: 'pending', content: 'Wait for it', surfaceCondition: 'the file exists', readyReason: 'not shown' })])
    : page('notes', [note(5)]),
};

const reads = (asked: Ask[]) => asked.map((ask) => `${ask.path.replace('/dashboard/sessions/', '')}${ask.query.smart ? '?smart' : ''}`);

describe('dashboard session facts and notes', () => {
  test('reads facts and notes only when their tab is selected', async () => {
    const view = await openSession(answers);
    assert.deepEqual(view.byClass('tab-pill').map((tab) => tab.textContent), ['Compartments (2)', 'Messages (7)', 'Facts (3)', 'Notes (3)', 'Historian (0)', 'Meta']);
    view.asked();
    await view.click('part:facts');
    assert.deepEqual(reads(view.asked()), ['facts']);
    await view.click('part:notes');
    // The notes have edit controls, so the editing setting is read with them.
    assert.deepEqual(reads(view.asked()), ['notes', 'notes?smart', '/dashboard/editing']);
    await view.click('part:facts');
    assert.deepEqual(view.asked(), [], 'a part that was read stays while the session is open');
  });

  test('lists the facts under their categories, as text', async () => {
    const view = await openSession(answers);
    await view.click('part:facts');
    assert.deepEqual(view.byClass('category-header').map((header) => header.textContent || header.text), ['CONSTRAINTS (2)', 'NAMING (1)']);
    assert.deepEqual(view.byClass('mcp-text').map((element) => element.textContent), ['first rule', 'second <b>rule</b>', 'a name']);
    assert.match(view.text(), /This text is cut\./);
    assert.equal(view.byClass('timeline-bar').length, 0);
  });

  test('shows the session notes and then the smart notes with their trigger and status', async () => {
    const view = await openSession(answers);
    await view.click('part:notes');
    assert.match(view.text(), /Note 5 #5 · 2d ago Smart Notes \(2\) #7 Watch it Trigger: the release is out ready v2 was tagged #8 Wait for it Trigger: the file exists pending/);
    assert.doesNotMatch(view.text(), /not shown/);
    assert.deepEqual(view.byClass('mcp-status').map((pill) => pill.className.includes('ready')), [true, false]);
    assert.doesNotMatch(view.text(), /Edit|Delete|Dismiss/);
  });

  test('says when there is no fact or note, and when the part cannot be read', async () => {
    const view = await openSession({
      ...answers,
      '/dashboard/sessions/detail': () => detail({ factCount: 0, noteCount: null, smartNoteCount: null }),
      '/dashboard/sessions/facts': () => page('facts', []),
      '/dashboard/sessions/notes': () => page('notes', null, { state: 'unsupported' }),
    });
    assert.deepEqual(view.byClass('tab-pill').map((tab) => tab.textContent), ['Compartments (2)', 'Messages (7)', 'Facts (0)', 'Notes (—)', 'Historian (0)', 'Meta']);
    await view.click('part:facts');
    assert.match(view.text(), /📝 No facts/);
    await view.click('part:notes');
    assert.match(view.text(), /Unavailable: this page cannot read the form/);
    assert.doesNotMatch(view.text(), /No session notes/);

    const empty = await openSession({ ...answers, '/dashboard/sessions/notes': () => page('notes', []) });
    await empty.click('part:notes');
    assert.match(empty.text(), /📌 No session notes/);
    assert.doesNotMatch(empty.text(), /Smart Notes/);
  });

  test('forgets the facts and notes when the session is left', async () => {
    const view = await openSession(answers);
    await view.click('part:notes');
    await view.click('session-back');
    assert.doesNotMatch(view.root().text, /Note 5|Watch it/);
    view.asked();
    await view.click(`session:${row.id}`);
    await view.click('part:notes');
    assert.deepEqual(reads(view.asked()), ['detail', 'compartments', 'notes', 'notes?smart', '/dashboard/editing']);
  });
});
