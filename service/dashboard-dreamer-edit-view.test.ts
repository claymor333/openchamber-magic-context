import { copy } from '../dashboard/copy.js';
import assert from 'node:assert/strict';
import { describe, mock, test } from 'node:test';
import { projectsView } from '../dashboard/controller-projects.js';
import type { FakeElement } from './fake-dom.js';
import { envelope, openView, settle, type Ask } from './dashboard-view-harness.js';

const PROJECT = 'git:abc1234';
const card = { identity: PROJECT, name: 'alpha', path: '/work/alpha', harnesses: ['opencode2'], sessions: 1, memories: 2, workspace: null, lastActivity: null };
const DEFAULTS = { verify: '0 3 * * *', 'verify-broad': '0 4 * * 0', curate: '0 4 * * 0', 'maintain-docs': '', 'promote-primers': '0 3 * * *' };

type Over = {
  settingsFail?: boolean;
  editing?: boolean;
  schedules?: Record<string, string>;
  dreamer?: object;
  values?: object[];
  blocked?: string | null;
  inherited?: object[];
  picker?: (current: string) => Promise<string | null>;
};

const open = async (over: Over = {}) => {
  const state = { schedules: { ...DEFAULTS, ...over.schedules } as Record<string, string>, token: 1 };
  const settingsOf = () => ({
    ...envelope, id: '0123456789abcdef', token: over.blocked ? null : `token-${state.token++}`, blocked: over.blocked ?? null, permitted: [],
    values: over.values ?? [], inherited: over.inherited ?? [],
    profile: null,
    dreamer: { block: true, inheritedBlock: true, disabled: false, legacyOff: null, oldKeys: false, oldKeysFile: null,
      schedules: state.schedules, inheritedSchedules: DEFAULTS, defaults: DEFAULTS, ...over.dreamer },
  });
  const tasks = () => Object.entries(state.schedules).map(([task, schedule]) => ({ task, schedule, lastRunAt: null, nextDueAt: null, lastStatus: null, lastError: null, retryCount: 0 }));
  const view = await openView(projectsView, ({ path }: Ask) => path === '/dashboard/projects' ? { ...envelope, cards: [card], truncated: false }
    : path === '/dashboard/sessions' ? { ...envelope, sessions: [], total: 0, offset: 0, hasMore: false, projects: [], truncated: false }
    : path === '/dashboard/dreamer' ? { ...envelope, lease: { holder: null, lastRunAt: null }, userConfig: 'ready', truncated: false,
      projects: [{ identity: PROJECT, name: 'alpha', configState: 'ready', hasProjectConfig: true, tasks: tasks() }] }
    : path === '/dashboard/dreamer/runs' ? { ...envelope, runs: [], truncated: false }
    : path === '/dashboard/editing' ? { ...envelope, editing: over.editing ?? true, copies: 0 }
    : path === '/dashboard/settings' ? over.settingsFail ? null : settingsOf()
    : null, new Map(), over.picker ? { picker: () => over.picker! } : {});
  await view.click(`project:${PROJECT}`);
  view.asked();
  await view.click('project-tab:dreamer');
  await settle();
  const sent = () => view.posted.splice(0).map(({ path, body }) => ({ path, body: JSON.parse(body) as Record<string, unknown> }));
  const paths = () => view.asked().map((ask) => ask.path);
  const type = async (key: string, value: string, event = 'input') => {
    const element = view.byFocus(key)!;
    element.value = value;
    element.emit(event);
    await settle();
  };
  const flag = (key: string, name: string) => view.byFocus(key)?.getAttribute(name) ?? null;
  const focused = () => (document.activeElement as unknown as FakeElement | null)?.getAttribute('data-focus') ?? null;
  /** As a browser does it: the control takes the focus, then it is clicked. */
  const press = async (key: string) => {
    view.byFocus(key)?.focus();
    await view.click(key);
  };
  return { ...view, sent, paths, type, flag, focused, press, state };
};

