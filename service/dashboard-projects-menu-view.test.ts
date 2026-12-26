// The workspace menu on a project card (P1), on the fake DOM with the real editing part.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { projectsView } from '../dashboard/controller-projects.js';
import { envelope, openView, settle, type Ask } from './dashboard-view-harness.js';
import type { FakeElement } from './fake-dom.js';

const card = (change: object = {}) => ({
  identity: 'git:aaaa', name: 'alpha', path: '/work/alpha', harnesses: ['opencode2'], sessions: 1, memories: 2,
  workspace: null as string | null, lastActivity: null, ...change,
});
const member = (identity: string, name: string) => ({ identity, name, path: `/work/${name}`, memories: 0, addedAt: null });
const workspace = (id: number, name: string, members: ReturnType<typeof member>[], change: object = {}) => ({
  id, name, createdAt: null, updatedAt: null, shareCategories: ['CONSTRAINTS'], version: `v${id}`, members, ...change,
});
const team = workspace(1, 'team', [member('git:aaaa', 'first'), member('git:bbbb', 'beta')]);
const other = workspace(2, 'other', [member('git:cccc', 'gamma')]);
const clash = workspace(3, 'clash', [member('git:dddd', 'first')]);

const HOME = 'git:eeee';

const open = async (change: { editing?: boolean; cards?: ReturnType<typeof card>[]; workspaces?: object[] } = {}) => {
  const service = {
    editing: change.editing ?? true,
    cards: change.cards ?? [card(), card({ identity: 'git:bbbb', name: 'beta', path: '/work/beta', workspace: 'team' })],
    workspaces: (change.workspaces ?? [other]) as object[] | null,
    cut: false,
  };
  const answer = ({ path }: Ask): object | null => {
    if (path === '/dashboard/editing') return { ...envelope, editing: service.editing, copies: 0 };
    if (path === '/dashboard/projects') return { ...envelope, cards: service.cards, truncated: false };
    if (path === '/dashboard/workspaces') return service.workspaces && { ...envelope, workspaces: service.workspaces, truncated: service.cut };
    return null;
  };
  const page = await openView(projectsView, answer);
  const reports: boolean[] = [];
  const press = async (key: string) => {
    page.byFocus(key)!.focus();
    await page.click(key);
  };
  const key = async (target: string, name: string, extra: object = {}) => {
    let prevented = false;
    const element = page.byFocus(target)!;
    // The event bubbles: the menu and the card listen for their items.
    for (let at: FakeElement | null = element; at; at = at.parent) at.emit('keydown', { key: name, target: element, preventDefault: () => { prevented = true; }, stopPropagation: () => undefined, ...extra });
    await settle();
    return prevented;
  };
  const trigger = 'project-menu:git:aaaa';
  const item = (id: number, identity = 'git:aaaa') => `project-target:${identity}:${id}`;
  const focused = () => (document.activeElement as unknown as FakeElement | null)?.getAttribute('data-focus') ?? null;
  const dialog = () => (document.body as unknown as FakeElement).find((element) => element.getAttribute('role') === 'dialog');
  const dialogAnswer = async (which: 'confirm-yes' | 'confirm-no') => {
    dialog()!.find((element) => element.getAttribute('data-focus') === which)!.emit('click');
    await settle();
  };
  /** An add: the target, and Add in its dialog. */
  const add = async (id: number) => {
    await press(item(id));
    await dialogAnswer('confirm-yes');
  };
  const sent = () => page.posted.map(({ path, body }) => [path.replace('/dashboard/write/', ''), JSON.parse(body)]);
  const holdWrite = () => {
    let end!: (reply: { status: number; body: string }) => void;
    page.writing.reply = new Promise((resolve) => { end = resolve; }) as never;
    return async (reply = { status: 200, body: '{"done":true}' }) => {
      end(reply);
      await settle();
    };
  };
  const leave = () => page.view.leave!();
  const comeBack = async () => {
    page.view.render();
    await Promise.all(page.view.resources().map((resource) => resource.reload()));
    await settle();
  };
  const held = () => page.root().findAll(() => true).map((element) => `${element.textContent} ${[...element.attributes.values()].join(' ')}`).join(' ');
  return { page, service, reports, press, add, key, trigger, item, focused, dialog, dialogAnswer, sent, holdWrite, leave, comeBack, held };
};

const refusal = { status: 409, body: '{"error":"busy"}' };

