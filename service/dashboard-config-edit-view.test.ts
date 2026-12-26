import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { configView } from '../dashboard/controller-config.js';
import { validText } from './config-keys.js';
import { readUserConfig } from './dashboard-config.js';
import { readSettings } from './dashboard-settings.js';
import { FakeElement } from './fake-dom.js';
import { envelope, openView, settle, type Ask } from './dashboard-view-harness.js';

const row = (key: string, show = 'value', value: string | null = 'x') => ({ key, group: 'general', show, value, about: null });
const rule = (key: string, type: string, extra: object = {}) =>
  ({ key, group: 'general', type, min: null, max: null, integer: false, values: null, map: null, fallback: null, ...extra });
const entry = (path: string, value: unknown, hidden = false) => ({ path: path.split(' '), value, hidden });

const PERMITTED = [
  rule('enabled', 'boolean', { fallback: true }),
  rule('toast_duration_ms', 'number', { min: 0, max: 60_000, fallback: 5_000 }),
  rule('language', 'language'),
  rule('cache_ttl', 'ttl', { map: 'value_or_map_with_default', fallback: '5m' }),
  rule('execute_threshold_tokens', 'number', { min: 5_000, max: 2_000_000, map: 'map' }),
  rule('caveman_text_compression.enabled', 'boolean', { fallback: false }),
  rule('caveman_text_compression.min_chars', 'number', { min: 100, max: 10_000, fallback: 500 }),
  rule('dreamer.disable', 'boolean'),
  rule('dreamer.tasks.verify.schedule', 'schedule'),
];

const USER_ROWS = [
  row('enabled', 'default', 'true'), row('toast_duration_ms', 'value', '4000'), row('language', 'value', 'de'),
  row('auto_update', 'unset', null), row('embedding.endpoint', 'value', 'https://example.invalid'),
  row('cache_ttl.default', 'value', '5m'), row('cache_ttl.openai/gpt-5.5', 'value', '1h'),
  row('execute_threshold_tokens', 'unset', null), row('caveman_text_compression.enabled', 'default', 'false'),
  row('caveman_text_compression.min_chars', 'default', '500'), row('dreamer.tasks.verify.schedule', 'unset', null),
];
const USER_VALUES = [
  entry('toast_duration_ms', 4_000), entry('language', 'de'), entry('cache_ttl default', '5m'), entry('cache_ttl openai/gpt-5.5', '1h'),
];

type Over = {
  settingsFail?: boolean;
  settingsWait?: Promise<void>;
  editing?: boolean;
  rows?: object[];
  values?: object[];
  inherited?: object[];
  blocked?: string | null;
  dreamer?: object;
  permitted?: object[];
  picker?: (current: string) => Promise<string | null>;
  profile?: object;
  /** What the service answers for the settings of the user file, in place of the answer built here. */
  settings?: object;
};

const open = async (over: Over = {}) => {
  let tokens = 1;
  const settingsOf = (query: Record<string, string>) => over.settings && query.scope === 'user' ? over.settings : ({
    ...envelope, id: query.scope === 'user' ? null : query.id, token: over.blocked ? null : `token-${tokens++}`,
    blocked: over.blocked ?? null,
    permitted: (over.permitted ?? PERMITTED).filter((item) => query.scope === 'user'
      || !['language'].includes((item as { key: string }).key) && !(item as { key: string }).key.startsWith('historian.')),
    values: over.values ?? (query.scope === 'user' ? USER_VALUES : [entry('toast_duration_ms', 9_000)]),
    inherited: over.inherited ?? (query.scope === 'user' ? [] : USER_VALUES),
    profile: over.profile ?? null,
    dreamer: { block: true, inheritedBlock: false, disabled: false, legacyOff: null, oldKeys: false, oldKeysFile: null,
      schedules: { verify: '0 3 * * *' }, inheritedSchedules: {}, defaults: { verify: '0 3 * * *' }, ...over.dreamer },
  });
  const view = await openView(configView, ({ path, query }: Ask) => path === '/dashboard/config'
    ? { ...envelope, user: { state: 'ready', path: '/home/x/magic-context.jsonc', rows: over.rows ?? USER_ROWS, truncated: false },
      projects: [{ id: 'aaaa', name: 'one', path: '/work/one', state: 'ready' }], projectCount: 1, truncated: false }
    : path === '/dashboard/config/project'
      ? { ...envelope, project: query!.id, file: { state: 'ready', path: '/work/one/.cortexkit/magic-context.jsonc', rows: [row('toast_duration_ms', 'value', '9000')], truncated: false } }
      : path === '/dashboard/editing' ? { ...envelope, editing: over.editing ?? true, copies: 0 }
        : path === '/dashboard/settings' ? over.settingsWait ? over.settingsWait.then(() => over.settingsFail ? null : settingsOf(query!)) : over.settingsFail ? null : settingsOf(query!)
          : null, new Map(), over.picker ? { picker: () => over.picker! } : {});
  await settle();
  const sent = () => view.posted.splice(0).map(({ path, body }) => ({ path, body: JSON.parse(body) as Record<string, any> }));
  const paths = () => view.asked().map((ask) => ask.path);
  /** Also in a section that is not on screen. */
  const anywhere = (focus: string) => view.root().find((element) => element.getAttribute('data-focus') === focus);
  const input = (key: string) => anywhere(`config-input:${key}`) as unknown as (FakeElement & { readOnly: boolean }) | undefined;
  const go = (section: string) => view.click(`config-section-${section}`);
  const type = async (focus: string, value: string) => {
    const element = view.byFocus(focus)!;
    assert.ok(element, `${focus} is on screen`);
    element.value = value;
    element.emit('input');
    if (element.tagName === 'select') element.emit('change');
    await settle();
  };
  const flag = (focus: string, name: string) => view.byFocus(focus)?.getAttribute(name) ?? null;
  const focused = () => (document.activeElement as unknown as FakeElement | null)?.getAttribute('data-focus') ?? null;
  const press = async (focus: string) => {
    view.byFocus(focus)?.focus();
    await view.click(focus);
  };
  const changes = async () => {
    await press('config-save');
    return sent()[0]?.body.changes ?? null;
  };
  /** The name of the section that holds the control. */
  const sectionOf = (focus: string) => view.root().findAll((element) => element.className === 'config-section-panel')
    .find((panel) => panel.findAll((element) => element.getAttribute('data-focus') === focus).length)
    ?.find((element) => element.tagName === 'h2')?.textContent ?? null;
  /** As Refresh of the page does it. */
  const again = async () => {
    await Promise.all(view.view.resources().map((resource) => resource.reload()));
    await settle();
  };
  return { ...view, again, sent, paths, anywhere, input, go, type, flag, focused, press, changes, sectionOf };
};

const hold = () => {
  let release = () => undefined as void;
  const wait = new Promise<void>((resolve) => { release = () => resolve(); });
  return { wait, release: async () => { release(); await settle(); } };
};
const set = (path: string, value: unknown) => ({ path: path.split(' '), value });
const gone = (path: string) => ({ path: path.split(' '), remove: true });

describe('config editing: which settings have a control', () => {
  test('none while editing is off, and the settings are not read', async () => {
    const view = await open({ editing: false });
    assert.equal(view.byFocus('config-save'), undefined);
    assert.equal(view.root().find((element) => element.tagName === 'input'), undefined);
    assert.equal(view.paths().includes('/dashboard/settings'), false);
  });

  test('none after editing was switched off, and typed text stays to be read only', async () => {
    let editing = true;
    const clean = await open({ get editing() { return editing; } });
    editing = false;
    await clean.again();
    assert.equal(clean.root().find((element) => element.tagName === 'input'), undefined);
    assert.equal(clean.byClass('config-form-bar').length, 0);
    assert.doesNotMatch(clean.text(), /Editing is off/);
    editing = true;
    const view = await open({ get editing() { return editing; } });
    await view.type('config-input:toast_duration_ms', '6000');
    editing = false;
    await view.again();
    assert.equal(view.input('toast_duration_ms')!.value, '6000');
    assert.equal(view.input('toast_duration_ms')!.readOnly, true);
    assert.equal(view.flag('config-save', 'aria-disabled'), 'true');
    assert.match(view.text(), /Editing is off/);
  });

  test('the listed ones only, and none for a hidden value', async () => {
    const view = await open({ values: [...USER_VALUES.filter((item) => item.path[0] !== 'language'), entry('language', null, true)] });
    assert.ok(view.input('toast_duration_ms'));
    assert.ok(view.anywhere('config-input:enabled'));
    assert.equal(view.input('auto_update'), undefined);
    assert.equal(view.input('embedding.endpoint'), undefined);
    assert.equal(view.input('language'), undefined);
    // Only a value for each model can be set.
    assert.equal(view.input('execute_threshold_tokens'), undefined);
    assert.ok(view.anywhere('config-add:execute_threshold_tokens'));
  });

  test('a file that cannot be changed has none, and the page says so', async () => {
    const view = await open({ blocked: 'link_refused' });
    assert.equal(view.root().find((element) => element.tagName === 'input'), undefined);
    assert.match(view.text(), /cannot be changed safely/);
  });
});