const dialog = (key: string) => (document.body as unknown as FakeElement).find((element) => element.getAttribute('data-focus') === key);
const hold = () => {
  let release = () => undefined as void;
  const wait = new Promise<void>((resolve) => { release = () => resolve(); });
  return { wait, release: async () => { release(); await settle(); } };
};
const schedule = (task: string, value: string) => ({ path: ['dreamer', 'tasks', task, 'schedule'], value });

describe('dreamer editing: the switch of a task', () => {
  test('is not there while editing is off, and the settings are not read', async () => {
    const view = await open({ editing: false });
    assert.equal(view.byFocus('dream-switch:verify'), undefined);
    assert.equal(view.byFocus('dream-edit'), undefined);
    assert.equal(view.paths().includes('/dashboard/settings'), false);
  });

  test('goes away when editing is switched off after the settings were read', async () => {
    let editing = true;
    const view = await open({ get editing() { return editing; } });
    assert.ok(view.byFocus('dream-switch:verify'));
    editing = false;
    view.writing.reply = { status: 403, body: '{"error":"editing-off"}' };
    await view.press('dream-switch:verify');
    await view.press('dream-switch:verify');
    await settle();
    assert.equal(view.byFocus('dream-switch:verify'), undefined);
    assert.equal(view.byFocus('dream-edit'), undefined);
  });

  test('asks first, and saves on a second click with the token that was read', async () => {
    const view = await open();
    assert.equal(view.flag('dream-switch:verify', 'aria-checked'), 'true');
    assert.equal(view.flag('dream-switch:maintain-docs', 'aria-checked'), 'false');
    view.asked();
    await view.press('dream-switch:verify');
    assert.deepEqual(view.sent(), []);
    assert.match(view.text(), /Click again to disable/);
    await view.press('dream-switch:verify');
    assert.deepEqual(view.sent(), [{ path: '/dashboard/write/config-save',
      body: { scope: 'project', project: PROJECT, token: 'token-1', changes: [schedule('verify', '')] } }]);
    const read = view.paths();
    assert.ok(read.includes('/dashboard/settings') && read.includes('/dashboard/dreamer'));
    assert.match(view.text(), /Saved/);
    assert.equal(view.focused(), 'dream-switch:verify');
  });

  test('says after the first change that creates the dreamer block that OpenCode must start again', async () => {
    for (const block of [true, false]) {
      const view = await open({ dreamer: { block } });
      await view.press('dream-switch:verify');
      await view.press('dream-switch:verify');
      assert.match(view.text(), /Saved/);
      assert.equal(view.text().includes('OpenCode must start again'), !block, String(block));
    }
  });

  test('shows a refusal on the card that was clicked', async () => {
    const view = await open();
    view.writing.reply = { status: 409, body: '{"error":"changed"}' };
    await view.press('dream-switch:curate');
    await view.press('dream-switch:curate');
    const holding = view.byClass('dreamer-task-card').filter((element) => /changed after it was read/.test(element.text));
    assert.equal(holding.length, 1);
    assert.ok(holding[0]!.findAll((element) => element.getAttribute('data-focus') === 'dream-switch:curate').length);
    assert.equal(view.text().match(/changed after it was read/g)!.length, 1);
  });

  test('gives a task without a default the schedule of the dashboard', async () => {
    const view = await open();
    await view.click('dream-switch:maintain-docs');
    await view.click('dream-switch:maintain-docs');
    assert.deepEqual(view.sent()[0]!.body.changes, [schedule('maintain-docs', '0 3 * * *')]);
  });

  test('forgets the first click after 3 seconds', async (t) => {
    const view = await open();
    t.mock.timers.enable({ apis: ['setTimeout'] });
    view.byFocus('dream-switch:verify')!.emit('click');
    t.mock.timers.tick(3_001);
    assert.doesNotMatch(view.text(), /Click again/);
    view.byFocus('dream-switch:verify')!.emit('click');
    assert.deepEqual(view.sent(), []);
    mock.timers.reset();
  });

  test('says before the second click that the change turns the Dreamer on', async () => {
    const view = await open({ dreamer: { block: false } });
    assert.match(view.text(), /There are no Dreamer settings yet/);
    await view.press('dream-switch:verify');
    assert.match(view.text(), /This turns the Dreamer on/);
  });

  test('sends nothing while a file has old Dreamer keys, and says why', async () => {
    const view = await open({ dreamer: { oldKeys: true, oldKeysFile: '/home/x/magic-context.jsonc' } });
    assert.match(view.text(), /old form/);
    assert.match(view.text(), /The file with them: \/home\/x\/magic-context\.jsonc/);
    // The notice and its file are one box.
    const boxes = view.byClass('dreamer-note').filter((box) => /old form|The file with them/.test(box.text));
    assert.equal(boxes.length, 1);
    assert.equal(view.flag('dream-switch:verify', 'aria-disabled'), 'true');
    await view.press('dream-switch:verify');
    await view.press('dream-switch:verify');
    assert.deepEqual(view.sent(), []);
  });
});

