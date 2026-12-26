// The Workspaces page with editing on: the controls of dashboard v0.21.7 (WorkspacesPanel.tsx), what
// they send, and what the page says after it.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { workspacesView } from '../dashboard/controller-workspaces.js';
import { createDrafts } from '../dashboard/drafts.js';
import type { ViewFactory } from '../dashboard/view.js';
import { envelope, openView, settle } from './dashboard-view-harness.js';
import { FakeElement } from './fake-dom.js';

const member = (identity: string, name: string, extra: Record<string, unknown> = {}) =>
  ({ identity, name, path: `/work/${name}`, memories: 3, addedAt: null, ...extra });
const team = (extra: Record<string, unknown> = {}) => ({
  id: 1, name: 'team', createdAt: null, updatedAt: null, shareCategories: ['ARCHITECTURE'], version: 'v1',
  members: [member('git:aaaa', 'alpha'), member('git:bbbb', 'beta')], ...extra,
});
const other = { id: 2, name: 'other', createdAt: null, updatedAt: null, shareCategories: [], version: 'w1', members: [member('git:cccc', 'gamma')] };
const picker = [
  { identity: 'git:aaaa', name: 'alpha', path: '/work/alpha' },
  { identity: 'git:cccc', name: 'gamma', path: '/work/gamma' },
  { identity: 'git:dddd', name: 'delta', path: '/work/delta' },
];

const open = async ({ editing = true, workspaces = [team(), other] as object[] } = {}) => {
  /** A null picker is a project list that cannot be read. */
  const service = { editing, workspaces, picker: picker as typeof picker | null, cut: false, fail: false };
  const reports: boolean[] = [];
  const factory: ViewFactory = (page) => workspacesView({ ...page, drafts: createDrafts((dirty) => reports.push(dirty)) });
  const page = await openView(factory, ({ path }) => {
    if (path === '/dashboard/editing') return { ...envelope, editing: service.editing, copies: 0 };
    if (path === '/dashboard/memories/projects') return service.picker && { ...envelope, projects: service.picker, truncated: service.cut };
    assert.equal(path, '/dashboard/workspaces', 'a route that the service does not have');
    if (service.fail) return null;
    return { ...envelope, workspaces: service.workspaces, truncated: false };
  });
  const body = () => (document as unknown as { body: FakeElement }).body;
  const dialog = () => body().find((element) => element.className === 'mc-dialog');
  const answer = async (key: 'confirm-yes' | 'confirm-no') => {
    body().find((element) => element.getAttribute('data-focus') === key)!.emit('click');
    await settle();
  };
  const type = async (key: string, value: string) => {
    const field = page.byFocus(key)!;
    assert.ok(field, `no field ${key}`);
    field.value = value;
    field.emit('input');
    await settle();
  };
  const toggle = async (key: string) => {
    page.byFocus(key)!.emit('change');
    await settle();
  };
  const sent = () => page.posted.map(({ path, body: text }) => [path.replace('/dashboard/write/', ''), JSON.parse(text)]);
  return { page, service, reports, dialog, answer, type, toggle, sent };
};

type Opened = Awaited<ReturnType<typeof open>>;
/** As the user does: the control has the focus when it is used. */
const press = async ({ page }: Opened, key: string) => {
  page.byFocus(key)!.focus();
  await page.click(key);
};
const focused = () => (document.activeElement as unknown as FakeElement | null);
/** The focus is on this control, and the control is on screen. */
const assertFocus = ({ page }: Opened, key: string) => {
  const element = page.byFocus(key);
  assert.ok(element, `no control ${key}`);
  assert.equal(focused()?.getAttribute('data-focus'), key);
  assert.equal(focused(), element);
};
/** The next write stays open until the answer is given. */
const holdWrite = ({ page }: Opened) => {
  let answer!: (reply: { status: number; body: string }) => void;
  page.writing.reply = new Promise((resolve) => { answer = resolve; }) as never;
  return async (reply = { status: 200, body: '{"done":true}' }) => {
    answer(reply);
    page.writing.reply = reply;
    await settle();
  };
};
const leave = (opened: Opened) => opened.page.view.leave!();
const comeBack = async ({ page }: Opened) => {
  page.view.render();
  await Promise.all(page.view.resources().map((resource) => resource.reload()));
  await settle();
};
/** Every text and field value that the view holds, also in what is hidden. */
const held = ({ page }: Opened) => page.root().findAll(() => true).map((element) => `${element.textContent} ${element.value}`).join(' ');

const controls = (page: Awaited<ReturnType<typeof open>>['page']) => [...page.byTag('button'), ...page.byTag('input'), ...page.byTag('select')];

describe('workspaces page with editing off', () => {
  test('has no control and reads only the workspaces and the setting', async () => {
    const { page } = await open({ editing: false });
    assert.deepEqual(controls(page), []);
    assert.deepEqual(page.asked().map((ask) => ask.path), ['/dashboard/workspaces', '/dashboard/editing']);
  });
});