describe('config editing: while the settings are not read', () => {
  type Opened = Awaited<ReturnType<typeof open>>;
  /** Everything that the file's part of the page says, also in the sections that are not on screen. */
  const said = (view: Opened) => view.byClass('config-editor')[0]!.findAll(() => true).map((element) => element.textContent).filter(Boolean);
  /** `unsaved` says that the page still holds typed text, which only Discard can take away. */
  const readingOnly = (view: Opened, unsaved = false) => {
    assert.equal(view.byClass('config-editing').length, 0);
    assert.equal(view.byFocus('config-save'), undefined);
    assert.equal(!!view.byFocus('config-discard'), unsaved);
    assert.equal(view.byClass('config-overrides').length, 0);
    assert.equal(view.root().find((element) => element.tagName === 'input'), undefined);
  };
  const gate = () => {
    let open_ = (): void => undefined;
    const wait = new Promise<void>((resolve) => { open_ = resolve; });
    return { wait, open: async () => { open_(); await settle(); } };
  };

  test('shows the page for reading only, and the controls when the settings arrive', async () => {
    const reading = said(await open({ editing: false }));
    const settings = gate();
    const view = await open({ settingsWait: settings.wait });
    readingOnly(view);
    assert.deepEqual(said(view), reading);
    await settings.open();
    assert.equal(view.byClass('config-editing').length, 1);
    assert.ok(view.byFocus('config-save'));
  });

  test('keeps the focus and the chosen section when the settings arrive', async () => {
    const settings = gate();
    const view = await open({ settingsWait: settings.wait });
    await view.press('config-section-context');
    await settings.open();
    assert.ok(view.byFocus('config-save'));
    // The button that is on screen now, not only one of the same name.
    assert.ok(document.activeElement as unknown === view.byFocus('config-section-context'));
    assert.equal(view.flag('config-section-context', 'aria-current'), 'page');
  });

  // Taken once: a test that lays a page out again must not take its own stand-ins for the originals.
  const real = {
    all: FakeElement.prototype.querySelectorAll, one: FakeElement.prototype.querySelector, style: globalThis.getComputedStyle,
  };
  /** A page layout on the fake DOM: each row, note and Save line has a height, and the document scrolls. */
  const layOut = (t: { after: (undo: () => void) => void }, view: Opened, scrolls: 'document' | 'view', scrollTop: number) => {
    // The view's area may scroll by its style at any width; on a narrow page the document does it.
    Object.assign(globalThis, { getComputedStyle: () => ({ overflowY: 'auto' }) });
    const page = { scrollTop: scrolls === 'document' ? scrollTop : 0 };
    Object.assign(document, { scrollingElement: page });
    const area = view.byClass('scroll-area')[0]! as FakeElement & { scrollTop: number };
    area.scrollTop = scrolls === 'view' ? scrollTop : 0;
    const scroller = scrolls === 'view' ? area : page;
    const has = (element: FakeElement, name: string) => element.className.split(' ').includes(name);
    const height = (element: FakeElement) => has(element, 'config-field') ? 100 : has(element, 'note') ? 90 : has(element, 'config-form-bar') ? 40
      : has(element, 'config-form-status') && element.textContent ? 40 : 0;
    const shown = (element: FakeElement): FakeElement[] => element.hidden ? [] : [element, ...element.children.flatMap(shown)];
    const top = (element: FakeElement) => {
      if (element === area) return 0;
      let root = element;
      while (root.parent) root = root.parent;
      const all = shown(root);
      return all.slice(0, all.indexOf(element)).reduce((sum, before) => sum + height(before), 0) - scroller.scrollTop;
    };
    const proto = FakeElement.prototype as unknown as Record<string, unknown>;
    Object.assign(proto, {
      querySelectorAll(this: FakeElement, selector: string) {
        return selector.startsWith('.config-field') ? this.findAll((element) => has(element, 'config-field')) : real.all.call(this, selector);
      },
      querySelector(this: FakeElement, selector: string) {
        return selector.startsWith('.') ? this.find((element) => has(element, selector.slice(1))) ?? null : real.one.call(this, selector);
      },
      getClientRects(this: FakeElement) { let at: FakeElement | null = this; while (at && !at.hidden) at = at.parent; return at ? [] : [1]; },
      getBoundingClientRect(this: FakeElement) { return { top: top(this), bottom: top(this) + height(this) }; },
    });
    t.after(() => {
      Object.assign(proto, { querySelectorAll: real.all, querySelector: real.one });
      delete proto.getClientRects;
      delete proto.getBoundingClientRect;
      Object.assign(globalThis, { getComputedStyle: real.style });
    });
    return scroller;
  };
  /** The first setting that reaches into the screen, and where its row starts. */
  const reading = (view: Opened) => {
    const row = view.byClass('config-field').find((element) => (element as unknown as HTMLElement).getBoundingClientRect().bottom > 0)!;
    // The value of a setting for all models has the key of the setting, with `.default` once the form is there.
    return { key: row.find((element) => element.className === 'config-field-key')!.textContent.replace(/\.default$/, ''), top: (row as unknown as HTMLElement).getBoundingClientRect().top };
  };

  test('keeps the setting that the user reads at its place when the settings arrive, or their read fails', async (t) => {
    for (const [fail, scrolls] of [[false, 'document'], [true, 'document'], [false, 'view'], [true, 'view']] as const) {
      const settings = gate();
      const over: Over = { settingsWait: settings.wait };
      const view = await open(over);
      await view.go('context');
      const scroller = layOut(t, view, scrolls, 250);
      const before = reading(view);
      over.settingsFail = fail;
      await settings.open();
      assert.equal(view.byClass('config-editing').length, fail ? 0 : 1);
      assert.deepEqual(reading(view), before, `failed: ${fail}, scrolled: ${scrolls}`);
      assert.notEqual(scroller.scrollTop, 250);
    }
  });

  test('leaves a page that is at its top there', async (t) => {
    const settings = gate();
    const view = await open({ settingsWait: settings.wait });
    const scroller = layOut(t, view, 'document', 0);
    await settings.open();
    assert.equal(scroller.scrollTop, 0);
  });

  test('shows the whole page for reading only after a failed read, with the failure, until a read works', async () => {
    const over: Over = { settingsFail: true };
    const reading = said(await open({ editing: false }));
    const view = await open(over);
    readingOnly(view);
    assert.match(view.text(), /settings could not be read/);
    assert.deepEqual(said(view).filter((text) => !/settings could not be read/.test(text)), reading);
    over.settingsFail = false;
    await view.again();
    assert.ok(view.byFocus('config-save'));
    assert.doesNotMatch(view.text(), /settings could not be read/);
  });

  test('shows the page for reading only for a file that cannot be changed, and says so', async () => {
    const reading = said(await open({ editing: false }));
    const view = await open({ blocked: 'link_refused' });
    readingOnly(view);
    assert.match(view.text(), /cannot be changed safely/);
    assert.deepEqual(said(view).filter((text) => !/cannot be changed safely/.test(text)), reading);
  });

  test('keeps the answer to a save when the file cannot be changed any more', async () => {
    const over: Over = {};
    const view = await open(over);
    await view.type('config-input:toast_duration_ms', '4500');
    view.writing.reply = { status: 409, body: '{"error":"link_refused"}' };
    over.blocked = 'link_refused';
    await view.press('config-save');
    readingOnly(view, true);
    assert.match(view.text(), /cannot be changed safely/);
    assert.ok(view.byClass('config-form-status')[0]?.textContent);
  });

  test('says nothing about the settings while editing is off', async () => {
    const view = await open({ editing: false, settingsFail: true });
    assert.doesNotMatch(view.text(), /could not be read|cannot be changed safely/);
  });

  test('keeps it at its place when the text about a save takes a line above the buttons', async (t) => {
    for (const scrolls of ['document', 'view'] as const) {
      const view = await open();
      await view.type('config-input:toast_duration_ms', '6000');
      await view.click('config-input:enabled');
      const scroller = layOut(t, view, scrolls, 250);
      const before = reading(view);
      await view.press('config-save');
      assert.match(view.text(), /OpenCode must start again/);
      assert.deepEqual(reading(view), before, scrolls);
      assert.equal(scroller.scrollTop, 290, scrolls);
    }
  });

  test('keeps it at its place when a notice comes while the user types', async (t) => {
    for (const scrolls of ['document', 'view'] as const) {
      const view = await open();
      await view.click('config-input:toast_duration_ms');
      const scroller = layOut(t, view, scrolls, 250);
      const before = reading(view);
      await view.type('config-input:toast_duration_ms', '70000');
      assert.match(view.text(), /Save leaves it out|toast_duration_ms/);
      assert.equal(view.byClass('config-form-notes')[0]!.children.length, 1, scrolls);
      assert.deepEqual(reading(view), before, scrolls);
      assert.equal(scroller.scrollTop, 340, scrolls);
    }
  });

  test('keeps it at its place when typing in an add field takes the text about a save away', async (t) => {
    const fallback = { ...rule('historian.opencode.fallback_models', 'model_list'), group: 'model' };
    const model = (name: string, type: string) => ({ ...rule(`historian.opencode.${name}`, type), group: 'model' });
    const models = [model('model', 'model'), model('variant', 'variant'), fallback];
    const rows = [...USER_ROWS, ...models.map(({ key }) => ({ key, group: 'memory', show: 'unset', value: null, about: null }))];
    for (const scrolls of ['document', 'view'] as const) {
      const view = await open({ permitted: [...PERMITTED, ...models], rows });
      await view.type('config-input:toast_duration_ms', '6000');
      await view.press('config-save');
      await view.go('models');
      const scroller = layOut(t, view, scrolls, 150);
      const before = reading(view);
      await view.type(`config-list-add:${fallback.key}`, 'a');
      assert.equal(view.byClass('config-form-status')[0]!.textContent, '', scrolls);
      assert.deepEqual(reading(view), before, scrolls);
      assert.equal(scroller.scrollTop, 110, scrolls);
    }
  });
});

describe('config editing: the layout of dashboard v0.21.7', () => {
  test('is that of editing while the page can change the file, and the old one otherwise', async () => {
    const view = await open();
    assert.equal(view.byClass('config-editing').length, 1);
    assert.ok(view.byFocus('config-input:toast_duration_ms')!.parent!.className.split(' ').includes('config-numeric'));
    assert.equal(view.byFocus('config-input:language')!.parent!.className.split(' ').includes('config-numeric'), false);
    const off = await open({ editing: false });
    assert.equal(off.byClass('config-editing').length, 0);
    assert.equal(off.byClass('config-numeric').length, 0);
  });

  test('has Save in the card of the file, which says Saved while nothing is changed, with Discard beside it', async () => {
    const view = await open();
    const save = view.byFocus('config-save')!;
    const inBar = (element: FakeElement | null): boolean => !!element && (element.className === 'config-action-bar' || inBar(element.parent));
    assert.ok(inBar(save));
    assert.ok(inBar(view.byFocus('config-discard')!));
    // Save is the last of the card, as on the dashboard, which has no Discard.
    assert.deepEqual(save.parent!.children.slice(-2), [view.byFocus('config-discard'), save]);
    assert.ok(save.className.split(' ').includes('primary'));
    assert.equal(save.textContent, 'Saved');
    await view.type('config-input:toast_duration_ms', '6000');
    assert.equal(save.textContent, '● Save changes');
    await view.press('config-save');
    assert.equal(view.byFocus('config-save')!.textContent, 'Saved');
    // The word is on the button. The status line keeps it for screen readers only.
    const status = view.byClass('config-form-status')[0]!;
    assert.equal(status.textContent, 'Saved');
    assert.ok(status.className.split(' ').includes('config-said'));
    await view.type('config-input:toast_duration_ms', '7000');
    view.writing.reply = { status: 503, body: '{"error":"busy"}' };
    await view.press('config-save');
    assert.equal(view.byClass('config-form-status')[0]!.className.split(' ').includes('config-said'), false);
  });
});

describe('config editing: the output language', () => {
  const options = (view: Awaited<ReturnType<typeof open>>) =>
    view.byFocus('config-input:language')!.children.map((option) => [option.value, option.textContent] as const);

  test('is a list with "No override" and the languages of dashboard v0.21.7, by name', async () => {
    const view = await open();
    assert.equal(view.byFocus('config-input:language')!.tagName, 'select');
    assert.equal((view.byFocus('config-input:language') as unknown as { value: string }).value, 'de');
    const [none, ...rest] = options(view);
    assert.deepEqual(none, ['', 'No override']);
    assert.equal(rest.length, 184);
    assert.ok(rest.some(([value, label]) => value === 'de' && label === 'German (de)'));
    const labels = rest.map(([, label]) => label!);
    assert.deepEqual(labels, [...labels].sort((a, b) => a.localeCompare(b)));
    assert.deepEqual(rest.filter(([value]) => !validText('language', value)), []);
  });

  test('sends the chosen code, and removes the setting for "No override"', async () => {
    const view = await open();
    await view.type('config-input:language', 'ja');
    assert.deepEqual(await view.changes(), [set('language', 'ja')]);
    await view.type('config-input:language', '');
    assert.deepEqual(await view.changes(), [gone('language')]);
  });

  test('keeps a code of the file that the list does not have', async () => {
    const view = await open({ values: [entry('language', 'xx')] });
    assert.equal((view.byFocus('config-input:language') as unknown as { value: string }).value, 'xx');
    assert.ok(options(view).some(([value, label]) => value === 'xx' && label === 'xx'));
    assert.equal(view.flag('config-save', 'aria-disabled'), 'true');
  });
});