describe('dreamer editing: the schedules', () => {
  const edit = async (over: Over = {}) => {
    const view = await open(over);
    await view.click('dream-edit');
    return view;
  };

  test('takes the place of the cards, and Save sends only what was changed', async () => {
    const view = await edit();
    assert.equal(view.byClass('dreamer-task-card').length, 0);
    assert.equal(view.flag('dream-save', 'aria-disabled'), 'true');
    await view.type('dream-preset:verify', '0 * * * *', 'change');
    assert.equal(view.byFocus('dream-cron:verify')!.value, '0 * * * *');
    await view.type('dream-threshold:promote-primers', '5');
    await view.press('dream-save');
    assert.deepEqual(view.sent()[0]!.body.changes, [schedule('verify', '0 * * * *'),
      { path: ['dreamer', 'tasks', 'promote-primers', 'promotion_threshold'], value: 5 }]);
    assert.equal(view.focused(), 'dream-save');
  });

  test('keeps the fields read-only while the write runs', async () => {
    const view = await edit();
    await view.type('dream-cron:curate', '0 5 * * *');
    const held = hold();
    view.writing.wait = held.wait;
    await view.press('dream-save');
    const cron = view.byFocus('dream-cron:curate') as unknown as { readOnly: boolean };
    const preset = view.byFocus('dream-preset:curate') as unknown as { disabled: boolean };
    const threshold = view.byFocus('dream-threshold:promote-primers') as unknown as { readOnly: boolean };
    assert.deepEqual([cron.readOnly, threshold.readOnly, preset.disabled, view.flag('dream-cancel', 'aria-disabled')], [true, true, true, 'true']);
    await view.press('dream-cancel');
    assert.equal(view.byFocus('dream-cron:curate')!.value, '0 5 * * *');
    await held.release();
    assert.equal(cron.readOnly, false);
  });

  test('keeps the typed text and shows the refusal when the file changed', async () => {
    const view = await edit();
    await view.type('dream-cron:curate', '0 5 * * *');
    view.writing.reply = { status: 409, body: '{"error":"changed"}' };
    view.asked();
    await view.press('dream-save');
    assert.match(view.text(), /changed after it was read/);
    assert.equal(view.byFocus('dream-cron:curate')!.value, '0 5 * * *');
    assert.ok(view.paths().includes('/dashboard/settings'));
  });

  test('Cancel gives up the text and moves the focus to the button of the schedules', async () => {
    const view = await edit();
    await view.type('dream-cron:curate', '0 5 * * *');
    await view.press('dream-cancel');
    assert.equal(view.byFocus('dream-cron:curate'), undefined);
    assert.equal(view.focused(), 'dream-edit');
    await view.click('dream-edit');
    assert.equal(view.byFocus('dream-cron:curate')!.value, '0 4 * * 0');
  });

  test('keeps no stored text after the user leaves, and keeps changed text', async () => {
    const view = await edit();
    const tab = view.byClass('mcp-dreamer')[0]!;
    await view.click('project-tab:sessions');
    assert.equal(tab.findAll((element) => element.value !== '').length, 0);
    await view.click('project-tab:dreamer');
    assert.equal(view.byFocus('dream-cron:curate'), undefined);
    await view.click('dream-edit');
    await view.type('dream-cron:curate', '0 5 * * *');
    await view.click('project-back');
    await view.click(`project:${PROJECT}`);
    await view.click('project-tab:dreamer');
    await settle();
    assert.equal(view.byFocus('dream-cron:curate')!.value, '0 5 * * *');
    assert.equal(view.byFocus('dream-cron:verify')!.value, '0 3 * * *');
  });

  test('keeps the editor open and the focus on Save for text kept from before the user left', async () => {
    const view = await edit();
    await view.type('dream-cron:curate', '0 5 * * *');
    await view.click('project-back');
    await view.click(`project:${PROJECT}`);
    await view.click('project-tab:dreamer');
    await settle();
    await view.press('dream-save');
    await settle();
    assert.match(view.text(), /Saved/);
    assert.ok(view.byFocus('dream-cron:curate'), 'the editor is still open');
    assert.equal(view.focused(), 'dream-save');
  });

  test('keeps Save off for a schedule that Magic Context does not accept, and says so on its task', async () => {
    const view = await edit();
    await view.type('dream-cron:curate', '99 * * * *');
    assert.equal(view.flag('dream-save', 'aria-disabled'), 'true');
    assert.match(view.text(), /Magic Context does not accept this value/);
    await view.type('dream-cron:curate', '0 5 * * *');
    assert.equal(view.flag('dream-save', 'aria-disabled'), null);
    assert.doesNotMatch(view.text(), /does not accept/);
  });

  test('reads nothing for a tab that was left when the answer of a write comes late', async () => {
    const view = await edit();
    await view.type('dream-cron:curate', '0 5 * * *');
    const held = hold();
    view.writing.wait = held.wait;
    await view.press('dream-save');
    await view.click('project-tab:sessions');
    view.asked();
    await held.release();
    assert.deepEqual(view.paths().filter((path) => path !== '/dashboard/editing'), []);
  });

  test('Revert to inherited asks in a dialog that names the count', async () => {
    const view = await edit({ values: [{ path: ['dreamer', 'tasks', 'verify', 'schedule'], value: '', hidden: false }] });
    await view.press('dream-revert');
    assert.match((document.body as unknown as FakeElement).text, /1 Dreamer settings are removed/);
    assert.deepEqual(view.sent(), []);
    dialog('confirm-yes')!.emit('click');
    await settle();
    assert.deepEqual(view.sent(), [{ path: '/dashboard/write/config-revert', body: { project: PROJECT, token: 'token-1' } }]);
    assert.match(view.text(), /Reverted/);
    assert.equal(view.focused(), 'dream-save');
  });

  test('says after Revert that OpenCode must start again, where what it removed needs it', async () => {
    const schedule = [{ path: ['dreamer', 'tasks', 'verify', 'schedule'], value: '', hidden: false }];
    const docs = [{ path: ['dreamer', 'inject_docs'], value: false, hidden: false }];
    for (const [values, inheritedBlock, restart] of [[schedule, true, false], [docs, true, true], [schedule, false, true]] as const) {
      const view = await open({ values: [...values], dreamer: { inheritedBlock } });
      await view.press('dream-edit');
      await view.press('dream-revert');
      dialog('confirm-yes')!.emit('click');
      await settle();
      assert.match(view.text(), /Reverted/);
      assert.equal(view.text().includes('OpenCode must start again'), restart, `${values[0]!.path.join('.')} ${inheritedBlock}`);
    }
  });

  test('names the user file when its old switch keeps the Dreamer off', async () => {
    const view = await open({ dreamer: { disabled: true, legacyOff: 'user' } });
    assert.match(view.text(), /The user settings file has the old setting dreamer\.enabled: false/);
    assert.doesNotMatch(view.text(), /turned off in the settings/);
  });

  test('says in the Revert dialog when the Dreamer of the project turns off', async () => {
    const values = [{ path: ['dreamer', 'inject_docs'], value: false, hidden: false }];
    for (const inheritedBlock of [false, true]) {
      const view = await open({ values, dreamer: { inheritedBlock } });
      await view.press('dream-edit');
      await view.press('dream-revert');
      const text = (document.body as unknown as FakeElement).text;
      assert.equal(text.includes('the Dreamer of this project turns off'), !inheritedBlock, String(inheritedBlock));
      dialog('confirm-no')!.emit('click');
      await settle();
    }
  });

  test('Cancel in the Revert dialog sends nothing and keeps the focus on Revert', async () => {
    const view = await edit({ values: [{ path: ['dreamer', 'tasks', 'verify', 'schedule'], value: '', hidden: false }] });
    await view.press('dream-revert');
    dialog('confirm-no')!.emit('click');
    await settle();
    assert.deepEqual(view.sent(), []);
    assert.equal(view.focused(), 'dream-revert');
  });

  test('has no Revert when the project file sets no Dreamer key', async () => {
    const view = await edit();
    assert.equal(view.byFocus('dream-revert'), undefined);
  });
});