describe('create', () => {
  test('sends the trimmed name once, says what it does, reads again, and empties the field', async () => {
    const { page, sent, type } = await open();
    assert.match(page.text(), /A new workspace changes no running session\. Delete it to undo\./);
    page.asked();
    await type('ws-new', '  fresh ');
    page.byFocus('ws-create')!.emit('click');
    page.byFocus('ws-create')!.emit('click');
    await settle();
    assert.deepEqual(sent(), [['workspace-create', { name: 'fresh' }]]);
    assert.equal(page.byFocus('ws-new')!.value, '');
    assert.ok(page.asked().some((ask) => ask.path === '/dashboard/workspaces'));
  });

  test('sends nothing for an empty name', async () => {
    const { page, sent, type } = await open();
    await type('ws-new', '   ');
    await page.click('ws-create');
    assert.deepEqual(sent(), []);
  });

  test('keeps the typed name and shows why, after a refusal, a busy database, and an unknown result', async () => {
    const { page, type } = await open();
    for (const [reply, said] of [
      [{ status: 409, body: '{"error":"name-taken"}' }, /That name is already in use\. Nothing was changed\./],
      [{ status: 409, body: '{"error":"busy"}' }, /The database is busy/],
      [{ status: 502, body: '' }, /the result is unknown/],
    ] as const) {
      page.writing.reply = reply;
      await type('ws-new', 'team');
      page.asked();
      await page.click('ws-create');
      assert.match(page.text(), said);
      assert.equal(page.byFocus('ws-new')!.value, 'team');
      assert.ok(page.asked().some((ask) => ask.path === '/dashboard/workspaces'), 'reads again');
    }
    await page.click('ws-dismiss');
    assert.doesNotMatch(page.text(), /the result is unknown/);
  });
});

describe('the staged save', () => {
  test('shows Save and Discard only for unsaved changes, and marks the page', async () => {
    const { page, type, reports } = await open();
    assert.equal(page.byFocus('ws-save:1'), undefined);
    assert.equal(page.byFocus('ws-discard:1'), undefined);
    await type('ws-name:1', 'crew');
    assert.ok(page.byFocus('ws-save:1'));
    assert.match(page.text(), /Members: 2, categories: Architecture — unsaved/);
    assert.match(page.text(), /one prompt-cache miss/);
    assert.deepEqual(reports, [true]);
    await page.click('ws-discard:1');
    assert.equal(page.byFocus('ws-name:1')!.value, 'team');
    assert.equal(page.byFocus('ws-save:1'), undefined);
    assert.deepEqual(reports, [true, false]);
  });

  test('keeps the same field, and the focus in it, over a redraw', async () => {
    const { page, type } = await open();
    const append = FakeElement.prototype.append;
    // As in a browser: an element that is moved to another parent loses the focus.
    FakeElement.prototype.append = function (this: FakeElement, ...children: FakeElement[]) {
      for (const child of children) {
        if (!child.parent) continue;
        const current = focused();
        if (current && child.contains(current)) Object.assign(document, { activeElement: (document as unknown as { body: FakeElement }).body });
        child.remove();
      }
      append.apply(this, children);
    };
    try {
      for (const key of ['ws-new', 'ws-name:1']) {
        const field = page.byFocus(key)!;
        field.focus();
        await type(key, 'c');
        page.view.render();
        assert.equal(page.byFocus(key), field);
        assertFocus({ page } as Opened, key);
      }
    } finally {
      FakeElement.prototype.append = append;
    }
  });

  test('sends only what was changed, with the version that the page read', async () => {
    const { page, type, sent, reports } = await open();
    await type('ws-name:1', ' crew ');
    await page.click('ws-save:1');
    assert.deepEqual(sent(), [['workspace-save', { id: 1, version: 'v1', name: 'crew' }]]);
    assert.equal(page.byFocus('ws-save:1'), undefined);
    assert.deepEqual(reports, [true, false]);
  });

  test('sends the shared categories only when the user changed them', async () => {
    const { page, toggle, sent } = await open();
    await toggle('ws-cat:1:NAMING');
    assert.match(page.text(), /categories: Architecture, Naming — unsaved/);
    await page.click('ws-save:1');
    assert.deepEqual(sent(), [['workspace-save', { id: 1, version: 'v1', shareCategories: ['ARCHITECTURE', 'NAMING'] }]]);
    await toggle('ws-cat:2:NAMING');
    await toggle('ws-cat:2:NAMING');
    assert.equal(page.byFocus('ws-save:2'), undefined);
  });

  test('removes a member after a second click, and can take it back before Save', async () => {
    const { page, sent } = await open();
    await page.click('ws-remove:1:git:aaaa');
    assert.equal(page.byFocus('ws-remove:1:git:aaaa')!.textContent, 'Confirm remove');
    assert.equal(page.byFocus('ws-save:1'), undefined);
    await page.click('ws-remove:1:git:aaaa');
    assert.match(page.text(), /alpha \(remove pending\)/);
    assert.match(page.text(), /Members \(1\)/);
    await page.click('ws-undo:1:git:aaaa');
    assert.equal(page.byFocus('ws-save:1'), undefined);
    await page.click('ws-remove:1:git:bbbb');
    await page.click('ws-remove:1:git:bbbb');
    await page.click('ws-save:1');
    assert.deepEqual(sent(), [['workspace-save', { id: 1, version: 'v1', remove: ['git:bbbb'] }]]);
  });

  test('stages a new display name, and refuses an empty one', async () => {
    const { page, type, sent } = await open();
    await page.click('ws-edit:1:git:aaaa');
    await type('ws-member:1:git:aaaa', '  ');
    await page.click('ws-member-ok:1:git:aaaa');
    assert.match(page.text(), /Display name cannot be empty\./);
    assert.equal(page.byFocus('ws-member:1:git:aaaa')!.value, '  ');
    await type('ws-member:1:git:aaaa', ' core ');
    await page.click('ws-member-ok:1:git:aaaa');
    assert.deepEqual(page.byClass('pill').map((pill) => pill.textContent), ['core', 'beta', 'gamma']);
    await page.click('ws-save:1');
    assert.deepEqual(sent(), [['workspace-save', { id: 1, version: 'v1', displayNames: [{ identity: 'git:aaaa', name: 'core' }] }]]);
  });

  test('adds a member from the project list, with a name only when one was typed', async () => {
    const { page, type, sent } = await open();
    page.asked();
    await page.click('ws-add:1');
    assert.deepEqual(page.asked().map((ask) => ask.path), ['/dashboard/memories/projects']);
    await page.click('ws-pick:1');
    // The members of this workspace are not offered.
    assert.equal(page.byFocus('ws-pick:1-git:aaaa'), undefined);
    await page.click('ws-pick:1-git:dddd');
    await page.click('ws-add-ok:1');
    assert.match(page.text(), /\+ delta \(pending\)/);
    assert.match(page.text(), /Pending · \/work\/delta/);
    assert.match(page.text(), /Members: 3,/);
    await page.click('ws-save:1');
    assert.deepEqual(sent(), [['workspace-save', { id: 1, version: 'v1', add: [{ identity: 'git:dddd' }] }]]);

    await page.click('ws-add:1');
    await page.click('ws-pick:1');
    await page.click('ws-pick:1-git:dddd');
    await type('ws-add-name:1', ' docs ');
    await page.click('ws-add-ok:1');
    await page.click('ws-save:1');
    assert.deepEqual(sent()[1], ['workspace-save', { id: 1, version: 'v1', add: [{ identity: 'git:dddd', name: 'docs' }] }]);
  });

  test('says that a project belongs to another workspace, and sends nothing', async () => {
    const { page, sent } = await open();
    await page.click('ws-add:1');
    await page.click('ws-pick:1');
    await page.click('ws-pick:1-git:cccc');
    await page.click('ws-add-ok:1');
    await page.click('ws-save:1');
    assert.match(page.text(), /gamma already belongs to another workspace\./);
    assert.deepEqual(sent(), []);
  });

  test('keeps the staged changes after a changed entry, and saves them with the new version', async () => {
    const { page, service, type, sent } = await open();
    await type('ws-name:1', 'crew');
    page.writing.reply = { status: 409, body: '{"error":"changed"}' };
    service.workspaces = [team({ version: 'v2', shareCategories: ['NAMING'] }), other];
    await page.click('ws-save:1');
    assert.match(page.text(), /The entry changed after it was read/);
    assert.equal(page.byFocus('ws-name:1')!.value, 'crew');
    page.writing.reply = { status: 200, body: '{"done":true}' };
    await page.click('ws-save:1');
    // What the user did not change is not sent, so the change of the other writer stays.
    assert.deepEqual(sent()[1], ['workspace-save', { id: 1, version: 'v2', name: 'crew' }]);
  });
});