describe('config editing: Save', () => {
  test('sends only what was changed, with the token that was read, and reads again', async () => {
    const view = await open();
    assert.equal(view.flag('config-save', 'aria-disabled'), 'true');
    await view.type('config-input:toast_duration_ms', '6000');
    await view.type('config-input:language', 'de');
    await view.click('config-input:enabled');
    view.asked();
    await view.press('config-save');
    assert.deepEqual(view.sent(), [{ path: '/dashboard/write/config-save',
      body: { scope: 'user', token: 'token-1', changes: [set('toast_duration_ms', 6_000), set('enabled', false)] } }]);
    const read = view.paths();
    assert.ok(read.includes('/dashboard/settings') && read.includes('/dashboard/config'));
    assert.match(view.text(), /Saved/);
    assert.equal(view.focused(), 'config-save');
    assert.equal(view.flag('config-save', 'aria-disabled'), 'true');
  });

  test('says after a save that OpenCode must start again, where a setting needs it', async () => {
    const view = await open();
    await view.type('config-input:toast_duration_ms', '6000');
    await view.press('config-save');
    assert.match(view.text(), /Saved/);
    assert.equal(view.text().includes('OpenCode must start again'), false);
    await view.click('config-input:enabled');
    await view.press('config-save');
    assert.match(view.text(), /OpenCode must start again/);
  });

  test('says it also for a change that creates the dreamer block', async () => {
    for (const block of [true, false]) {
      const view = await open({ dreamer: { block } });
      await view.go('schedule');
      await view.press('config-task:verify');
      await view.type('config-input:dreamer.tasks.verify.schedule', '0 1 * * *');
      await view.press('config-save');
      assert.equal(view.text().includes('OpenCode must start again'), !block, String(block));
    }
  });

  test('sends nothing for a text that the file says by now', async () => {
    const values = [...USER_VALUES];
    const view = await open({ values });
    await view.type('config-input:toast_duration_ms', '6000');
    values[0] = entry('toast_duration_ms', 6_000);
    await view.again();
    assert.equal(view.flag('config-save', 'aria-disabled'), 'true');
    assert.equal(await view.changes(), null);
  });

  test('removes a setting whose text was emptied, and keeps a schedule as empty', async () => {
    const view = await open();
    await view.type('config-input:language', '');
    await view.go('schedule');
    await view.press('config-task:verify');
    await view.type('config-input:dreamer.tasks.verify.schedule', '');
    assert.deepEqual(await view.changes(), [gone('language'), set('dreamer tasks verify schedule', '')]);
  });

  test('sends nothing while a number is out of its range, and says the range', async () => {
    const view = await open();
    await view.type('config-input:toast_duration_ms', '70000');
    assert.equal(view.flag('config-input:toast_duration_ms', 'aria-invalid'), 'true');
    assert.match(view.text(), /Allowed: 0 to 60000/);
    assert.equal(await view.changes(), null);
  });

  test('keeps the fields read-only until the file was read again', async () => {
    const view = await open();
    await view.type('config-input:toast_duration_ms', '6000');
    const held = hold();
    view.writing.wait = held.wait;
    view.writing.reply = { status: 503, body: '{"error":"busy"}' };
    await view.press('config-save');
    assert.equal(view.input('toast_duration_ms')!.readOnly, true);
    // A list has no read-only state, so it is disabled.
    assert.equal((view.input('language') as unknown as { disabled: boolean }).disabled, true);
    assert.equal(view.flag('config-input:enabled', 'aria-disabled'), 'true');
    assert.equal(view.flag('config-discard', 'aria-disabled'), 'true');
    await view.click('config-input:enabled');
    await view.press('config-discard');
    await held.release();
    assert.equal(view.sent().length, 1);
    assert.equal(view.input('toast_duration_ms')!.value, '6000');
    assert.equal(view.input('toast_duration_ms')!.readOnly, false);
    assert.equal((view.input('language') as unknown as { disabled: boolean }).disabled, false);
    assert.equal(view.flag('config-input:enabled', 'aria-checked'), 'true');
  });

  test('keeps the typed text and shows the refusal beside Save, in every section', async () => {
    const view = await open();
    await view.type('config-input:toast_duration_ms', '6000');
    view.writing.reply = { status: 409, body: '{"error":"changed"}' };
    await view.press('config-save');
    assert.equal(view.input('toast_duration_ms')!.value, '6000');
    const bar = view.byClass('config-form-bar')[0]!;
    assert.match(bar.text, /changed after it was read/);
    await view.click('config-section-context');
    assert.match(view.byClass('config-form-bar')[0]!.text, /changed after it was read/);
  });

  test('Discard gives the texts up and keeps the focus on the button', async () => {
    const view = await open();
    await view.type('config-input:toast_duration_ms', '6000');
    await view.press('config-discard');
    assert.equal(view.input('toast_duration_ms')!.value, '4000');
    assert.equal(view.focused(), 'config-discard');
    assert.equal(view.flag('config-save', 'aria-disabled'), 'true');
  });

  test('marks the section that holds unsaved text', async () => {
    const view = await open();
    await view.type('config-input:toast_duration_ms', '6000');
    assert.equal(view.flag('config-section-general', 'data-unsaved'), 'true');
    assert.equal(view.flag('config-section-context', 'data-unsaved'), null);
  });
});

describe('config editing: values for one model', () => {
  test('removes an entry with its button, and keeps it again on a second press', async () => {
    const view = await open();
    await view.go('context');
    await view.press('config-remove:cache_ttl.openai/gpt-5.5');
    assert.match(view.text(), /Removed when you save/);
    assert.equal(view.input('cache_ttl.openai/gpt-5.5')!.readOnly, true);
    assert.equal(view.focused(), 'config-remove:cache_ttl.openai/gpt-5.5');
    await view.press('config-remove:cache_ttl.openai/gpt-5.5');
    assert.equal(view.flag('config-save', 'aria-disabled'), 'true');
    await view.press('config-remove:cache_ttl.openai/gpt-5.5');
    assert.deepEqual(await view.changes(), [gone('cache_ttl openai/gpt-5.5')]);
  });

  test('adds an entry for a model and moves the focus to its value', async () => {
    const view = await open();
    await view.go('context');
    assert.equal(view.flag('config-add:cache_ttl', 'aria-disabled'), 'true');
    await view.type('config-add-model:cache_ttl', 'openai/gpt-5.5-mini');
    await view.type('config-add-value:cache_ttl', '30m');
    await view.press('config-add:cache_ttl');
    assert.equal(view.focused(), 'config-input:cache_ttl.openai/gpt-5.5-mini');
    assert.equal(view.byFocus('config-add-model:cache_ttl')!.value, '');
    assert.deepEqual(await view.changes(), [set('cache_ttl openai/gpt-5.5-mini', '30m')]);
  });

  const RESERVE = [...PERMITTED, rule('output_reserve', 'number', { min: 0, map: 'value_or_map_with_default' })];
  const add = async (view: Awaited<ReturnType<typeof open>>, key: string, model: string, value: string) => {
    await view.go('context');
    await view.type(`config-add-model:${key}`, model);
    await view.type(`config-add-value:${key}`, value);
    await view.press(`config-add:${key}`);
  };
  const NEEDS = 'a value for one model needs a default';

  test('sends the default with the first entry of a file that sets no value', async () => {
    const view = await open({ rows: [row('cache_ttl', 'unset', null)], values: [] });
    await add(view, 'cache_ttl', 'openai/gpt-5.5', '30m');
    assert.equal(view.input('cache_ttl.default')!.value, '5m');
    assert.match(view.text(), /The page added it/);
    assert.equal(view.focused(), 'config-input:cache_ttl.openai/gpt-5.5');
    assert.deepEqual(await view.changes(), [set('cache_ttl', { default: '5m', 'openai/gpt-5.5': '30m' })]);
  });

  test('turns one value for all models into the default, as dashboard v0.21.7 does', async () => {
    const view = await open({ rows: [row('cache_ttl', 'value', '10m')], values: [entry('cache_ttl', '10m')] });
    await add(view, 'cache_ttl', 'openai/gpt-5.5', '1h');
    assert.equal(view.input('cache_ttl'), undefined);
    assert.equal(view.input('cache_ttl.default')!.value, '10m');
    assert.deepEqual(await view.changes(), [set('cache_ttl', { default: '10m', 'openai/gpt-5.5': '1h' })]);
  });

  test('takes the default of a project from the user file', async () => {
    const view = await open({ inherited: [entry('cache_ttl default', '1h')] });
    await view.click('config-projects');
    await view.click('config-project-aaaa');
    await settle();
    await add(view, 'cache_ttl', 'openai/gpt-5.5', '30m');
    assert.equal(view.input('cache_ttl.default')!.value, '1h');
    assert.deepEqual(await view.changes(), [set('cache_ttl', { default: '1h', 'openai/gpt-5.5': '30m' })]);
  });

  test('asks for the default of the output reserve, and sends nothing before it is there', async () => {
    const view = await open({ permitted: RESERVE, rows: [row('output_reserve', 'unset', null)], values: [] });
    await add(view, 'output_reserve', 'openai/gpt-5.5', '9000');
    assert.equal(view.input('output_reserve.default')!.value, '');
    assert.equal(view.flag('config-save', 'aria-disabled'), 'true');
    assert.ok(view.text().includes(NEEDS));
    assert.equal(await view.changes(), null);
    await view.type('config-input:output_reserve.default', '8000');
    assert.equal(view.text().includes(NEEDS), false);
    assert.deepEqual(await view.changes(), [set('output_reserve', { default: 8_000, 'openai/gpt-5.5': 9_000 })]);
  });

  test('keeps Save off while the default is removed and values for single models stay', async () => {
    const view = await open();
    await view.go('context');
    await view.press('config-remove:cache_ttl.default');
    assert.equal(view.flag('config-save', 'aria-disabled'), 'true');
    assert.ok(view.text().includes(NEEDS));
    assert.equal(await view.changes(), null);
    await view.press('config-remove:cache_ttl.openai/gpt-5.5');
    assert.equal(view.text().includes(NEEDS), false);
    assert.deepEqual(await view.changes(), [gone('cache_ttl default'), gone('cache_ttl openai/gpt-5.5')]);
  });

  test('adds the default to a map of the file that has none', async () => {
    const view = await open({ rows: [row('cache_ttl.a/b', 'value', '1h')], values: [entry('cache_ttl a/b', '1h')] });
    await add(view, 'cache_ttl', 'openai/gpt-5.5', '30m');
    assert.deepEqual(await view.changes(), [set('cache_ttl openai/gpt-5.5', '30m'), set('cache_ttl default', '5m')]);
  });

  test('sends nothing for an added default when the value of the model is emptied again', async () => {
    const view = await open({ rows: [row('cache_ttl', 'value', '10m')], values: [entry('cache_ttl', '10m')] });
    await add(view, 'cache_ttl', 'openai/gpt-5.5', '1h');
    await view.type('config-input:cache_ttl.openai/gpt-5.5', '');
    assert.equal(await view.changes(), null);
  });
});