describe('card menu', () => {
  test('is not there with editing off, and a right click keeps the menu of the browser', async () => {
    const { page, trigger } = await open({ editing: false });
    assert.equal(page.byFocus(trigger), undefined);
    let prevented = false;
    page.byClass('mc-card')[0]!.emit('contextmenu', { preventDefault: () => { prevented = true; } });
    await settle();
    assert.equal(prevented, false);
    assert.equal(page.byClass('mc-menu').length, 0);
    assert.deepEqual(page.asked().map((ask) => ask.path).filter((path) => path === '/dashboard/workspaces'), []);
  });

  test('opens from its button and reads the workspaces only then', async () => {
    const { page, press, trigger, item, focused } = await open();
    assert.deepEqual(page.asked().map((ask) => ask.path).filter((path) => path === '/dashboard/workspaces'), []);
    assert.equal(page.byFocus(trigger)!.getAttribute('aria-expanded'), 'false');
    await press(trigger);
    assert.deepEqual(page.asked().map((ask) => ask.path), ['/dashboard/workspaces']);
    assert.equal(page.byFocus(trigger)!.getAttribute('aria-expanded'), 'true');
    assert.match(page.text(), /Add to workspace/);
    assert.match(page.text(), /rebuild their memory block/);
    assert.equal(focused(), item(2));
  });

  test('opens by a right click, the menu key, and Shift+F10 on the card', async () => {
    const { page, key } = await open();
    const card = () => page.byClass('mc-card')[0]!;
    let prevented = false;
    card().emit('contextmenu', { preventDefault: () => { prevented = true; } });
    await settle();
    assert.deepEqual([prevented, page.byClass('mc-menu').length], [true, 1]);
    await key('project-target:git:aaaa:2', 'Escape');
    for (const [name, extra] of [['ContextMenu', {}], ['F10', { shiftKey: true }]] as const) {
      assert.equal(await key('project:git:aaaa', name, extra), true);
      assert.equal(page.byClass('mc-menu').length, 1);
      await key('project-target:git:aaaa:2', 'Escape');
    }
    assert.equal(await key('project:git:aaaa', 'F10'), false);
    assert.equal(page.byClass('mc-menu').length, 0);
  });

  test('closes by Escape, Tab, a second press, and a press outside, and gives the focus back', async () => {
    const { page, press, key, trigger, item, focused } = await open();
    const closed = () => assert.equal(page.byClass('mc-menu').length, 0);
    await press(trigger);
    await key(item(2), 'Escape');
    closed();
    assert.equal(focused(), trigger);
    await press(trigger);
    assert.equal(await key(item(2), 'Tab'), true);
    closed();
    assert.equal(focused(), trigger);
    await press(trigger);
    await press(trigger);
    closed();
    await press(trigger);
    (document as unknown as { emit: (type: string, event: unknown) => void }).emit('mousedown', { target: page.root() });
    await settle();
    closed();
    assert.equal((document as unknown as { listening: (type: string) => number }).listening('mousedown'), 0);
  });

  test('moves the focus with the arrows, Home, and End', async () => {
    const { press, key, trigger, item, focused } = await open({ workspaces: [clash, other, team], cards: [card({ workspace: 'team' })] });
    await press(trigger);
    await key(focused()!, 'End');
    assert.equal(focused(), item(1));
    await key(focused()!, 'ArrowDown');
    assert.equal(focused(), item(3));
    await key(focused()!, 'ArrowUp');
    assert.equal(focused(), item(1));
    await key(focused()!, 'Home');
    assert.equal(focused(), item(3));
  });

  test('marks the current workspace and says why a target cannot take the project', async () => {
    const { page, press, trigger, item, sent } = await open({ workspaces: [clash, other, team, workspace(4, 'full', [], { version: undefined })], cards: [card({ workspace: 'team' })] });
    await press(trigger);
    assert.match(page.text(), /Move to workspace/);
    assert.equal(page.byFocus(item(1))!.getAttribute('aria-checked'), 'true');
    assert.match(page.byFocus(item(3))!.text, /Already has a project named “first”/);
    for (const id of [1, 3, 4]) {
      assert.equal(page.byFocus(item(id))!.getAttribute('aria-disabled'), 'true');
      await press(item(id));
    }
    assert.equal(page.byFocus(item(2))!.getAttribute('aria-disabled'), 'false');
    assert.deepEqual(sent(), []);
  });

  test('offers the targets to a card that is older than the list', async () => {
    // The card still names a workspace that the project has left.
    const { page, press, item, sent, dialogAnswer } = await open({ workspaces: [other, team], cards: [card({ identity: 'git:dddd', name: 'delta', workspace: 'team' })] });
    await press('project-menu:git:dddd');
    for (const id of [1, 2]) assert.equal(page.byFocus(item(id, 'git:dddd'))!.getAttribute('aria-disabled'), 'false');
    assert.doesNotMatch(page.text(), /Not all workspaces/);
    await press(item(2, 'git:dddd'));
    await dialogAnswer('confirm-yes');
    assert.deepEqual(sent(), [['workspace-move', { identity: 'git:dddd', to: { id: 2, version: 'v2' } }]]);
  });

  test('cannot say which workspace a project leaves when the list is cut', async () => {
    const opened = await open({ workspaces: [other], cards: [card({ workspace: 'team' })] });
    const { page, press, trigger, item, sent } = opened;
    opened.service.cut = true;
    await press(trigger);
    assert.equal(page.byFocus(item(2))!.getAttribute('aria-disabled'), 'true');
    assert.match(page.byFocus(item(2))!.text, /Not all workspaces and members are shown\./);
    await press(item(2));
    assert.deepEqual(sent(), []);
  });

  test('says why the home folder has no targets, and reads nothing', async () => {
    const { page, press } = await open({ cards: [card({ identity: HOME, home: true })] });
    page.asked();
    await press(`project-menu:${HOME}`);
    assert.match(page.text(), /Home directory projects stay isolated/);
    assert.equal(page.byFocus(`project-target:${HOME}:2`), undefined);
    assert.deepEqual(page.asked(), []);
  });

  test('says that the workspaces load, failed, or do not exist, and keeps the focus in the menu', async () => {
    const opened = await open({ workspaces: [] });
    const { page, press, trigger, focused } = opened;
    page.hold();
    await press(trigger);
    assert.match(page.text(), /Loading workspaces/);
    assert.equal(focused(), 'project-note:git:aaaa');
    await page.release();
    assert.match(page.text(), /No workspaces yet\. Create one in Workspaces\./);
    assert.equal(focused(), 'project-note:git:aaaa');
    await press(trigger);
    opened.service.workspaces = null;
    await press(trigger);
    assert.match(page.text(), /Workspaces could not be loaded\./);
  });

  test('asks before an add, and adds only after Add, with the version of the target that was read', async () => {
    const { page, press, trigger, item, sent, focused, dialog, dialogAnswer } = await open();
    await press(trigger);
    await press(item(2));
    const text = dialog()!.text;
    assert.match(text, /Add “alpha” to “other”\?/);
    assert.match(text, /In the categories that the workspace shares, this project and the members of “other” can then see the memories that each of them shares\./);
    assert.doesNotMatch(text, /shares memories with the members|share theirs/);
    assert.match(text, /rebuild their memory block on their next turn: one prompt-cache miss each/);
    assert.match(text, /remove it again in Workspaces/);
    assert.doesNotMatch(text, /recovery copy/);
    assert.deepEqual(sent(), []);
    await dialogAnswer('confirm-no');
    assert.deepEqual(sent(), []);
    assert.equal(focused(), trigger);
    await press(trigger);
    page.asked();
    await press(item(2));
    await dialogAnswer('confirm-yes');
    assert.deepEqual(sent(), [['workspace-move', { identity: 'git:aaaa', to: { id: 2, version: 'v2' } }]]);
    assert.equal(page.byClass('mc-menu').length, 0);
    assert.ok(page.asked().some((ask) => ask.path === '/dashboard/projects'));
    assert.equal(focused(), trigger);
  });

  test('asks before a move, and sends both versions only after Move', async () => {
    const { press, trigger, item, sent, focused, dialog, dialogAnswer } = await open({ workspaces: [other, team], cards: [card({ workspace: 'team' })] });
    await press(trigger);
    await press(item(2));
    const text = dialog()!.text;
    assert.match(text, /Move “alpha” to “other”\?/);
    assert.match(text, /leaves “team”/);
    assert.match(text, /In the categories that “other” shares, this project and the members of “other” can then see the memories that each of them shares\./);
    assert.match(text, /rebuild their memory block/);
    assert.match(text, /recovery copy/);
    await dialogAnswer('confirm-no');
    assert.deepEqual(sent(), []);
    assert.equal(focused(), trigger);
    await press(trigger);
    await press(item(2));
    await dialogAnswer('confirm-yes');
    assert.deepEqual(sent(), [['workspace-move', { identity: 'git:aaaa', to: { id: 2, version: 'v2' }, from: { id: 1, version: 'v1' } }]]);
    assert.equal(focused(), trigger);
  });

  test('sends one write at a time', async () => {
    const { page, press, add, trigger, sent, holdWrite } = await open();
    await press(trigger);
    const end = holdWrite();
    await add(2);
    assert.equal(page.byFocus(trigger)!.getAttribute('aria-disabled'), 'true');
    await press(trigger);
    assert.equal(page.byClass('mc-menu').length, 0);
    await end();
    assert.equal(page.byFocus(trigger)!.getAttribute('aria-disabled'), 'false');
    assert.equal(sent().length, 1);
  });

  test('shows why a write was refused above the cards, also when the search hides them, until it is dismissed', async () => {
    const { page, press, add, trigger, focused } = await open();
    await press(trigger);
    page.writing.reply = refusal;
    await add(2);
    assert.match(page.text(), /The database is busy/);
    const search = page.byTag('input')[0]!;
    search.value = 'zzz';
    search.emit('input');
    assert.match(page.text(), /The database is busy/);
    assert.equal(page.byFocus(trigger), undefined);
    search.value = '';
    search.emit('input');
    await press('project-dismiss');
    assert.doesNotMatch(page.text(), /The database is busy/);
    assert.equal(focused(), trigger);
  });

  test('goes to the search box when the changed card is no longer shown', async () => {
    const opened = await open({ workspaces: [other, team], cards: [card({ workspace: 'team' })] });
    const { page, press, trigger, item, focused, dialogAnswer } = opened;
    const search = page.byTag('input')[0]!;
    search.value = 'team';
    search.emit('input');
    await press(trigger);
    await press(item(2));
    opened.service.cards = [card({ workspace: 'other' })];
    await dialogAnswer('confirm-yes');
    assert.equal(page.byFocus(trigger), undefined);
    assert.equal(focused(), 'project-search');
  });
});