describe('delete', () => {
  test('asks in a dialog that names the members, that it cannot be undone, and the effect on sessions', async () => {
    const { page, dialog, answer, sent } = await open();
    await page.click('ws-delete:1');
    const said = dialog()!.text;
    assert.match(said, /Delete workspace “team”\?/);
    assert.match(said, /Members: 2\./);
    assert.match(said, /cannot be undone here\. A recovery copy/);
    assert.match(said, /one prompt-cache miss/);
    await answer('confirm-no');
    assert.deepEqual(sent(), []);
    page.asked();
    await page.click('ws-delete:1');
    await answer('confirm-yes');
    assert.deepEqual(sent(), [['workspace-delete', { id: 1, version: 'v1' }]]);
    assert.ok(page.asked().some((ask) => ask.path === '/dashboard/workspaces'));
  });
});

describe('what cannot be changed', () => {
  test('a workspace without a version has no control', async () => {
    const { page } = await open({ workspaces: [{ ...team(), version: undefined }] });
    assert.deepEqual(controls(page).map((element) => element.getAttribute('data-focus')), ['ws-create', 'ws-new']);
  });

  test('a refused setting hides the controls again', async () => {
    const { page, service, type } = await open();
    await type('ws-new', 'x');
    service.editing = false;
    page.writing.reply = { status: 403, body: '{"error":"editing-off"}' };
    await page.click('ws-create');
    assert.deepEqual(controls(page).map((element) => element.getAttribute('data-focus')), ['ws-dismiss', 'unsaved-discard']);
  });

  test('says that there are no workspaces yet, without sending the user elsewhere', async () => {
    const { page } = await open({ workspaces: [] });
    assert.match(page.text(), /No workspaces yet — create one to pool memories across projects\./);
    assert.doesNotMatch(page.text(), /dashboard/);
  });
});