describe('config editing: what the user is told and shown', () => {
  test('a switch that was turned shows the settings below it, and unsaved text stays in its section', async () => {
    const view = await open({ values: [...USER_VALUES, entry('caveman_text_compression enabled', false)] });
    assert.notEqual(view.sectionOf('config-input:caveman_text_compression.min_chars'), 'History');
    await view.go('history');
    await view.click('config-input:caveman_text_compression.enabled');
    assert.equal(view.sectionOf('config-input:caveman_text_compression.min_chars'), 'History');
    await view.type('config-input:caveman_text_compression.min_chars', '900');
    await view.click('config-input:caveman_text_compression.enabled');
    assert.equal(view.sectionOf('config-input:caveman_text_compression.min_chars'), 'History');
    assert.equal(view.input('caveman_text_compression.min_chars')!.value, '900');
  });

  test('that a change turns the Dreamer on', async () => {
    const view = await open({ dreamer: { block: false } });
    assert.doesNotMatch(view.text(), /turns the Dreamer on/);
    await view.go('schedule');
    await view.press('config-task:verify');
    await view.type('config-input:dreamer.tasks.verify.schedule', '0 5 * * *');
    assert.match(view.text(), /turns the Dreamer on|turns the Dreamer on with/);
  });

  test('nothing about turning the Dreamer on while the change turns it off', async () => {
    const view = await open({ dreamer: { block: false } });
    await view.go('schedule');
    await view.click('config-input:dreamer.disable');
    assert.equal(view.flag('config-input:dreamer.disable', 'aria-checked'), 'false');
    assert.doesNotMatch(view.text(), /turns the Dreamer on/);
    await view.press('config-task:verify');
    await view.type('config-input:dreamer.tasks.verify.schedule', '0 5 * * *');
    assert.doesNotMatch(view.text(), /turns the Dreamer on/);
  });

  test('that Magic Context ignores a threshold of a project that does not raise the one of the user', async () => {
    const PERCENT = 'execute_threshold_percentage';
    const rules = [...PERMITTED, rule(PERCENT, 'number', { min: 20, max: 90, map: 'value_or_map_with_default', fallback: 65 })];
    const ignored = async (values: object[], inherited: object[] = []) => {
      const view = await open({ permitted: rules, values, inherited, rows: USER_ROWS });
      await view.click('config-projects');
      await view.click('config-project-aaaa');
      await settle();
      return [...view.text().matchAll(/(\S+): Magic Context ignores this value in a project file/g)].map((found) => found[1]);
    };
    assert.deepEqual(await ignored([entry(PERCENT, 20)]), [PERCENT]);
    assert.deepEqual(await ignored([entry(PERCENT, 80)]), []);
    assert.deepEqual(await ignored([entry(`${PERCENT} default`, 70), entry(`${PERCENT} a/b`, 75)], [entry(PERCENT, 72)]), [`${PERCENT}.default`]);
    assert.deepEqual(await ignored([entry(`${PERCENT} a/b`, 75)], [entry(`${PERCENT} default`, 60), entry(`${PERCENT} a/b`, 80)]), [`${PERCENT}.a/b`]);
    const TOKENS = 'execute_threshold_tokens';
    assert.deepEqual(await ignored([entry(`${TOKENS} a/b`, 90_000)]), [`${TOKENS}.a/b`]);
    assert.deepEqual(await ignored([entry(`${TOKENS} default`, 90_000), entry(`${TOKENS} a/b`, 90_000)], [entry(`${TOKENS} default`, 50_000)]), []);
    assert.deepEqual(await ignored([entry(`${TOKENS} default`, 40_000)], [entry(`${TOKENS} default`, 50_000)]), [`${TOKENS}.default`]);
    const user = await open({ permitted: rules, values: [entry(PERCENT, 20)] });
    assert.doesNotMatch(user.text(), /ignores this value/);
  });

  test('sends the removal of the value of one model also for a number setting', async () => {
    const PERCENT = 'execute_threshold_percentage';
    const rules = [...PERMITTED, rule(PERCENT, 'number', { min: 20, max: 90, map: 'value_or_map_with_default', fallback: 65 })];
    const view = await open({
      permitted: rules, values: [entry(`${PERCENT} default`, 70), entry(`${PERCENT} a/b`, 75)],
      rows: [row(`${PERCENT}.default`, 'value', '70'), row(`${PERCENT}.a/b`, 'value', '75')],
    });
    await view.go('context');
    await view.press(`config-remove:${PERCENT}.a/b`);
    assert.equal(view.flag('config-save', 'aria-disabled'), null);
    assert.deepEqual(await view.changes(), [gone(`${PERCENT} a/b`)]);
  });

  test('keeps Save off and names the setting for a cache time that Magic Context does not accept', async () => {
    const view = await open({ values: USER_VALUES, rows: USER_ROWS });
    await view.go('context');
    await view.type('config-input:cache_ttl.openai/gpt-5.5', '5 minutes');
    assert.equal(view.flag('config-input:cache_ttl.openai/gpt-5.5', 'aria-invalid'), 'true');
    assert.equal(view.flag('config-save', 'aria-disabled'), 'true');
    assert.ok(view.text().includes('cache_ttl.openai/gpt-5.5: Magic Context does not accept this value'));
    await view.press('config-discard');
    await view.type('config-input:cache_ttl.openai/gpt-5.5', '30m');
    assert.equal(view.flag('config-save', 'aria-disabled'), null);
  });

  test('says which models of the user file the selected profile overrides', async () => {
    const profile = { name: 'work', paths: [['historian', 'opencode', 'model'], ['dreamer', 'opencode', 'model']] };
    const named = (text: string) => [...text.matchAll(/(\S+): the profile work overrides this model/g)].map((found) => found[1]);
    const values = [entry('historian opencode model', 'a/one'), entry('historian pi model', 'a/pi')];
    assert.deepEqual(named((await open({ profile, values })).text()), ['historian.opencode.model']);
    const inherited = [entry('historian opencode model', 'a/one'), entry('dreamer opencode model', 'a/two')];
    const view = await open({ profile, inherited, values: [entry('dreamer opencode model', 'b/own')] });
    await view.click('config-projects');
    await view.click('config-project-aaaa');
    await settle();
    // The project's own model wins over the profile.
    assert.deepEqual(named(view.text()), ['historian.opencode.model']);
    assert.deepEqual(named((await open({ values })).text()), []);
  });

  test('that the old switch keeps the Dreamer off, and one Save turns it on', async () => {
    for (const values of [[], [entry('dreamer disable', false)]]) {
      const view = await open({ values, dreamer: { disabled: true, legacyOff: 'own' } });
      await view.go('schedule');
      assert.equal(view.flag('config-input:dreamer.disable', 'aria-checked'), 'false');
      await view.click('config-input:dreamer.disable');
      assert.equal(view.flag('config-input:dreamer.disable', 'aria-checked'), 'true');
      assert.deepEqual(await view.changes(), [set('dreamer disable', false)]);
    }
  });

  test('that the old switch of the user file keeps the Dreamer of a project off, and names that file', async () => {
    const view = await open({ dreamer: { disabled: true, legacyOff: 'user' } });
    await view.click('config-projects');
    await view.click('config-project-aaaa');
    await settle();
    await view.go('schedule');
    assert.equal(view.flag('config-input:dreamer.disable', 'aria-checked'), 'false');
    assert.equal(view.flag('config-input:dreamer.disable', 'aria-disabled'), 'true');
    await view.click('config-input:dreamer.disable');
    assert.equal(await view.changes(), null);
    assert.match(view.text(), /The user settings file has the old setting dreamer\.enabled: false/);
  });

  test('that old Dreamer keys keep the tasks read-only', async () => {
    const view = await open({ dreamer: { oldKeys: true, oldKeysFile: '/work/one/.cortexkit/magic-context.jsonc' } });
    assert.match(view.text(), /old form/);
    assert.match(view.text(), /The file with them: \/work\/one\/\.cortexkit\/magic-context\.jsonc/);
    // The notice and its file are one box.
    const boxes = view.byClass('note').filter((box) => /old form|The file with them/.test(box.text));
    assert.equal(boxes.length, 1);
    assert.match(boxes[0]!.text, /old form.*The file with them/s);
    assert.equal(view.input('dreamer.tasks.verify.schedule')!.readOnly, true);
    assert.equal(view.input('toast_duration_ms')!.readOnly, false);
  });
});

describe('config editing: the project form, and leaving', () => {
  const project = async (over: Over = {}) => {
    const view = await open(over);
    await view.click('config-projects');
    await view.click('config-project-aaaa');
    await settle();
    return view;
  };

  test('shows the settings that the project can set, with what it inherits', async () => {
    const view = await project();
    assert.equal(view.input('toast_duration_ms')!.value, '9000');
    assert.equal(view.input('language'), undefined);
    assert.ok(view.anywhere('config-input:enabled'));
    assert.match(view.input('toast_duration_ms')!.getAttribute('placeholder')!, /Inherited: 4000/);
    await view.type('config-input:toast_duration_ms', '7000');
    assert.equal((await view.changes())!.length, 1);
  });

  test('offers the token threshold, which takes values for single models only, also where the project sets none', async () => {
    const view = await project({ permitted: [...PERMITTED, rule('execute_threshold_tokens', 'number', { min: 5_000, max: 2_000_000, map: 'map' })] });
    await view.go('context');
    assert.equal(view.input('execute_threshold_tokens'), undefined);
    assert.ok(view.anywhere('config-add:execute_threshold_tokens'));
    await view.type('config-input:execute_threshold_tokens.default', '90000');
    assert.deepEqual(await view.changes(), [{ path: ['execute_threshold_tokens', 'default'], value: 90_000 }]);
  });

  test('sends the project and keeps its texts apart from the user file', async () => {
    const view = await project();
    await view.type('config-input:toast_duration_ms', '7000');
    await view.click('config-user');
    assert.equal(view.input('toast_duration_ms')!.value, '4000');
    await view.click('config-projects');
    await view.click('config-project-aaaa');
    await settle();
    assert.equal(view.input('toast_duration_ms')!.value, '7000');
    await view.press('config-save');
    const body = view.sent()[0]!.body;
    assert.deepEqual([body.scope, body.id], ['project', 'aaaa']);
  });

  test('keeps no stored text after the user leaves, and reads nothing for a late answer', async () => {
    const view = await open();
    await view.type('config-input:toast_duration_ms', '6000');
    const held = hold();
    view.writing.wait = held.wait;
    await view.press('config-save');
    view.leave();
    assert.equal(view.root().findAll((element) => element.value !== '' && element.value !== undefined).length, 0);
    view.asked();
    await held.release();
    assert.deepEqual(view.paths().filter((path) => path !== '/dashboard/editing'), []);
  });
});