describe('dreamer editing: the model of a task', () => {
  const entry = (path: string, value: unknown, hidden = false) => ({ path: path.split(' '), value, hidden });
  const set = (path: string, value: unknown) => ({ path: path.split(' '), value });
  const VALUES = [entry('dreamer opencode tasks verify model', 'a/own'), entry('dreamer opencode tasks curate model', { model: 'a/entry', variant: 'high' })];
  const editor = async (over: Over = {}) => {
    const view = await open({ values: VALUES, inherited: [entry('dreamer pi tasks verify model', 'a/above')], ...over });
    await view.press('dream-edit');
    return view;
  };
  const changes = async (view: Awaited<ReturnType<typeof editor>>) => {
    await view.press('dream-save');
    return view.sent()[0]?.body.changes ?? null;
  };

  test('is shown for each harness, with the model of the user file as a hint', async () => {
    const view = await editor();
    assert.equal(view.byFocus('dream-model:verify')!.value, 'a/own');
    assert.equal(view.flag('dream-harness:opencode', 'aria-pressed'), 'true');
    await view.press('dream-harness:pi');
    assert.equal(view.byFocus('dream-model:verify')!.value, '');
    assert.match(view.byFocus('dream-model:verify')!.getAttribute('placeholder')!, /a\/above/);
    // The tab that is on screen now, not the one that was drawn before.
    assert.equal(document.activeElement as unknown, view.byFocus('dream-harness:pi'));
  });

  test('saves the models of two harnesses, with their qualifiers, and says where the history goes', async () => {
    const view = await editor();
    assert.doesNotMatch(view.text(), /sends memory and conversation history/);
    await view.type('dream-model:verify', 'b/new');
    await view.type('dream-qualifier:verify', 'fast');
    await view.press('dream-harness:pi');
    await view.type('dream-model:verify', 'c/pi');
    await view.type('dream-qualifier:verify', 'high', 'change');
    assert.match(view.text(), /sends memory and conversation history/);
    assert.deepEqual(await changes(view), [
      set('dreamer opencode tasks verify model', 'b/new'), set('dreamer opencode tasks verify variant', 'fast'),
      set('dreamer pi tasks verify model', 'c/pi'), set('dreamer pi tasks verify thinking_level', 'high'),
    ]);
  });

  test('removes a model whose field was emptied', async () => {
    const view = await editor();
    await view.type('dream-model:verify', '');
    assert.deepEqual(await changes(view), [{ path: ['dreamer', 'opencode', 'tasks', 'verify', 'model'], remove: true }]);
  });

  test('sends nothing for a text that is no provider/model', async () => {
    const view = await editor();
    await view.type('dream-model:verify', 'https://example.invalid/m');
    assert.equal(view.flag('dream-model:verify', 'aria-invalid'), 'true');
    assert.equal(view.flag('dream-save', 'aria-disabled'), 'true');
    assert.equal(await changes(view), null);
  });

  test('has no field for an entry with its own settings', async () => {
    const view = await editor();
    assert.equal(view.byFocus('dream-model:curate'), undefined);
    assert.match(view.text(), /own settings/);
  });

  for (const [how, answer] of [['a choice', 'b/picked'], ['a close without a choice', null]] as const) {
    test(`puts the focus back on the picker button after ${how}`, async () => {
      const view = await editor({ picker: async () => { Object.assign(document, { activeElement: document.body }); return answer; } });
      (document.body as unknown as FakeElement).append(view.root());
      await view.press('dream-pick:verify');
      await settle();
      assert.equal((document.activeElement as unknown as FakeElement).getAttribute('data-focus'), 'dream-pick:verify');
    });
  }

  test('takes a model from the picker, and drops one that comes after Cancel', async () => {
    let choose = (_model: string) => undefined as void;
    const view = await editor({ picker: () => new Promise<string>((resolve) => { choose = resolve; }) });
    await view.click('dream-pick:verify');
    choose('b/picked');
    await settle();
    assert.equal(view.byFocus('dream-model:verify')!.value, 'b/picked');
    await view.click('dream-pick:verify');
    await view.press('dream-cancel');
    choose('b/late');
    await settle();
    assert.equal(view.byFocus('dream-save'), undefined);
    await view.press('dream-edit');
    assert.equal(view.byFocus('dream-model:verify')!.value, 'a/own');
  });

  test('keeps the model fields read-only while the write runs', async () => {
    const view = await editor({ picker: async () => 'b/picked' });
    await view.type('dream-model:verify', 'b/new');
    const held = hold();
    view.writing.wait = held.wait;
    await view.press('dream-save');
    assert.equal((view.byFocus('dream-model:verify') as unknown as { readOnly: boolean }).readOnly, true);
    assert.equal((view.byFocus('dream-qualifier:verify') as unknown as { readOnly: boolean }).readOnly, true);
    assert.equal(view.flag('dream-pick:verify', 'aria-disabled'), 'true');
    await view.press('dream-harness:pi');
    assert.equal(view.flag('dream-harness:opencode', 'aria-pressed'), 'true');
    await held.release();
  });
});