describe('while a write runs', () => {
  test('every text field is read-only and no checkbox or picker changes the draft', async () => {
    const opened = await open();
    const { page, type, toggle, sent } = opened;
    await type('ws-name:1', 'crew');
    await page.click('ws-edit:1:git:aaaa');
    await page.click('ws-add:1');
    const end = holdWrite(opened);
    await page.click('ws-save:1');
    const readOnly = () => ['ws-new', 'ws-name:1', 'ws-name:2', 'ws-member:1:git:aaaa', 'ws-add-name:1'].map((key) => (page.byFocus(key) as unknown as { readOnly: boolean }).readOnly);
    assert.deepEqual(readOnly(), [true, true, true, true, true]);
    await toggle('ws-cat:2:NAMING');
    await page.click('ws-pick:1');
    await page.click('ws-pick:1-git:dddd');
    assert.equal(page.byFocus('ws-save:2'), undefined);
    assert.equal(page.byClass('fsel-value')[0]!.textContent, 'Select project');
    await end({ status: 409, body: '{"error":"busy"}' });
    assert.deepEqual(readOnly(), [false, false, false, false, false]);
    assert.equal(sent().length, 1);
  });
});

describe('leaving the page', () => {
  test('keeps no stored text, also not in an open edit or add panel without a change', async () => {
    const opened = await open();
    const { page, reports } = opened;
    await page.click('ws-edit:1:git:aaaa');
    await page.click('ws-add:1');
    leave(opened);
    assert.doesNotMatch(held(opened), /team|other|alpha|beta|gamma|delta|\/work/);
    assert.deepEqual(reports, []);
    await comeBack(opened);
    assert.equal(page.byFocus('ws-member:1:git:aaaa'), undefined);
    assert.ok(page.byFocus('ws-add:1'));
  });

  test('keeps the text that the user changed, and still marks the page', async () => {
    const opened = await open();
    const { page, type, reports } = opened;
    await type('ws-new', 'next');
    await type('ws-name:1', 'crew');
    await page.click('ws-edit:1:git:aaaa');
    await type('ws-member:1:git:aaaa', 'core');
    await page.click('ws-add:1');
    await type('ws-add-name:1', 'docs');
    leave(opened);
    assert.doesNotMatch(held(opened), /alpha|beta|gamma|\/work/);
    assert.equal(reports.at(-1), true);
    await comeBack(opened);
    assert.deepEqual(['ws-new', 'ws-name:1', 'ws-member:1:git:aaaa', 'ws-add-name:1'].map((key) => page.byFocus(key)?.value), ['next', 'crew', 'core', 'docs']);
  });

  test('keeps a pending member without the names it read, and reads them again', async () => {
    const opened = await open();
    const { page, type } = opened;
    await page.click('ws-add:1');
    await page.click('ws-pick:1');
    await page.click('ws-pick:1-git:dddd');
    await page.click('ws-add-ok:1');
    await type('ws-name:1', 'team');
    leave(opened);
    assert.doesNotMatch(held(opened), /delta|\/work/);
    page.asked();
    opened.service.picker = null;
    await comeBack(opened);
    assert.ok(page.asked().some((ask) => ask.path === '/dashboard/memories/projects'));
    assert.match(page.text(), /\+ … \(pending\)/);
    assert.doesNotMatch(held(opened), /delta/);
    opened.service.picker = picker;
    await comeBack(opened);
    assert.match(page.text(), /\+ delta \(pending\)/);
  });

  test('forgets a change that was taken back', async () => {
    const opened = await open();
    const { type, toggle, reports } = opened;
    await type('ws-name:1', 'teamx');
    await type('ws-name:1', 'team');
    await toggle('ws-cat:1:NAMING');
    await toggle('ws-cat:1:NAMING');
    assert.equal(opened.page.byFocus('ws-save:1'), undefined);
    leave(opened);
    assert.equal(reports.at(-1), false);
    opened.service.workspaces = [team({ name: 'crew', version: 'v2' }), other];
    await comeBack(opened);
    assert.equal(opened.page.byFocus('ws-name:1')!.value, 'crew');
    assert.equal(opened.page.byFocus('ws-save:1'), undefined);
  });

  test('reads no data when a write ends after it, and keeps what it has to say', async () => {
    const opened = await open();
    const { page, type } = opened;
    await type('ws-name:1', 'crew');
    const end = holdWrite(opened);
    await page.click('ws-save:1');
    leave(opened);
    page.asked();
    await end({ status: 409, body: '{"error":"busy"}' });
    // The setting is read after every write, by the page's editing part; no data of this view is.
    assert.deepEqual(page.asked().map((ask) => ask.path).filter((path) => path !== '/dashboard/editing'), []);
    await comeBack(opened);
    assert.match(page.text(), /The database is busy/);
    assert.equal(page.byFocus('ws-name:1')!.value, 'crew');
  });

  test('reads again when the user came back before the write ended', async () => {
    const opened = await open();
    const { page, type } = opened;
    await type('ws-name:1', 'crew');
    const end = holdWrite(opened);
    await page.click('ws-save:1');
    leave(opened);
    await comeBack(opened);
    page.asked();
    await end();
    assert.ok(page.asked().some((ask) => ask.path === '/dashboard/workspaces'));
  });
});

