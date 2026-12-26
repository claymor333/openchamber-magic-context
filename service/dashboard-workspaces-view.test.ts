import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { viewFactories, viewIcons } from '../dashboard/views.js';
import { openView } from './dashboard-view-harness.js';
import { installFakeDocument } from './fake-dom.js';

const member = (extra: Record<string, unknown> = {}) =>
  ({ identity: 'git:aaaa', name: 'demo-app', path: '/work/demo-app', memories: 12, addedAt: null, ...extra });
const workspace = (extra: Record<string, unknown> = {}) => ({
  id: 1, name: 'Demo <b>team</b>', createdAt: null, updatedAt: null, shareCategories: ['ARCHITECTURE', 'NAMING'],
  members: [member(), member({ identity: 'git:bbbb', name: 'demo-api', path: '/work/demo-api', memories: null })], ...extra,
});
const answer = (extra: Record<string, unknown> = {}) =>
  ({ schemaVersion: 1, observedAt: '2026-01-01T00:00:00.000Z', state: 'ready', workspaces: [workspace()], truncated: false, ...extra });

const factory = () => {
  installFakeDocument();
  Object.assign(globalThis, { ResizeObserver: class { observe(): void {} }, IntersectionObserver: class { observe(): void {} disconnect(): void {} }, CSS: { escape: (value: string) => value } });
  const found = viewFactories.find((create) => create({ get: async () => ({ status: 500, body: '' }), locale: () => 'en', openUrl: () => undefined, render: () => undefined, load: async () => undefined }).id === 'workspaces');
  assert.ok(found, 'no view with the id workspaces');
  return found;
};
const open = (body: object | null) => openView(factory(), () => body);

describe('dashboard workspaces page', () => {
  test('is in the menu after Projects, with the icon of the dashboard', async () => {
    const view = await open(answer());
    assert.equal(viewFactories.indexOf(factory()), 1);
    assert.equal(viewIcons.workspaces, 'layers');
    assert.equal(view.view.label(), 'Workspaces');
    assert.equal(view.view.refreshMs, null);
  });

  test('asks for the workspaces and the editing setting only, when the page is opened', async () => {
    const view = await open(answer());
    assert.deepEqual(view.asked().map((ask) => ask.path), ['/dashboard/workspaces', '/dashboard/editing']);
  });

  test('shows each workspace with its shared categories, members and display names', async () => {
    const view = await open(answer());
    const texts = (name: string) => view.byClass(name).map((element) => element.textContent);
    assert.deepEqual(texts('section-title'), ['Workspaces']);
    assert.deepEqual(texts('ws-name'), ['Demo <b>team</b>']);
    assert.deepEqual(view.byClass('share-category-label').map((element) => [element.text, element.getAttribute('data-shared')]), [
      ['Project rules not shared', 'false'], ['Architecture shared', 'true'], ['Constraints not shared', 'false'],
      ['Config values not shared', 'false'], ['Naming shared', 'true'],
    ]);
    assert.match(view.text(), /Members \(2\)/);
    assert.deepEqual(texts('pill'), ['demo-app', 'demo-api']);
    assert.deepEqual(texts('ws-member-meta'), ['12 memories · /work/demo-app', '— memories · /work/demo-api']);
  });

  test('has no control, because the page does not edit', async () => {
    const view = await open(answer());
    assert.deepEqual([...view.byTag('button'), ...view.byTag('input'), ...view.byTag('select')], []);
  });

  test('says that there are no workspaces yet, and where one is made', async () => {
    const view = await open(answer({ workspaces: [] }));
    assert.match(view.text(), /No workspaces yet — create one in the Magic Context dashboard to pool memories across projects\./);
  });

  test('says what to do when the database has no workspaces yet, and never that there are none', async () => {
    const view = await open(answer({ state: 'unsupported', workspaces: null }));
    assert.match(view.text(), /Update the Magic Context plugin and start a session to enable workspaces\./);
    assert.doesNotMatch(view.text(), /No workspaces yet/);
  });

  test('shows neither text for a read that failed', async () => {
    const view = await open(null);
    assert.doesNotMatch(view.text(), /No workspaces yet|Update the Magic Context|Loading/);
  });

  test('says when it is loading, and when the list is cut', async () => {
    const view = await openView(factory(), () => answer({ truncated: true }));
    assert.match(view.text(), /Not all workspaces and members are shown\./);
    view.hold();
    void view.view.resources()[0]!.reload();
    assert.match(view.text(), /Demo <b>team<\/b>/, 'a later read keeps the workspaces on screen');
    await view.release();
    view.view.resources()[0]!.reset();
    view.hold();
    void view.view.resources()[0]!.reload();
    assert.match(view.text(), /Loading workspaces\.\.\./);
    await view.release();
  });
});