describe('leaving the Projects view', () => {
  test('closes the menu and keeps no workspace text', async () => {
    const { page, press, trigger, leave, comeBack, held } = await open();
    await press(trigger);
    leave();
    assert.doesNotMatch(held(), /other/);
    page.asked();
    await comeBack();
    assert.equal(page.byClass('mc-menu').length, 0);
    assert.deepEqual(page.asked().map((ask) => ask.path).filter((path) => path === '/dashboard/workspaces'), []);
  });

  test('drops a late list of workspaces', async () => {
    const { page, press, trigger, leave, comeBack, held } = await open();
    page.hold();
    await press(trigger);
    leave();
    await page.release();
    assert.doesNotMatch(held(), /other/);
    // Also not kept for the next menu, which reads its own.
    await comeBack();
    page.hold();
    await press(trigger);
    assert.match(page.text(), /Loading workspaces/);
    assert.doesNotMatch(held(), /other/);
  });

  test('forgets a message that the user saw', async () => {
    const { page, press, add, trigger, leave, comeBack } = await open();
    await press(trigger);
    page.writing.reply = refusal;
    await add(2);
    assert.match(page.text(), /The database is busy/);
    leave();
    await comeBack();
    assert.doesNotMatch(page.text(), /The database is busy/);
  });

  test('reads no data when a write ends after it, and keeps the message', async () => {
    const { page, press, add, trigger, holdWrite, leave, comeBack } = await open();
    await press(trigger);
    const end = holdWrite();
    await add(2);
    leave();
    page.asked();
    await end(refusal);
    assert.deepEqual(page.asked().map((ask) => ask.path).filter((path) => path !== '/dashboard/editing'), []);
    await comeBack();
    assert.match(page.text(), /The database is busy/);
  });

  test('reads the cards again when the user came back before the write ended', async () => {
    const { page, press, add, trigger, holdWrite, leave, comeBack } = await open();
    await press(trigger);
    const end = holdWrite();
    await add(2);
    leave();
    await comeBack();
    page.asked();
    await end();
    assert.ok(page.asked().some((ask) => ask.path === '/dashboard/projects'));
  });

  test('closes the menu when the user opens a project', async () => {
    const { page, press, trigger, held } = await open();
    await press(trigger);
    await press('project:git:aaaa');
    assert.doesNotMatch(held(), /other/);
    await press('project-back');
    assert.equal(page.byClass('mc-menu').length, 0);
  });
});