describe('the keyboard focus', () => {
  test('goes to the name field after Save and Discard', async () => {
    const opened = await open();
    await opened.type('ws-name:1', 'crew');
    await press(opened, 'ws-discard:1');
    assertFocus(opened, 'ws-name:1');
    await opened.type('ws-name:1', 'crew');
    await press(opened, 'ws-save:1');
    assertFocus(opened, 'ws-name:1');
  });

  test('stays where the user went while a save ran', async () => {
    const opened = await open();
    await opened.type('ws-name:1', 'crew');
    const end = holdWrite(opened);
    await press(opened, 'ws-save:1');
    opened.page.byFocus('ws-name:2')!.focus();
    await end();
    assertFocus(opened, 'ws-name:2');
  });

  test('follows a member through Remove, Undo, Edit name, Save, and Cancel', async () => {
    const opened = await open();
    const key = '1:git:aaaa';
    await press(opened, `ws-remove:${key}`);
    await press(opened, `ws-remove:${key}`);
    assertFocus(opened, `ws-undo:${key}`);
    await press(opened, `ws-undo:${key}`);
    assertFocus(opened, `ws-remove:${key}`);
    await press(opened, `ws-edit:${key}`);
    assertFocus(opened, `ws-member:${key}`);
    await press(opened, `ws-member-ok:${key}`);
    assertFocus(opened, `ws-edit:${key}`);
    await press(opened, `ws-edit:${key}`);
    await press(opened, `ws-member-cancel:${key}`);
    assertFocus(opened, `ws-edit:${key}`);
  });

  test('goes into the add panel and back to Add member', async () => {
    const opened = await open();
    await press(opened, 'ws-add:1');
    assertFocus(opened, 'ws-pick:1');
    await press(opened, 'ws-add-cancel:1');
    assertFocus(opened, 'ws-add:1');
    await press(opened, 'ws-add:1');
    await opened.page.click('ws-pick:1');
    await opened.page.click('ws-pick:1-git:dddd');
    await press(opened, 'ws-add-ok:1');
    assertFocus(opened, 'ws-add:1');
    await press(opened, 'ws-remove:1:git:dddd');
    assertFocus(opened, 'ws-add:1');
  });

  test('goes to Delete after Cancel, and to the create field after a delete or a dismissed message', async () => {
    const opened = await open();
    await press(opened, 'ws-delete:1');
    await opened.answer('confirm-no');
    assertFocus(opened, 'ws-delete:1');
    await press(opened, 'ws-delete:1');
    opened.service.workspaces = [other];
    await opened.answer('confirm-yes');
    assertFocus(opened, 'ws-new');
    await opened.type('ws-new', 'x');
    opened.page.writing.reply = { status: 409, body: '{"error":"busy"}' };
    await press(opened, 'ws-create');
    await press(opened, 'ws-dismiss');
    assertFocus(opened, 'ws-new');
  });
});

describe('the name field after a second drawing', () => {
  const unsaved = ({ page }: Opened) => page.byFocus('ws-save:1') !== undefined && page.byFocus('ws-discard:1') !== undefined;
  const renamed = (opened: Opened) => { opened.service.workspaces = [team({ name: 'crew', version: 'v2' }), other]; };
  const refresh = async ({ page }: Opened) => {
    await Promise.all(page.view.resources().map((resource) => resource.reload()));
    await settle();
  };
  /** Typing shows Save against the name that is stored now, not the one of the first drawing. */
  const comparesWithStored = async (opened: Opened) => {
    await opened.type('ws-name:1', 'typed');
    assert.equal(unsaved(opened), true, 'Save and Discard show');
    assert.equal(opened.reports.at(-1), true);
    await opened.type('ws-name:1', 'crew');
    assert.equal(unsaved(opened), false, 'the stored name is no change');
    await opened.type('ws-name:1', 'team');
    assert.equal(unsaved(opened), true, 'the old stored name is a change');
  };

  test('shows Save for typed text after Refresh', async () => {
    const opened = await open();
    renamed(opened);
    await refresh(opened);
    await comparesWithStored(opened);
  });

  test('shows Save for typed text after a return to the view', async () => {
    const opened = await open();
    leave(opened);
    renamed(opened);
    await comeBack(opened);
    await comparesWithStored(opened);
  });

  test('shows Save for typed text after a save', async () => {
    const opened = await open();
    await opened.type('ws-name:1', 'crew');
    renamed(opened);
    await press(opened, 'ws-save:1');
    await comparesWithStored(opened);
  });
});

describe('a member name that is being typed', () => {
  test('is reported as unsaved while it differs', async () => {
    const opened = await open();
    await press(opened, 'ws-edit:1:git:aaaa');
    assert.notEqual(opened.reports.at(-1), true);
    await opened.type('ws-member:1:git:aaaa', 'zz');
    assert.equal(opened.reports.at(-1), true);
    await opened.type('ws-member:1:git:aaaa', 'alpha');
    assert.equal(opened.reports.at(-1), false);
  });
});