describe('unsaved Dreamer text where the editor cannot be shown', () => {
  const kept = /text that you typed and did not save/i;
  type Opened = Awaited<ReturnType<typeof open>>;
  /** The user opens another view, comes back to the list of projects and opens the Dreamer tab again. */
  const comeBack = async (view: Opened, between: () => void = () => undefined) => {
    view.view.leave!();
    between();
    view.view.render();
    await Promise.all(view.view.resources().map((resource) => resource.reload()));
    await settle();
    await view.click(`project:${PROJECT}`);
    await view.click('project-tab:dreamer');
    await settle();
  };
  const typed = async (over: Over = {}) => {
    const view = await open(over);
    (document as unknown as { body: FakeElement }).body.append(view.view.element as unknown as FakeElement);
    await view.press('dream-edit');
    await view.type('dream-model:verify', 'b/new');
    return view;
  };
  const gone = async (view: Opened) => {
    await view.press('dream-discard');
    assert.equal(view.unsaved(), false);
    assert.equal(view.byFocus('dream-discard'), undefined);
    assert.doesNotMatch(view.text(), kept);
    assert.equal(view.focused(), 'project-tab:dreamer');
  };

  test('is said, with Discard changes, when editing was turned off', async () => {
    const over: Over = {};
    const view = await typed(over);
    over.editing = false;
    await Promise.all(view.view.resources().map((resource) => resource.reload()));
    await settle();
    await comeBack(view);
    assert.equal(view.unsaved(), true);
    assert.match(view.text(), kept);
    assert.doesNotMatch(view.text(), /settings could not be read/);
    await gone(view);
  });

  test('is said, with Discard changes, when the settings cannot be read', async () => {
    const over: Over = {};
    const view = await typed(over);
    await comeBack(view, () => { over.settingsFail = true; });
    assert.equal(view.unsaved(), true);
    assert.equal(view.byFocus('dream-model:verify'), undefined);
    assert.match(view.text(), /settings could not be read/);
    assert.match(view.text(), kept);
    // Above the task cards, so that it is seen without scrolling past them.
    assert.ok(view.text().search(kept) < view.text().indexOf(copy.en.taskVerify));
    await gone(view);
  });

  test('keeps the button and its focus through a redraw, and shows the text again once the settings are read', async () => {
    const over: Over = {};
    const view = await typed(over);
    await comeBack(view, () => { over.settingsFail = true; });
    const discard = view.byFocus('dream-discard')!;
    discard.focus();
    view.view.render();
    assert.equal(view.byFocus('dream-discard'), discard);
    assert.equal(view.focused(), 'dream-discard');
    over.settingsFail = false;
    await Promise.all(view.view.resources().map((resource) => resource.reload()));
    await settle();
    assert.equal(view.byFocus('dream-model:verify')!.value, 'b/new');
    assert.equal(view.byFocus('dream-discard'), undefined);
    assert.doesNotMatch(view.text(), kept);
  });

  test('says nothing without unsaved text', async () => {
    for (const over of [{ editing: false }, { settingsFail: true }] as Over[]) {
      const view = await open(over);
      assert.doesNotMatch(view.text(), kept);
      assert.equal(view.byFocus('dream-discard'), undefined);
    }
  });
});

