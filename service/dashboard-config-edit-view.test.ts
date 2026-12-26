import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { configView } from '../dashboard/controller-config.js';
import type { FakeElement } from './fake-dom.js';
import { envelope, openView, settle, type Ask } from './dashboard-view-harness.js';

const row = (key: string, show = 'value', value: string | null = 'x') => ({ key, group: 'general', show, value, about: null });
const rule = (key: string, type: string, extra: object = {}) =>
  ({ key, group: 'general', type, min: null, max: null, integer: false, map: null, fallback: null, ...extra });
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
  editing?: boolean;
  rows?: object[];
  values?: object[];
  inherited?: object[];
  blocked?: string | null;
  dreamer?: object;
};

const open = async (over: Over = {}) => {
  let tokens = 1;
  const settingsOf = (query: Record<string, string>) => ({
    ...envelope, id: query.scope === 'user' ? null : query.id, token: over.blocked ? null : `token-${tokens++}`,
    blocked: over.blocked ?? null,
    permitted: query.scope === 'user' ? PERMITTED : PERMITTED.filter((item) => item.key !== 'language'),
    values: over.values ?? (query.scope === 'user' ? USER_VALUES : [entry('toast_duration_ms', 9_000)]),
    inherited: over.inherited ?? (query.scope === 'user' ? [] : USER_VALUES),
    dreamer: { block: true, inheritedBlock: false, disabled: false, legacyOff: false, oldKeys: false,
      schedules: { verify: '0 3 * * *' }, inheritedSchedules: {}, defaults: { verify: '0 3 * * *' }, ...over.dreamer },
  });
  const view = await openView(configView, ({ path, query }: Ask) => path === '/dashboard/config'
    ? { ...envelope, user: { state: 'ready', path: '/home/x/magic-context.jsonc', rows: over.rows ?? USER_ROWS, truncated: false },
      projects: [{ id: 'aaaa', name: 'one', path: '/work/one', state: 'ready' }], projectCount: 1, truncated: false }
    : path === '/dashboard/config/project'
      ? { ...envelope, project: query!.id, file: { state: 'ready', path: '/work/one/.cortexkit/magic-context.jsonc', rows: [row('toast_duration_ms', 'value', '9000')], truncated: false } }
      : path === '/dashboard/editing' ? { ...envelope, editing: over.editing ?? true, copies: 0 }
        : path === '/dashboard/settings' ? settingsOf(query!)
          : null);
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
    assert.equal(view.input('language')!.readOnly, true);
    assert.equal(view.flag('config-input:enabled', 'aria-disabled'), 'true');
    assert.equal(view.flag('config-discard', 'aria-disabled'), 'true');
    await view.click('config-input:enabled');
    await view.press('config-discard');
    await held.release();
    assert.equal(view.sent().length, 1);
    assert.equal(view.input('toast_duration_ms')!.value, '6000');
    assert.equal(view.input('toast_duration_ms')!.readOnly, false);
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

  test('has no form for an entry while the file has one value for all models', async () => {
    const view = await open({
      rows: [row('cache_ttl', 'value', '5m')], values: [entry('cache_ttl', '5m')],
    });
    assert.ok(view.input('cache_ttl'));
    assert.equal(view.anywhere('config-add:cache_ttl'), undefined);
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
    await view.type('config-input:dreamer.tasks.verify.schedule', '0 5 * * *');
    assert.match(view.text(), /turns the Dreamer on|turns the Dreamer on with/);
  });

  test('that old Dreamer keys keep the tasks read-only', async () => {
    const view = await open({ dreamer: { oldKeys: true } });
    assert.match(view.text(), /old form/);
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