describe('a workspace that is gone', () => {
  const GONE = /A workspace with unsaved changes is no longer in the list\. The changes were dropped\./;
  const goes = async (opened: Opened) => {
    opened.service.workspaces = [other];
    await Promise.all(opened.page.view.resources().map((resource) => resource.reload()));
    await settle();
  };

  for (const [what, change] of [
    ['a staged name', async (opened: Opened) => opened.type('ws-name:1', 'typed')],
    ['a member name that is being typed', async (opened: Opened) => {
      await press(opened, 'ws-edit:1:git:aaaa');
      await opened.type('ws-member:1:git:aaaa', 'zz');
    }],
    ['a name typed for a new member', async (opened: Opened) => {
      await press(opened, 'ws-add:1');
      await opened.type('ws-add-name:1', 'zz');
    }],
  ] as const) {
    test(`says that ${what} was dropped, and marks the page as saved`, async () => {
      const opened = await open();
      await change(opened);
      assert.equal(opened.reports.at(-1), true);
      await goes(opened);
      assert.match(opened.page.text(), GONE);
      assert.equal(opened.reports.at(-1), false);
      await press(opened, 'ws-dismiss');
      assert.doesNotMatch(opened.page.text(), GONE);
    });
  }

  test('says it also when the user was on another view', async () => {
    const opened = await open();
    await opened.type('ws-name:1', 'typed');
    leave(opened);
    opened.service.workspaces = [other];
    await comeBack(opened);
    assert.match(opened.page.text(), GONE);
    assert.equal(opened.reports.at(-1), false);
  });

  test('says nothing without a change, and nothing after the user deleted it', async () => {
    const opened = await open();
    await press(opened, 'ws-edit:1:git:aaaa');
    await press(opened, 'ws-add:1');
    await goes(opened);
    assert.doesNotMatch(opened.page.text(), GONE);
    const deleted = await open();
    await deleted.type('ws-name:1', 'typed');
    await press(deleted, 'ws-delete:1');
    deleted.service.workspaces = [other];
    await deleted.answer('confirm-yes');
    assert.equal(deleted.page.byFocus('ws-name:1'), undefined);
    assert.doesNotMatch(deleted.page.text(), GONE);
  });
});

describe('a save while a member name is still being typed', () => {
  const DROPPED = /The workspace was saved without the name that you were typing for a member\./;
  const saveWithOpenName = async (typed: string, reply = { status: 200, body: '{"done":true}' }) => {
    const opened = await open();
    await opened.type('ws-name:1', 'renamed');
    await press(opened, 'ws-edit:1:git:aaaa');
    await opened.type('ws-member:1:git:aaaa', typed);
    opened.page.writing.reply = reply;
    await press(opened, 'ws-save:1');
    return opened;
  };

  test('says that the name was not part of the save', async () => {
    const opened = await saveWithOpenName('zz');
    assert.equal(opened.sent()[0]![1].displayNames, undefined);
    assert.match(opened.page.text(), DROPPED);
    assert.equal(opened.reports.at(-1), false);
  });

  test('says nothing when the name was not changed, or the save was refused', async () => {
    assert.doesNotMatch((await saveWithOpenName('alpha')).page.text(), DROPPED);
    const refused = await saveWithOpenName('zz', { status: 409, body: '{"error":"changed"}' });
    assert.doesNotMatch(refused.page.text(), DROPPED);
    assert.equal(refused.page.byFocus('ws-member:1:git:aaaa')!.value, 'zz');
  });
});

describe('a member that another program removes', () => {
  const GONE = /A member is no longer in “team”\. The name that you typed for it was not saved\./;
  const goes = async (opened: Opened) => {
    opened.service.workspaces = [team({ members: [member('git:bbbb', 'beta')], version: 'v2' }), other];
    await Promise.all(opened.page.view.resources().map((resource) => resource.reload()));
    await settle();
  };

  for (const [what, change] of [
    ['a name that is being typed', async (opened: Opened) => {
      await press(opened, 'ws-edit:1:git:aaaa');
      await opened.type('ws-member:1:git:aaaa', 'zz');
    }],
    ['a staged name', async (opened: Opened) => {
      await press(opened, 'ws-edit:1:git:aaaa');
      await opened.type('ws-member:1:git:aaaa', 'zz');
      await press(opened, 'ws-member-ok:1:git:aaaa');
    }],
  ] as const) {
    test(`takes ${what} with it, and the page says so and is saved`, async () => {
      const opened = await open();
      await change(opened);
      assert.equal(opened.reports.at(-1), true);
      await goes(opened);
      assert.match(opened.page.text(), GONE);
      assert.equal(opened.reports.at(-1), false);
      await press(opened, 'ws-dismiss');
      // The name does not come back with the member.
      opened.service.workspaces = [team(), other];
      await Promise.all(opened.page.view.resources().map((resource) => resource.reload()));
      await settle();
      assert.equal(opened.page.byFocus('ws-member:1:git:aaaa'), undefined);
      assert.doesNotMatch(held(opened), /zz/);
      assert.equal(opened.reports.at(-1), false);
    });
  }

  test('keeps the other changes of the workspace', async () => {
    const opened = await open();
    await opened.type('ws-name:1', 'typed');
    await press(opened, 'ws-edit:1:git:aaaa');
    await opened.type('ws-member:1:git:aaaa', 'zz');
    await goes(opened);
    assert.match(opened.page.text(), GONE);
    assert.equal(opened.page.byFocus('ws-name:1')!.value, 'typed');
    assert.equal(opened.reports.at(-1), true);
  });

  test('is saved when the user had staged its removal', async () => {
    const opened = await open();
    await press(opened, 'ws-remove:1:git:aaaa');
    await press(opened, 'ws-remove:1:git:aaaa');
    assert.equal(opened.reports.at(-1), true);
    await goes(opened);
    assert.doesNotMatch(opened.page.text(), GONE);
    assert.equal(opened.reports.at(-1), false);
  });

  test('says nothing when nothing was typed for it', async () => {
    const opened = await open();
    await press(opened, 'ws-edit:1:git:aaaa');
    await goes(opened);
    assert.doesNotMatch(opened.page.text(), GONE);
    assert.notEqual(opened.reports.at(-1), true);
  });
});