describe('typed Dreamer text while its save runs', () => {
  const kept = /text that you typed and did not save/i;
  const held = async (over: Over = {}) => {
    const view = await open(over);
    await view.press('dream-edit');
    await view.type('dream-cron:curate', '0 5 * * *');
    let release!: () => void;
    view.writing.wait = new Promise<void>((resolve) => { release = resolve; });
    await view.press('dream-save');
    const answer = async () => {
      view.writing.reply = { status: 409, body: '{"error":"changed"}' };
      release();
      await settle();
    };
    return { view, answer };
  };
  const reread = async (view: Awaited<ReturnType<typeof open>>) => {
    await Promise.all(view.view.resources().map((resource) => resource.reload()));
    await settle();
  };

  test('is not given up by Discard changes when editing was turned off meanwhile', async () => {
    const over: Over = {};
    const { view, answer } = await held(over);
    over.editing = false;
    await reread(view);
    // The settings go with the project, and with editing off they are not read again.
    await view.click('project-back');
    await view.click(`project:${PROJECT}`);
    await view.click('project-tab:dreamer');
    await settle();
    assert.equal(view.flag('dream-discard', 'aria-disabled'), 'true');
    await view.press('dream-discard');
    assert.equal(view.unsaved(), true);
    assert.match(view.text(), kept);
    await answer();
    assert.equal(view.flag('dream-discard', 'aria-disabled'), null);
    over.editing = true;
    await reread(view);
    assert.equal(view.byFocus('dream-cron:curate')!.value, '0 5 * * *');
  });

  test('is not given up in the project that was closed and opened again, and is free after the answer', async () => {
    const { view, answer } = await held();
    await view.click('project-back');
    await view.click(`project:${PROJECT}`);
    await view.click('project-tab:dreamer');
    await settle();
    const field = () => view.byFocus('dream-cron:curate') as unknown as { value: string; readOnly: boolean };
    assert.equal(field().value, '0 5 * * *');
    assert.equal(field().readOnly, true);
    await view.press('dream-cancel');
    assert.equal(view.unsaved(), true);
    assert.equal(field().value, '0 5 * * *');
    await answer();
    assert.equal(field().value, '0 5 * * *');
    assert.equal(field().readOnly, false);
    await view.press('dream-cancel');
    assert.equal(view.unsaved(), false);
  });
});