describe('config editing: the Dreamer schedule table of dashboard v0.21.7', () => {
  const NAMES = ['map-memories', 'verify', 'verify-broad', 'curate', 'compress-cues', 'classify-memories', 'retrospective',
    'maintain-docs', 'evaluate-smart-notes', 'review-user-memories', 'promote-primers', 'refresh-primers'];
  const RULES = [
    ...PERMITTED.filter((item) => item.key !== 'dreamer.tasks.verify.schedule'),
    ...NAMES.map((name) => rule(`dreamer.tasks.${name}.schedule`, 'schedule')),
    rule('dreamer.tasks.promote-primers.promotion_threshold', 'number', { min: 2, max: 20, integer: true, fallback: 2 }),
  ];
  const schedules = Object.fromEntries(NAMES.map((name) => [name, name === 'curate' ? '' : '0 3 * * *']));
  const table = async (over: Over = {}) => {
    const view = await open({ permitted: RULES, ...over,
      dreamer: { schedules, defaults: { verify: '0 3 * * *', curate: '0 4 * * 0' }, ...over.dreamer } });
    await view.go('schedule');
    return view;
  };
  const value = (view: Awaited<ReturnType<typeof table>>, focus: string) => (view.byFocus(focus) as unknown as { value: string }).value;
  const summary = (view: Awaited<ReturnType<typeof table>>, task: string) =>
    view.root().find((element) => element.getAttribute('data-task') === task)!.find((element) => element.className === 'config-task-summary')!.textContent;

  test('has a row for each task with its schedule, its model, and its switch', async () => {
    const view = await table();
    const heads = view.root().findAll((element) => element.tagName === 'th').map((element) => element.textContent);
    assert.deepEqual(heads, ['Task', 'Schedule', 'Model override', 'On/off']);
    assert.deepEqual(NAMES.map((name) => view.byFocus(`config-task:${name}`)!.getAttribute('aria-expanded')), NAMES.map(() => 'false'));
    assert.equal(summary(view, 'verify'), 'Every day at 03:00');
    assert.equal(summary(view, 'curate'), 'Disabled');
    assert.equal(view.flag('config-task-switch:verify', 'aria-checked'), 'true');
    assert.equal(view.flag('config-task-switch:curate', 'aria-checked'), 'false');
    // The schedule is changed in the detail only.
    assert.equal(view.byFocus('config-input:dreamer.tasks.verify.schedule'), undefined);
    // The settings of the Dreamer itself stay above the table.
    assert.ok(view.byFocus('config-input:dreamer.disable'));
  });

  test('says what the tabs and the table change, in the words of the dashboard', async () => {
    const text = (await table()).text();
    assert.match(text, /Tabs change task model overrides only\. Blank model = this harness's Dreamer model\./);
    assert.match(text, /Task schedules and model overrides/);
    assert.match(text, /Schedules apply once for every harness\. Click a task to edit cron, task qualifiers, and promotion thresholds\. Off means an empty schedule, not a separate enable flag\./);
  });

  test('opens the detail of a task: a list of schedules, the cron text, and the thresholds', async () => {
    const view = await table();
    await view.press('config-task:promote-primers');
    assert.equal(view.flag('config-task:promote-primers', 'aria-expanded'), 'true');
    assert.equal(view.byFocus('config-preset:promote-primers')!.tagName, 'select');
    assert.equal(value(view, 'config-preset:promote-primers'), '0 3 * * *');
    assert.equal(value(view, 'config-input:dreamer.tasks.promote-primers.schedule'), '0 3 * * *');
    assert.ok(view.byFocus('config-input:dreamer.tasks.promote-primers.promotion_threshold'));
    await view.press('config-task:promote-primers');
    assert.equal(view.byFocus('config-preset:promote-primers'), undefined);
  });

  test('a preset and a typed cron are changes of the schedule, and the row says them', async () => {
    const view = await table();
    await view.press('config-task:verify');
    await view.type('config-preset:verify', '0 4 * * 0');
    assert.equal(summary(view, 'verify'), 'Every Sunday at 04:00');
    await view.type('config-preset:verify', 'custom');
    assert.equal(value(view, 'config-preset:verify'), 'custom');
    await view.type('config-input:dreamer.tasks.verify.schedule', '1 2 3 4 5');
    assert.equal(summary(view, 'verify'), 'Custom cron · edit');
    await view.type('config-input:dreamer.tasks.verify.schedule', '61 * * * *');
    assert.equal(summary(view, 'verify'), 'dreamer.tasks.verify.schedule: Magic Context does not accept this value.');
    await view.type('config-input:dreamer.tasks.verify.schedule', '1 2');
    assert.equal(summary(view, 'verify'), 'Invalid cron — need 5 fields');
    assert.equal(view.flag('config-save', 'aria-disabled'), 'true');
    await view.type('config-input:dreamer.tasks.verify.schedule', '30 2 * * *');
    assert.deepEqual(await view.changes(), [set('dreamer tasks verify schedule', '30 2 * * *')]);
  });

  test('the switch turns a task off and on again, to its schedule or to the default', async () => {
    const view = await table();
    await view.press('config-task-switch:verify');
    assert.equal(view.flag('config-task-switch:verify', 'aria-checked'), 'false');
    assert.equal(view.focused(), 'config-task-switch:verify');
    await view.press('config-task-switch:curate');
    assert.deepEqual(await view.changes(), [set('dreamer tasks verify schedule', ''), set('dreamer tasks curate schedule', '0 4 * * 0')]);
    const again = await table({ dreamer: { schedules: { ...schedules, verify: '7 7 * * *' } } });
    await again.press('config-task-switch:verify');
    await again.press('config-task-switch:verify');
    assert.equal(again.flag('config-save', 'aria-disabled'), 'true');
  });

  test('keeps a detail open after a save, and marks the task with unsaved text', async () => {
    const view = await table();
    await view.press('config-task:verify');
    await view.type('config-input:dreamer.tasks.verify.schedule', '0 5 * * *');
    assert.equal(view.flag('config-task:verify', 'data-unsaved'), 'true');
    assert.equal(view.flag('config-task:curate', 'data-unsaved'), null);
    await view.press('config-save');
    await view.again();
    assert.equal(view.flag('config-task:verify', 'aria-expanded'), 'true');
  });

  test('has no switch and no field that work while a file has old Dreamer keys', async () => {
    const view = await table({ dreamer: { oldKeys: true } });
    await view.press('config-task:verify');
    assert.equal(view.flag('config-task-switch:verify', 'aria-disabled'), 'true');
    await view.press('config-task-switch:verify');
    assert.equal((view.byFocus('config-preset:verify') as unknown as { disabled: boolean }).disabled, true);
    assert.equal((view.input('dreamer.tasks.verify.schedule')!).readOnly, true);
    assert.equal(await view.changes(), null);
  });

  test('is not there while editing is off', async () => {
    const view = await table({ editing: false });
    assert.equal(view.root().find((element) => element.tagName === 'table'), undefined);
  });
});

describe('config editing: a setting that takes values for single models only', () => {
  const rules = [...PERMITTED, rule('execute_threshold_tokens', 'number', { min: 5_000, max: 2_000_000, integer: true, map: 'map' })];
  const rows = [...USER_ROWS, row('execute_threshold_tokens.default', 'unset', null)];
  const labels = (view: Awaited<ReturnType<typeof open>>) => view.byClass('config-field-label')
    .map((element) => element.textContent).filter((text) => text === 'Execute Threshold (tokens)');

  test('has one row, as the dashboard has one, and the form that adds a model', async () => {
    const view = await open({ permitted: rules, rows });
    await view.go('context');
    assert.equal(labels(view).length, 1);
    assert.ok(view.byFocus('config-add:execute_threshold_tokens'));
  });
});

describe('config editing: the values for single models', () => {
  const context = async (over: Over = {}) => {
    const view = await open(over);
    await view.go('context');
    return view;
  };
  const box = (view: Awaited<ReturnType<typeof context>>) => {
    const boxes = view.byClass('config-overrides');
    assert.equal(boxes.length, 1);
    return boxes[0]! as FakeElement & { open?: boolean };
  };
  const inside = (element: FakeElement, focus: string) => element.findAll((child) => child.getAttribute('data-focus') === focus).length;

  test('stand with the add forms in one closed line with the number of models, as in dashboard v0.21.7', async () => {
    const view = await context();
    const line = box(view);
    assert.equal(line.tagName, 'details');
    assert.equal(line.open ?? false, false);
    assert.equal(line.find((element) => element.tagName === 'summary')!.text, 'Per-model overrides 1 models');
    assert.equal(inside(line, 'config-input:cache_ttl.openai/gpt-5.5'), 1);
    assert.equal(inside(line, 'config-add:cache_ttl'), 1);
    assert.equal(inside(line, 'config-add:execute_threshold_tokens'), 1);
    assert.equal(inside(line, 'config-input:cache_ttl.default'), 0);
    // The raw key of a setting shows only with "Show config keys".
    const adder = line.find((element) => element.className === 'config-add' && inside(element, 'config-add:cache_ttl') > 0)!;
    assert.match(adder.text, /Cache TTL: add a value for one model/);
    assert.doesNotMatch(adder.findAll((element) => element.className !== 'config-field-key').map((element) => element.textContent).join(' '), /cache_ttl/);
    assert.equal(adder.find((element) => element.className === 'config-field-key')!.textContent, 'cache_ttl');
  });

  test('open the line for an unsaved value, and keep it open after the page is drawn again', async () => {
    const view = await context();
    await view.type('config-input:cache_ttl.openai/gpt-5.5', 'soon');
    assert.equal(box(view).open, true);
    await view.click('config-projects');
    await view.click('config-user');
    await settle();
    await view.go('context');
    assert.equal(box(view).open, true);
  });

  test('open the line for a text in an add form', async () => {
    const view = await context();
    await view.type('config-add-model:cache_ttl', 'openai/gpt-6');
    assert.equal(box(view).open, true);
    // The switch draws the page again.
    await view.go('general');
    await view.press('config-input:enabled');
    await view.go('context');
    assert.equal(box(view).open, true);
    assert.equal(view.byFocus('config-add-model:cache_ttl')!.value, 'openai/gpt-6');
  });

  test('keep the line as the user left it when the page is drawn again', async () => {
    const view = await context();
    const line = box(view);
    line.open = true;
    line.emit('toggle');
    await view.go('general');
    await view.press('config-input:enabled');
    await view.go('context');
    assert.notEqual(box(view), line);
    assert.equal(box(view).open, true);
  });

  test('keep the keyboard focus on the line that opens them, and on the example line, when the page is drawn again', async () => {
    const over: Over = { rows: [...USER_ROWS, row('protected_tools', 'value', '{}')] };
    const view = await context(over);
    for (const name of ['config-overrides', 'config-help']) {
      const summary = () => view.byClass(name)[0]!.children[0]!;
      const before = summary();
      before.focus();
      over.rows = [...over.rows!, row(`added_for_${name}`, 'value', '1')];
      await view.again();
      assert.notEqual(summary(), before, `${name}: drawn again`);
      assert.ok(document.activeElement as unknown === summary(), name);
    }
  });

  test('keep a field for the default outside the line, also where no default is set, as the dashboard does', async () => {
    const permitted = [...PERMITTED, rule('keep_reasoning_tokens', 'number', { min: 0, max: 1_000_000, map: 'value_or_map' })];
    const view = await context({
      permitted,
      rows: [...USER_ROWS, row('keep_reasoning_tokens.openai/gpt-5.5', 'value', '20000')],
      values: [...USER_VALUES, entry('keep_reasoning_tokens openai/gpt-5.5', 20_000)],
    });
    // Without an entry for every model, and with entries for single models only.
    for (const [key, text] of [['execute_threshold_tokens', 'Unset: use percentage'], ['keep_reasoning_tokens', 'Default: 10000']]) {
      const field = view.input(`${key}.default`)!;
      assert.ok(field, key);
      assert.equal(field.getAttribute('placeholder'), text);
      assert.equal(view.byClass('config-overrides')[0]!.findAll((element) => element === field).length, 0);
      assert.equal(view.byFocus(`config-input:${key}`), undefined);
    }
    await view.type('config-input:execute_threshold_tokens.default', '100000');
    assert.deepEqual(await view.changes(), [{ path: ['execute_threshold_tokens', 'default'], value: 100_000 }]);
  });

  /** A file with no value yet for the settings that take one for each model. */
  const unset = () => ({
    permitted: [...PERMITTED,
      rule('execute_threshold_percentage', 'number', { min: 20, max: 90, map: 'value_or_map_with_default', fallback: 65 }),
      rule('output_reserve', 'number', { min: 0, map: 'value_or_map_with_default' }),
      rule('keep_reasoning_tokens', 'number', { min: 0, max: 1_000_000, map: 'value_or_map' })],
    rows: USER_ROWS.filter((item) => !item.key.startsWith('cache_ttl')),
    values: USER_VALUES.filter((item) => item.path[0] !== 'cache_ttl'),
  });
  const addModel = async (view: Awaited<ReturnType<typeof context>>, key: string, value: string) => {
    await view.type(`config-add-model:${key}`, 'openai/gpt-5.5');
    await view.type(`config-add-value:${key}`, value);
    await view.press(`config-add:${key}`);
  };
  const BOTH_VALUES = [
    { key: 'cache_ttl', all: '2h', one: '1h', sent: { default: '2h', 'openai/gpt-5.5': '1h' } },
    { key: 'execute_threshold_percentage', all: '70', one: '50', sent: { default: 70, 'openai/gpt-5.5': 50 } },
    { key: 'output_reserve', all: '70', one: '50', sent: { default: 70, 'openai/gpt-5.5': 50 } },
    { key: 'keep_reasoning_tokens', all: '70', one: '50', sent: { default: 70, 'openai/gpt-5.5': 50 } },
  ];

  test('take a typed value for all models as the default when a model is added before a save', async () => {
    for (const { key, all, one, sent } of BOTH_VALUES) {
      const view = await context(unset());
      await view.type(`config-input:${key}`, all);
      await addModel(view, key, one);
      assert.equal(view.byFocus(`config-input:${key}`), undefined, key);
      assert.equal(view.input(`${key}.default`)!.value, all, key);
      assert.deepEqual(await view.changes(), [{ path: [key], value: sent }], key);
    }
  });

  test('send one change also when the model is added first and the value for all models after it', async () => {
    for (const { key, all, one, sent } of BOTH_VALUES) {
      const view = await context(unset());
      await addModel(view, key, one);
      assert.equal(view.byFocus(`config-input:${key}`), undefined, key);
      await view.type(`config-input:${key}.default`, all);
      assert.deepEqual(await view.changes(), [{ path: [key], value: sent }], key);
    }
  });

  test('do not lose a removed value for all models when a model is added: the default is asked for', async () => {
    const view = await context({ ...unset(), rows: [...unset().rows, row('cache_ttl', 'value', '1h')], values: [...unset().values, entry('cache_ttl', '1h')] });
    await view.type('config-input:cache_ttl', '');
    await addModel(view, 'cache_ttl', '2h');
    assert.equal(view.input('cache_ttl.default')!.value, '');
    assert.equal(await view.changes(), null);
  });

  test('keep a typed value for all models that the file now has for each model, and say that it is not sent', async () => {
    for (const { key, all, one } of BOTH_VALUES) {
      const over = unset();
      const view = await context(over);
      await view.type(`config-input:${key}`, all);
      // A different program writes a map, and the page reads the file again.
      over.rows.push(row(`${key}.openai/gpt-5.5`, 'value', one));
      over.values.push(entry(`${key} openai/gpt-5.5`, one));
      await view.again();
      await view.go('context');
      assert.equal(view.input(key)!.value, all, key);
      assert.equal(box(view).findAll((element) => element === view.input(key)).length, 0, key);
      // Two rows of the same name would not say which one holds the value.
      assert.equal(view.input(`${key}.default`), undefined, key);
      assert.match(view.text(), /now has a value for each model here, so this text is not sent/, key);
      assert.equal(await view.changes(), null, key);
      assert.equal(view.flag('config-discard', 'aria-disabled'), null, key);
      await view.press('config-discard');
      await view.go('context');
      assert.doesNotMatch(view.text(), /so this text is not sent/, key);
      assert.ok(view.input(`${key}.default`), key);
    }
  });

  test('show what an empty value means, as the dashboard does', async () => {
    const permitted = [...PERMITTED,
      rule('keep_reasoning_tokens', 'number', { min: 0, max: 1_000_000, map: 'value_or_map' }),
      rule('protected_tokens', 'number', { min: 4_000, max: 1_000_000 }),
      rule('output_reserve', 'number', { min: 0, map: 'value_or_map_with_default' })];
    const view = await context({ permitted });
    const hint = (key: string) => view.input(key)!.getAttribute('placeholder');
    assert.equal(hint('keep_reasoning_tokens'), 'Default: 10000');
    assert.equal(view.byFocus('config-add-value:execute_threshold_tokens')!.getAttribute('placeholder'), 'Unset: use percentage');
    assert.equal(hint('protected_tokens'), 'Derived from model window');
    assert.equal(hint('output_reserve'), 'Derived from model window');
    assert.equal(view.byFocus('config-add-model:cache_ttl')!.getAttribute('placeholder'), 'Select or type a model ID');
    // The value of a new entry: without one, the model takes the default of the setting.
    assert.equal(view.byFocus('config-add-value:cache_ttl')!.getAttribute('placeholder'), 'Default: 5m');
    // A cleared value of one model takes the default that the file has.
    await view.type('config-input:cache_ttl.openai/gpt-5.5', '');
    assert.equal(hint('cache_ttl.openai/gpt-5.5'), 'Default: 5m');
  });
});

describe('config editing: the model settings', () => {
  const model = (key: string, type: string, values: string[] | null = null) => ({ ...rule(key, type, { values }), group: 'model' });
  const LEVELS = ['off', 'low', 'high'];
  const MODELS = [
    ...PERMITTED,
    model('historian.opencode.model', 'model'), model('historian.opencode.fallback_models', 'model_list'),
    model('historian.opencode.variant', 'variant'),
    model('dreamer.opencode.model', 'model'), model('dreamer.pi.model', 'model'), model('dreamer.pi.thinking_level', 'choice', LEVELS),
    model('dreamer.opencode.tasks.verify.model', 'model'), model('dreamer.opencode.tasks.verify.variant', 'variant'),
    model('dreamer.pi.tasks.verify.model', 'model'), model('dreamer.pi.tasks.verify.thinking_level', 'choice', LEVELS),
  ];
  const modelRow = (key: string, value: string | null) =>
    ({ key, group: 'memory', show: value === null ? 'unset' : 'value', value, about: null });
  const ROWS = [...USER_ROWS, modelRow('historian.opencode.model', 'a/one'), modelRow('historian.opencode.fallback_models', '["a/two","a/three"]')];
  const VALUES = [...USER_VALUES, entry('historian opencode model', 'a/one'), entry('historian opencode fallback_models', ['a/two', 'a/three'])];
  const models = async (over: Over = {}) => {
    const view = await open({ permitted: MODELS, rows: ROWS, values: VALUES, ...over });
    await view.go('models');
    return view;
  };
  const project = async (over: Over = {}) => {
    const view = await models(over);
    await view.click('config-projects');
    await view.click('config-project-aaaa');
    await settle();
    await view.go('models');
    return view;
  };

  const cards = (view: Awaited<ReturnType<typeof models>>) => view.byClass('config-agent-card').map((card) => ({
    agent: card.find((element) => element.tagName === 'h3')!.textContent,
    labels: card.findAll((element) => element.className === 'config-field-label').map((element) => element.textContent),
  }));

  test('has the harness tabs of dashboard v0.21.7, each with a Historian card and a Dreamer card', async () => {
    const view = await models();
    const tabs = ['opencode', 'pi', 'omp'].map((harness) => view.byFocus(`config-harness-${harness}`)!);
    assert.deepEqual(tabs.map((tab) => [tab.textContent, tab.getAttribute('aria-pressed')]), [['OpenCode', 'true'], ['Pi', 'false'], ['OMP', 'false']]);
    assert.deepEqual(cards(view), [
      { agent: 'Historian', labels: ['Model', 'Default variant', 'Fallback Models'] },
      { agent: 'Dreamer', labels: ['Model'] },
    ]);
    assert.equal(view.byFocus('config-input:dreamer.pi.model'), undefined);
    await view.press('config-harness-pi');
    assert.equal(view.byFocus('config-harness-pi')!.getAttribute('aria-pressed'), 'true');
    assert.equal(view.byFocus('config-input:historian.opencode.model'), undefined);
    assert.deepEqual(cards(view), [{ agent: 'Dreamer', labels: ['Model', 'Default thinking level'] }]);
    // A control keeps its full name, which says which agent and harness it changes.
    assert.equal(view.byFocus('config-input:dreamer.pi.model')!.getAttribute('aria-label'), 'Dreamer · Pi · Model');
    assert.equal(view.flag('config-harness-pi', 'data-unsaved'), null);
  });

  test('marks the tab that holds unsaved text, and stays on it after a save', async () => {
    const view = await models();
    await view.press('config-harness-pi');
    await view.type('config-input:dreamer.pi.model', 'c/typed');
    await view.press('config-harness-opencode');
    assert.equal(view.byFocus('config-harness-pi')!.getAttribute('data-unsaved'), 'true');
    assert.equal(view.flag('config-harness-opencode', 'data-unsaved'), null);
    await view.press('config-harness-pi');
    assert.equal(view.input('dreamer.pi.model')!.value, 'c/typed');
    await view.press('config-save');
    await view.again();
    assert.equal(view.byFocus('config-harness-pi')!.getAttribute('aria-pressed'), 'true');
  });

  test('suggests the variants of dashboard v0.21.7 for OpenCode, where the host gives none', async () => {
    const view = await models();
    const field = view.byFocus('config-input:historian.opencode.variant')!;
    assert.equal(field.tagName, 'input');
    const list = view.root().find((element) => element.tagName === 'datalist' && element.getAttribute('id') === field.getAttribute('list'))!;
    assert.deepEqual(list.children.map((option) => option.value), ['minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
  });

  test('with editing off has no tabs and no cards', async () => {
    const view = await models({ editing: false });
    assert.equal(view.byClass('config-agent-card').length, 0);
    assert.equal(view.byFocus('config-harness-pi'), undefined);
    assert.ok(view.text().includes('Historian · OpenCode · Model'));
  });

  test('says that each control of a model is named', async () => {
    const view = await models();
    const add = view.byFocus('config-list-add:historian.opencode.fallback_models')!;
    assert.match(add.getAttribute('aria-label')!, /provider\/model$/);
    assert.equal(add.getAttribute('placeholder'), '— Add fallback model —');
  });

  test('show what an empty model setting means, as the dashboard does', async () => {
    const view = await models({ rows: USER_ROWS, values: USER_VALUES });
    const hint = (focus: string) => view.byFocus(focus)!.getAttribute('placeholder');
    assert.equal(hint('config-input:historian.opencode.model'), '— Use fallback chain —');
    assert.equal(hint('config-input:historian.opencode.variant'), 'Use harness default');
    const empty = () => view.byClass('model-chain-empty').map((element) => element.textContent).filter(Boolean);
    assert.deepEqual(empty(), ['Using built-in fallback chain']);
    await view.type('config-list-add:historian.opencode.fallback_models', 'a/two');
    await view.press('config-list-confirm:historian.opencode.fallback_models');
    assert.deepEqual(empty(), []);
    await view.press('config-harness-pi');
    const level = view.byFocus('config-input:dreamer.pi.thinking_level')!;
    assert.equal(level.children[0]!.textContent, 'Use harness default');
  });

  test('a model is typed, or chosen with the picker of the host', async () => {
    const asked: string[] = [];
    const view = await models({ picker: async (current) => { asked.push(current); return 'b/chosen'; } });
    await view.click('config-pick:historian.opencode.model');
    await settle();
    assert.deepEqual(asked, ['a/one']);
    assert.equal(view.input('historian.opencode.model')!.value, 'b/chosen');
    assert.match(view.text(), /sends memory and conversation history/);
    await view.press('config-harness-pi');
    await view.type('config-input:dreamer.pi.model', 'c/typed');
    assert.equal(view.byFocus('config-pick:dreamer.pi.model'), undefined);
    assert.deepEqual(await view.changes(), [set('historian opencode model', 'b/chosen'), set('dreamer pi model', 'c/typed')]);
  });

  /** As OpenChamber's picker does: it takes the focus out of the frame and gives it back to nothing. */
  const taken = (): void => { Object.assign(document, { activeElement: document.body }); };
  const later = () => new Promise((resolve) => setTimeout(resolve, 200));
  const pickAt = 'config-pick:historian.opencode.model';
  /** The view on the page, where the focus is looked for after the picker. */
  const onPage = async (over: Over) => {
    const view = await models(over);
    (document.body as unknown as FakeElement).append(view.root());
    return view;
  };

  for (const [how, answer] of [['a choice', 'b/chosen'], ['a close without a choice', null]] as const) {
    test(`puts the focus back on the picker button after ${how}`, async () => {
      const view = await onPage({ picker: async () => { taken(); return answer; } });
      await view.press(pickAt);
      await settle();
      assert.equal(view.focused(), pickAt);
    });
  }

  test('puts the focus back on the picker button after a picker that failed', async () => {
    const view = await onPage({ picker: async () => { taken(); throw new Error('closed'); } });
    await view.press(pickAt);
    await settle();
    assert.equal(view.focused(), pickAt);
  });

  test('puts the focus back once more when the host takes it after the answer', async () => {
    const view = await onPage({ picker: async () => { setTimeout(taken, 20); return null; } });
    await view.press(pickAt);
    await later();
    assert.equal(view.focused(), pickAt);
  });

  test('leaves the focus on another control that the user went to after the picker', async () => {
    const view = await onPage({ picker: async () => { taken(); return null; } });
    await view.press(pickAt);
    await settle();
    view.byFocus('config-input:historian.opencode.model')!.focus();
    await later();
    assert.equal(view.focused(), 'config-input:historian.opencode.model');
  });

  test('has no picker button where the host has none', async () => {
    const view = await models();
    assert.ok(view.input('historian.opencode.model'));
    assert.equal(view.anywhere('config-pick:historian.opencode.model'), undefined);
  });

  test('says that the picker did not open, and keeps the model', async () => {
    const view = await models({ picker: async () => { throw new Error('UNSUPPORTED'); } });
    await view.click('config-pick:historian.opencode.model');
    await settle();
    assert.match(view.text(), /did not open/);
    assert.equal(view.input('historian.opencode.model')!.value, 'a/one');
  });

  test('drops a choice that comes after the user went to another file', async () => {
    let choose = (_model: string) => undefined as void;
    const view = await models({ picker: () => new Promise<string>((resolve) => { choose = resolve; }) });
    await view.click('config-pick:historian.opencode.model');
    await view.click('config-projects');
    choose('b/late');
    await settle();
    await view.click('config-user');
    await view.go('models');
    assert.equal(view.input('historian.opencode.model')!.value, 'a/one');
    assert.equal(view.flag('config-save', 'aria-disabled'), 'true');
  });

  test('sends nothing for a text that is no provider/model', async () => {
    const view = await models();
    for (const text of ['one', '-a/b', 'https://example.invalid/m', 'a/b c']) {
      await view.type('config-input:historian.opencode.model', text);
      assert.equal(view.flag('config-input:historian.opencode.model', 'aria-invalid'), 'true', text);
      assert.equal(view.flag('config-save', 'aria-disabled'), 'true', text);
    }
    assert.match(view.text(), /provider\/model/);
  });

  test('a thinking level is chosen from its list', async () => {
    const view = await models();
    await view.press('config-harness-pi');
    const select = view.byFocus('config-input:dreamer.pi.thinking_level')!;
    assert.equal(select.tagName, 'select');
    assert.deepEqual(select.children.map((option) => option.value), ['', ...LEVELS]);
    select.value = 'high';
    select.emit('change');
    await settle();
    assert.deepEqual(await view.changes(), [set('dreamer pi thinking_level', 'high')]);
  });

  test('the fallback list loses and gains models, and the focus stays in it', async () => {
    const view = await models();
    await view.press('config-list-remove:historian.opencode.fallback_models:0');
    assert.equal(view.focused(), 'config-list-add:historian.opencode.fallback_models');
    await view.type('config-list-add:historian.opencode.fallback_models', 'nonsense');
    assert.equal(view.flag('config-list-confirm:historian.opencode.fallback_models', 'aria-disabled'), 'true');
    await view.type('config-list-add:historian.opencode.fallback_models', 'b/four');
    await view.press('config-list-confirm:historian.opencode.fallback_models');
    assert.equal(view.byFocus('config-list-add:historian.opencode.fallback_models')!.value, '');
    assert.deepEqual(await view.changes(), [set('historian opencode fallback_models', ['a/three', 'b/four'])]);
  });

  test('an emptied fallback list removes the setting', async () => {
    const view = await models();
    await view.press('config-list-remove:historian.opencode.fallback_models:1');
    await view.press('config-list-remove:historian.opencode.fallback_models:0');
    assert.deepEqual(await view.changes(), [gone('historian opencode fallback_models')]);
  });

  test('the picker adds to the fallback list', async () => {
    const view = await models({ picker: async () => 'b/four' });
    await view.click('config-pick:historian.opencode.fallback_models');
    await settle();
    // A model that is in the list is not added again.
    await view.type('config-list-add:historian.opencode.fallback_models', 'a/two');
    await view.press('config-list-confirm:historian.opencode.fallback_models');
    assert.deepEqual(await view.changes(), [set('historian opencode fallback_models', ['a/two', 'a/three', 'b/four'])]);
  });

  test('has no controls for a list with a hidden entry', async () => {
    const view = await models({ values: [...VALUES.slice(0, -1), entry('historian opencode fallback_models', null, true)] });
    assert.equal(view.anywhere('config-list-add:historian.opencode.fallback_models'), undefined);
    assert.ok(view.input('historian.opencode.model'));
  });

  test('leaves an entry with its own settings alone, and says so', async () => {
    const view = await models({ values: [
      ...USER_VALUES, entry('historian opencode model', { model: 'a/one', variant: 'high' }),
      entry('historian opencode fallback_models', ['a/two', { model: 'a/three' }]),
    ] });
    assert.equal(view.input('historian.opencode.model'), undefined);
    assert.equal(view.anywhere('config-list-add:historian.opencode.fallback_models'), undefined);
    assert.match(view.text(), /own settings/);
  });

  test('the override of a task shows nothing to type over an entry with its own settings or a hidden value, and says so', async () => {
    for (const [kept, said] of [[entry('dreamer pi tasks verify model', { model: 'a/one', thinking_level: 'high' }), /a\/one.*own settings/],
      [entry('dreamer pi tasks verify model', null, true), /hidden/]] as const) {
      const view = await models({ values: [...USER_VALUES, kept] });
      await view.go('schedule');
      await view.press('config-task-harness-pi');
      assert.equal(view.byFocus('config-input:dreamer.pi.tasks.verify.model'), undefined);
      assert.match(view.text(), said);
      assert.equal(await view.changes(), null);
    }
  });

  test('a text typed before the file got its own settings there is not sent, and the page says so', async () => {
    for (const kept of [entry('historian opencode model', { model: 'a/one', variant: 'high' }),
      entry('historian opencode model', null, true)]) {
      const values: object[] = [...USER_VALUES];
      const view = await models({ values });
      await view.type('config-input:historian.opencode.model', 'b/typed');
      await view.go('general');
      await view.type('config-input:toast_duration_ms', '6000');
      values.push(kept);
      await view.again();
      assert.match(view.text(), /is not changed/);
      assert.deepEqual(await view.changes(), [set('toast_duration_ms', 6_000)]);
    }
  });

  test('a project has no field for a Historian model, and shows what it inherits', async () => {
    const view = await project();
    assert.equal(view.anywhere('config-input:historian.opencode.model'), undefined);
    assert.deepEqual(view.byClass('config-agent-card').map((card) => card.find((element) => element.tagName === 'h3')!.textContent), ['Dreamer']);
    assert.ok(view.text().includes('Historian model settings are user-config only.'));
    assert.equal(view.input('dreamer.opencode.model')!.value, '');
    await view.type('config-input:dreamer.opencode.model', 'b/mine');
    assert.deepEqual(await view.changes(), [set('dreamer opencode model', 'b/mine')]);
  });

  test('sets the model of one task for one harness in its row, with its thinking level in the detail', async () => {
    const view = await models();
    await view.go('schedule');
    assert.equal(view.byFocus('config-input:dreamer.pi.tasks.verify.model'), undefined);
    assert.equal(view.input('dreamer.opencode.tasks.verify.model')!.getAttribute('placeholder'), 'Use harness model');
    await view.press('config-task-harness-pi');
    await view.type('config-input:dreamer.pi.tasks.verify.model', 'b/task');
    await view.press('config-task:verify');
    const level = view.byFocus('config-input:dreamer.pi.tasks.verify.thinking_level')!;
    assert.equal(level.tagName, 'select');
    await view.type('config-input:dreamer.pi.tasks.verify.thinking_level', 'high');
    assert.deepEqual(await view.changes(), [
      set('dreamer pi tasks verify model', 'b/task'), set('dreamer pi tasks verify thinking_level', 'high'),
    ]);
  });
});

describe('the position of the section tabs', () => {
  test('stays after a save, on a page that is too narrow for all of them', async () => {
    const view = await open();
    await view.type('config-input:toast_duration_ms', '8000');
    view.byClass('config-section-index')[0]!.scrollLeft = 200;
    await view.press('config-save');
    assert.equal(view.sent().length, 1);
    assert.equal(view.byClass('config-section-index')[0]!.scrollLeft, 200);
  });
});

describe('config editing: Discard gives up every text of the file', () => {
  const model = (key: string, type: string) => ({ ...rule(key, type), group: 'model' });
  const MODELS = [...PERMITTED, model('historian.opencode.model', 'model'), model('historian.opencode.fallback_models', 'model_list')];
  const modelRow = (key: string, value: string | null) =>
    ({ key, group: 'memory', show: value === null ? 'unset' : 'value', value, about: null });
  const ROWS = [...USER_ROWS, modelRow('historian.opencode.model', 'a/one'), modelRow('historian.opencode.fallback_models', null)];
  const VALUES = [...USER_VALUES, entry('historian opencode model', 'a/one')];
  type Opened = Awaited<ReturnType<typeof open>>;
  const value = (view: Opened, focus: string) =>
    (view.root().find((element) => element.getAttribute('data-focus') === focus) as unknown as FakeElement).value;
  /** Discard can be pressed, and afterwards nothing is unsaved. */
  const discard = async (view: Opened) => {
    assert.equal(view.unsaved(), true);
    assert.equal(view.flag('config-discard', 'aria-disabled'), null);
    await view.press('config-discard');
    assert.equal(view.unsaved(), false);
    assert.equal(view.flag('config-discard', 'aria-disabled'), 'true');
  };

  test('in the add fields, which are empty afterwards', async () => {
    const view = await open({ permitted: MODELS, rows: ROWS, values: VALUES });
    for (const [section, focus] of [['context', 'config-add-model:cache_ttl'], ['context', 'config-add-value:cache_ttl'],
      ['models', 'config-list-add:historian.opencode.fallback_models']] as const) {
      await view.go(section);
      await view.type(focus, 'half');
      await discard(view);
      assert.equal(value(view, focus), '', focus);
      await view.again();
      assert.equal(value(view, focus), '', focus);
    }
  });

  test('in an add field of another section', async () => {
    const view = await open({ permitted: MODELS, rows: ROWS, values: VALUES });
    await view.go('models');
    await view.type('config-list-add:historian.opencode.fallback_models', 'a/two');
    await view.go('general');
    await discard(view);
    assert.equal(value(view, 'config-list-add:historian.opencode.fallback_models'), '');
  });

  test('of a model that is kept, as the file got an entry with its own settings', async () => {
    const over: Over = { permitted: MODELS, rows: ROWS, values: VALUES };
    const view = await open(over);
    await view.go('models');
    await view.type('config-input:historian.opencode.model', 'c/typed');
    over.values = [...USER_VALUES, entry('historian opencode model', { model: 'a/one', variant: 'high' })];
    await view.again();
    await discard(view);
  });

  test('that is what the file says now', async () => {
    const over: Over = {};
    const view = await open(over);
    await view.type('config-input:toast_duration_ms', '5000');
    over.values = [...USER_VALUES.slice(1), entry('toast_duration_ms', 5_000)];
    await view.again();
    await discard(view);
  });

  test('in an add field, after editing was switched off', async () => {
    let editing = true;
    const view = await open({ get editing() { return editing; } });
    await view.go('context');
    await view.type('config-add-model:cache_ttl', 'half');
    editing = false;
    await view.again();
    await view.press('config-discard');
    assert.equal(view.unsaved(), false);
    assert.equal(view.byFocus('config-discard'), undefined);
  });
});

describe('config editing: a model entry with its own settings', () => {
  test('has one row for each of its settings, with its own name and the note that the page does not change it', async (t) => {
    const folder = await mkdtemp(path.join(os.tmpdir(), 'mc-own-form-'));
    t.after(() => rm(folder, { recursive: true, force: true }));
    const file = path.join(folder, 'magic-context.jsonc');
    await writeFile(file, JSON.stringify({ historian: { opencode: { model: { model: 'a/one', variant: 'high' } } } }), { mode: 0o600 });
    const paths = { magicContextDatabase: path.join(folder, 'context.db'), openCodeDatabase: path.join(folder, 'opencode.db'), magicContextUserConfig: file };
    const config = await readUserConfig(paths);
    const settings = await readSettings(paths, { scope: 'user' });
    const view = await open({ rows: config.user.rows, settings });
    await view.go('models');
    const card = view.byClass('config-agent-card')[0]!;
    const fields = card.findAll((element) => element.className.split(' ').includes('config-field')).map((field) => ({
      label: field.find((element) => element.className === 'config-field-label')!.textContent,
      key: field.find((element) => element.className === 'config-field-key')!.textContent,
      kept: field.findAll((element) => element.textContent === 'Written with its own settings in the file. Change it there.').length,
      controls: field.findAll((element) => element.tagName === 'input' || element.tagName === 'select').length,
    }));
    assert.deepEqual(fields.filter((field) => field.key.startsWith('historian.opencode.model.')), [
      { label: 'Model · Model', key: 'historian.opencode.model.model', kept: 1, controls: 0 },
      { label: 'Model · Variant', key: 'historian.opencode.model.variant', kept: 1, controls: 0 },
    ]);
    const labels = fields.map((field) => field.label);
    assert.deepEqual(labels, [...new Set(labels)]);
  });
});

describe('config editing: the add form of the values for single models', () => {
  test('refuses "default" as the name of a model', async () => {
    const view = await open();
    await view.go('context');
    await view.type('config-add-model:cache_ttl', ' default ');
    await view.type('config-add-value:cache_ttl', '30m');
    assert.equal(view.flag('config-add:cache_ttl', 'aria-disabled'), 'true');
    await view.press('config-add:cache_ttl');
    assert.equal(await view.changes(), null);
    await view.type('config-add-model:cache_ttl', 'defaults/one');
    assert.equal(view.flag('config-add:cache_ttl', 'aria-disabled'), null);
  });
});

describe('config editing: unsaved text of a file that cannot be changed any more', () => {
  test('can be given up', async () => {
    const over: Over = {};
    const view = await open(over);
    await view.type('config-input:toast_duration_ms', '6000');
    over.blocked = 'link_refused';
    await view.again();
    assert.equal(view.unsaved(), true);
    await view.press('config-discard');
    assert.equal(view.unsaved(), false);
    assert.equal(view.byFocus('config-discard'), undefined);
    assert.match(view.text(), /cannot be changed safely/);
  });

  const kept = /text that you typed and did not save/i;
  /** The user leaves the view and comes back, or looks at the list of projects and comes back to the file. */
  const ways = {
    'after leaving the view': async (view: Awaited<ReturnType<typeof open>>, between: () => void) => {
      view.view.leave!();
      between();
      view.view.render();
      await Promise.all(view.view.resources().map((resource) => resource.reload()));
      await settle();
    },
    'after another file': async (view: Awaited<ReturnType<typeof open>>, between: () => void) => {
      await view.press('config-projects');
      between();
      await view.again();
      await view.press('config-user');
    },
  };

  for (const [way, go] of Object.entries(ways)) {
    for (const [why, change, readBefore] of [
      // The page reads the setting again when the user is back from OpenChamber's settings.
      ['editing was turned off', (over: Over) => { over.editing = false; }, true],
      ['the settings cannot be read', (over: Over) => { over.settingsFail = true; }, false],
    ] as const) {
      test(`says that the text is unsaved and offers Discard ${way}, when ${why}`, async () => {
        const over: Over = {};
        const view = await open(over);
        await view.type('config-input:toast_duration_ms', '6000');
        if (readBefore) {
          change(over);
          await view.again();
        }
        await go(view, () => { if (!readBefore) change(over); });
        assert.equal(view.unsaved(), true);
        assert.equal(view.byFocus('config-save'), undefined);
        assert.match(view.text(), kept);
        // The editor is a column that stretches its children. In a box of its own the button keeps its width.
        const column = view.byClass('config-editor')[0]! as unknown as FakeElement;
        assert.ok(!column.children.includes(view.byFocus('config-discard') as unknown as FakeElement));
        await view.press('config-discard');
        assert.equal(view.unsaved(), false);
        assert.equal(view.byFocus('config-discard'), undefined);
        assert.doesNotMatch(view.text(), kept);
      });
    }
  }

  test('says nothing about unsaved text when there is none, or while the settings are being read', async () => {
    const off = await open({ editing: false });
    assert.doesNotMatch(off.text(), kept);
    const failed = await open({ settingsFail: true });
    assert.doesNotMatch(failed.text(), kept);
    assert.equal(failed.byFocus('config-discard'), undefined);
  });

  for (const [why, change] of [
    ['the file cannot be changed', (over: Over) => { over.blocked = 'link_refused'; }],
    ['editing was turned off', (over: Over) => { over.editing = false; }],
  ] as const) {
    test(`moves the focus to the chosen section after a Discard that takes the button away, when ${why}`, async () => {
      const over: Over = {};
      const view = await open(over);
      await view.go('context');
      await view.go('general');
      await view.type('config-input:toast_duration_ms', '6000');
      await view.go('context');
      change(over);
      await view.again();
      await view.press('config-discard');
      assert.equal(view.byFocus('config-discard'), undefined);
      assert.equal(view.focused(), 'config-section-context');
    });
  }

  test('has no Discard when there is none', async () => {
    const view = await open({ blocked: 'link_refused' });
    assert.equal(view.byFocus('config-discard'), undefined);
  });
});