describe('a cut project list', () => {
  const CUT = /Not all projects are listed\./;

  test('is named in the add panel', async () => {
    const opened = await open();
    opened.service.cut = true;
    await press(opened, 'ws-add:1');
    assert.match(opened.page.text(), CUT);
  });

  test('is not named when the list is whole', async () => {
    const opened = await open();
    await press(opened, 'ws-add:1');
    assert.doesNotMatch(opened.page.text(), CUT);
  });
});

describe('unsaved workspace changes where the workspaces cannot be read', () => {
  const kept = /changes here that you did not save/i;
  const lost = async (act: (opened: Opened) => Promise<unknown>) => {
    const opened = await open();
    await act(opened);
    leave(opened);
    opened.service.fail = true;
    await comeBack(opened);
    return opened;
  };
  const typed = (opened: Opened) => opened.type('ws-new', 'next');

  test('are said, with Discard changes, and are there again once they are read', async () => {
    for (const act of [
      typed,
      (opened: Opened) => opened.type('ws-name:1', 'crew'),
      async (opened: Opened) => { await opened.page.click('ws-add:1'); await opened.type('ws-add-name:1', 'docs'); },
    ]) {
      const opened = await lost(act);
      assert.equal(opened.reports.at(-1), true);
      assert.match(opened.page.text(), kept);
      opened.service.fail = false;
      await comeBack(opened);
      assert.doesNotMatch(opened.page.text(), kept);
      assert.equal(opened.reports.at(-1), true);
    }
  });

  test('are given up with Discard changes, and the focus moves to Refresh', async () => {
    const opened = await lost(typed);
    const { page } = opened;
    const make = (document as unknown as { createElement: (tag: string) => FakeElement }).createElement('button');
    make.setAttribute('data-focus', 'refresh');
    (document as unknown as { body: FakeElement }).body.append(make);
    await press(opened, 'unsaved-discard');
    assert.equal(opened.reports.at(-1), false);
    assert.doesNotMatch(page.text(), kept);
    assert.equal(document.activeElement, make);
    opened.service.fail = false;
    await comeBack(opened);
    assert.equal(page.byFocus('ws-new')!.value, '');
  });

  test('says nothing without unsaved changes', async () => {
    const opened = await lost(async () => undefined);
    assert.doesNotMatch(opened.page.text(), kept);
  });
});

