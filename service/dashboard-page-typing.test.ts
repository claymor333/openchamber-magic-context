// A drawing while the user is in a text field.
import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { openPage } from './dashboard-page-harness.js';
import { card } from './dashboard-session-harness.js';
import type { FakeElement } from './fake-dom.js';

const envelope = { schemaVersion: 1, observedAt: '2026-01-01T00:00:00.000Z', state: 'ready' };
const memory = (id: number, content: string) => ({
  id, content, status: 'active', promotedAt: null, sourceCandidateIds: [], createdAt: null, updatedAt: null, version: `v${id}`, editable: true,
});
const directives = (...memories: object[]) => ({ ...envelope, active: memories.length, dismissed: 0, candidateTotal: 0, truncated: false, memories, candidates: [] });

let page: Awaited<ReturnType<typeof openPage>>;
afterEach(() => page.close());

/** User Directives with the text of the first entry open and focused. */
const editing = async () => {
  page = await openPage();
  page.answers['/dashboard/editing'] = { ...envelope, editing: true, copies: 0 };
  page.answers['/dashboard/directives'] = directives(memory(1, 'first'), memory(2, 'second'));
  await page.start();
  await page.open('directives');
  await page.click('edit:directive:1');
  const field = page.find('text:directive:1');
  field.focus();
  const emit = async (type: 'compositionstart' | 'compositionend') => {
    (page.document.listener(type) as (event: object) => void)?.({ target: field });
    await page.wait(500);
  };
  /** Another writer changes the second entry, and the page reads again and draws. */
  const draw = async () => {
    page.answers['/dashboard/directives'] = directives(memory(1, 'first'), memory(2, 'changed elsewhere'));
    await page.visible(false);
    await page.visible(true);
  };
  return { field, emit, draw };
};

const focused = (): FakeElement => (document as unknown as { activeElement: FakeElement }).activeElement;

describe('a drawing while the user is in a text field', () => {
  test('keeps the focus in a field that the view moves to its new card', async () => {
    const { field, draw } = await editing();
    await draw();
    assert.match(page.text(), /changed elsewhere/);
    assert.equal(page.find('text:directive:1'), field);
    assert.equal(focused(), field);
  });

  test('waits while an input method composes in the field, and runs when it ends', async () => {
    const { field, emit, draw } = await editing();
    const card = field.parent;
    await emit('compositionstart');
    await draw();
    assert.equal(field.parent, card);
    assert.doesNotMatch(page.text(), /changed elsewhere/);
    await emit('compositionend');
    assert.match(page.text(), /changed elsewhere/);
    assert.equal(focused(), field);
  });

  test('forgets a composition that another view ended without saying so', async () => {
    const { field, emit, draw } = await editing();
    await emit('compositionstart');
    await page.open('logs');
    await page.open('directives');
    field.focus();
    await draw();
    assert.match(page.text(), /changed elsewhere/);
  });

  // A phone keyboard composes every word, so a search that waited would filter after the word only.
  test('does not wait in a search field, whose results follow what is typed', async () => {
    page = await openPage();
    page.answers['/dashboard/logs'] = {
      ...envelope, path: '/tmp/x.log', cursor: '1', reset: true, skipped: false,
      entries: [{ id: 1, at: null, level: null, session: null, component: 'general', text: 'alpha entry', truncated: false }],
    };
    await page.start();
    await page.open('logs');
    assert.match(page.text(), /alpha entry/);
    const search = page.root.find((element) => element.tagName === 'input' && element.className === 'search-input')!;
    search.focus();
    (page.document.listener('compositionstart') as (event: object) => void)({ target: search });
    search.value = 'nothing like it';
    search.emit('input');
    assert.doesNotMatch(page.text(), /alpha entry/);
  });

  // Its results follow what is typed by themselves; what a read brings must not wait either.
  test('does not wait in the project search, also for what a read brings', async () => {
    page = await openPage();
    page.answers['/dashboard/projects'] = { ...envelope, cards: [card], truncated: false };
    await page.start();
    await page.open('projects');
    const search = page.find('project-search');
    search.focus();
    (page.document.listener('compositionstart') as (event: object) => void)({ target: search });
    page.answers['/dashboard/projects'] = { ...envelope, cards: [{ ...card, name: 'renamed elsewhere' }], truncated: false };
    await page.visible(false);
    await page.visible(true);
    assert.match(page.text(), /renamed elsewhere/);
    assert.equal(focused(), search);
  });

  test('does not wait for an input method whose field no longer has the focus', async () => {
    const { emit, draw } = await editing();
    await emit('compositionstart');
    page.find('refresh').focus();
    await draw();
    assert.match(page.text(), /changed elsewhere/);
  });
});