describe('unsaved workspace changes while editing is off', () => {
  const kept = /changes here that you did not save/i;
  const keys = (opened: Opened) => controls(opened.page).map((element) => element.getAttribute('data-focus'));
  const refresh = async ({ page }: Opened) => {
    await Promise.all(page.view.resources().map((resource) => resource.reload()));
    await settle();
  };
  const setEditing = async (opened: Opened, editing: boolean) => {
    opened.service.editing = editing;
    await refresh(opened);
  };
  /** A new name, a member that is to go, one that is to come, and the name of a new workspace. */
  const staged = async () => {
    const opened = await open();
    const { page, type } = opened;
    await type('ws-new', 'next');
    await type('ws-name:1', 'crew');
    await press(opened, 'ws-remove:1:git:bbbb');
    await press(opened, 'ws-remove:1:git:bbbb');
    await page.click('ws-add:1');
    await type('ws-add-name:1', 'docs');
    return opened;
  };
  const restored = ({ page }: Opened) => {
    assert.equal(page.byFocus('ws-new')!.value, 'next');
    assert.equal(page.byFocus('ws-name:1')!.value, 'crew');
    assert.ok(page.byFocus('ws-undo:1:git:bbbb'));
    assert.equal(page.byFocus('ws-add-name:1')!.value, 'docs');
    assert.doesNotMatch(page.text(), kept);
  };

  test('are kept and said above the read-only cards, and are on the cards again with editing', async () => {
    const opened = await staged();
    await setEditing(opened, false);
    assert.deepEqual(keys(opened), ['unsaved-discard']);
    assert.match(opened.page.text(), kept);
    assert.ok(opened.page.text().search(kept) < opened.page.text().indexOf('team'), 'above the cards');
    assert.equal(opened.reports.at(-1), true);
    await setEditing(opened, true);
    restored(opened);
  });

  test('are kept over another view and back while editing is off', async () => {
    const opened = await staged();
    await setEditing(opened, false);
    leave(opened);
    await comeBack(opened);
    assert.match(opened.page.text(), kept);
    await setEditing(opened, true);
    assert.equal(opened.page.byFocus('ws-name:1')!.value, 'crew');
    assert.ok(opened.page.byFocus('ws-undo:1:git:bbbb'));
  });

  test('keep the button and its focus through a redraw', async () => {
    const opened = await staged();
    await setEditing(opened, false);
    opened.page.byFocus('unsaved-discard')!.focus();
    await refresh(opened);
    assert.equal((document.activeElement as unknown as FakeElement).getAttribute('data-focus'), 'unsaved-discard');
  });

  test('are cleared by Discard changes only', async () => {
    const opened = await staged();
    await setEditing(opened, false);
    await press(opened, 'unsaved-discard');
    assert.equal(opened.reports.at(-1), false);
    assert.doesNotMatch(opened.page.text(), kept);
    await setEditing(opened, true);
    assert.equal(opened.page.byFocus('ws-new')!.value, '');
    assert.equal(opened.page.byFocus('ws-name:1')!.value, 'team');
    assert.equal(opened.page.byFocus('ws-undo:1:git:bbbb'), undefined);
    assert.equal(opened.page.byFocus('ws-add-name:1'), undefined);
  });

  test('stay after a Save that is refused because editing is off, with the reason of the refusal', async () => {
    const opened = await staged();
    const { page, service } = opened;
    service.editing = false;
    page.writing.reply = { status: 403, body: '{"error":"editing-off"}' };
    await press(opened, 'ws-save:1');
    assert.match(page.text(), /Editing is off\./);
    assert.match(page.text(), kept);
    assert.deepEqual(keys(opened), ['ws-dismiss', 'unsaved-discard']);
    page.writing.reply = { status: 200, body: '{"done":true}' };
    await setEditing(opened, true);
    restored(opened);
    assert.doesNotMatch(page.text(), /Editing is off\./, 'no longer true');
  });

  test('keep the focus on the page when a refused Save takes its button away', async () => {
    const opened = await staged();
    const { page, service } = opened;
    const stays = (document as unknown as { createElement: (tag: string) => FakeElement }).createElement('button');
    stays.setAttribute('data-focus', 'refresh');
    (document as unknown as { body: FakeElement }).body.append(stays, page.view.element as unknown as FakeElement);
    service.editing = false;
    page.writing.reply = { status: 403, body: '{"error":"editing-off"}' };
    await press(opened, 'ws-save:1');
    assert.equal(document.activeElement, stays);
  });

  test('let the message of the refusal be closed, with the focus on a control that stays', async () => {
    const opened = await staged();
    const { page, service } = opened;
    const stays = (document as unknown as { createElement: (tag: string) => FakeElement }).createElement('button');
    stays.setAttribute('data-focus', 'refresh');
    (document as unknown as { body: FakeElement }).body.append(stays);
    service.editing = false;
    page.writing.reply = { status: 403, body: '{"error":"editing-off"}' };
    await press(opened, 'ws-save:1');
    await press(opened, 'ws-dismiss');
    assert.doesNotMatch(page.text(), /Editing is off\./);
    assert.match(page.text(), kept);
    assert.equal(document.activeElement, stays);
  });

  test('are saved against the workspace that they were made on, so that a newer one is not written over', async () => {
    const opened = await staged();
    const { page, service, sent } = opened;
    await setEditing(opened, false);
    service.workspaces = [team({ version: 'v2', name: 'squad', shareCategories: [] }), other];
    await refresh(opened);
    await setEditing(opened, true);
    page.writing.reply = { status: 409, body: '{"error":"changed"}' };
    await press(opened, 'ws-save:1');
    assert.equal(sent().at(-1)![1].version, 'v1');
    assert.match(page.text(), /changed after it was read/);
    assert.equal(page.byFocus('ws-name:1')!.value, 'crew');
    page.writing.reply = { status: 200, body: '{"done":true}' };
    await press(opened, 'ws-save:1');
    assert.equal(sent().at(-1)![1].version, 'v2');
  });

  test('leave nothing of the old version behind when another program made the same change', async () => {
    const opened = await open();
    const { service, sent, type, toggle } = opened;
    await type('ws-name:1', 'crew');
    await setEditing(opened, false);
    service.workspaces = [team({ version: 'v2', name: 'crew' }), other];
    await refresh(opened);
    await setEditing(opened, true);
    await toggle('ws-cat:1:NAMING');
    await press(opened, 'ws-save:1');
    assert.equal(sent().at(-1)![1].version, 'v2');
  });

  test('are saved as usual when nothing else changed', async () => {
    const opened = await staged();
    await setEditing(opened, false);
    await setEditing(opened, true);
    await press(opened, 'ws-save:1');
    assert.equal(opened.sent().at(-1)![1].version, 'v1');
  });
});

describe('Discard changes while a save runs', () => {
  const refusal = { status: 409, body: '{"error":"changed"}' };
  const saving = async () => {
    const opened = await open();
    await opened.type('ws-name:1', 'crew');
    const answer = holdWrite(opened);
    await press(opened, 'ws-save:1');
    return { opened, answer };
  };
  const tryDiscard = async (opened: Opened) => {
    assert.equal(opened.page.byFocus('unsaved-discard')!.getAttribute('aria-disabled'), 'true');
    await press(opened, 'unsaved-discard');
    assert.equal(opened.reports.at(-1), true);
    assert.ok(opened.page.byFocus('unsaved-discard'));
  };

  test('does nothing while editing is off, and the text of a refused save is kept', async () => {
    const { opened, answer } = await saving();
    opened.service.editing = false;
    await comeBack(opened);
    await tryDiscard(opened);
    await answer(refusal);
    assert.equal(opened.page.byFocus('unsaved-discard')!.getAttribute('aria-disabled'), null);
    opened.service.editing = true;
    await comeBack(opened);
    assert.equal(opened.page.byFocus('ws-name:1')!.value, 'crew');
  });

  test('does nothing where the workspaces cannot be read, and the text of a refused save is kept', async () => {
    const { opened, answer } = await saving();
    leave(opened);
    opened.service.fail = true;
    await comeBack(opened);
    await tryDiscard(opened);
    await answer(refusal);
    opened.service.fail = false;
    await comeBack(opened);
    assert.equal(opened.page.byFocus('ws-name:1')!.value, 'crew');
  });
});
