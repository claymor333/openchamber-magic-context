import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { renderConfigFile, renderConfigProjects } from '../dashboard/view-config.js';
import { FakeElement, installFakeDocument } from './fake-dom.js';

beforeEach(() => installFakeDocument());

const row = (key: string, group: 'general' | 'memory' | 'history' | 'advanced', extra: Record<string, unknown> = {}) =>
  ({ key, group, show: 'value' as const, value: 'x', about: null as string | null, ...extra });
const file = {
  state: 'ready' as const, path: '/home/x/.config/cortexkit/magic-context.jsonc', truncated: false,
  rows: [
    row('enabled', 'general', { show: 'default', value: 'true' }),
    row('compaction.enabled', 'history', { value: 'false' }),
    row('memory.enabled', 'memory', { value: 'true' }),
    row('smart_notes.enabled', 'memory', { value: 'false' }),
    row('memory.injection_budget_tokens', 'memory', { show: 'unset', value: null, about: 'From the schema.' }),
  ],
};

const render = (ui?: { section: string; keys: boolean }) => renderConfigFile(file, 'en', ui) as unknown as FakeElement;
const withClass = (container: FakeElement, name: string) => container.findAll((element) => element.className.split(' ').includes(name));
const panels = (view: FakeElement) => withClass(view, 'config-section-panel');
const visible = (view: FakeElement) => panels(view).filter((panel) => !panel.hidden).map((panel) => panel.find((element) => element.tagName === 'h2')!.textContent);

describe('dashboard config page', () => {
  test('has the numbered sections of the dashboard, with smart notes on its own, and shows one', () => {
    const view = render();
    const items = withClass(view, 'config-section-item');
    assert.deepEqual(items.map((item) => item.text), ['01 General', '02 History', '03 Memory & search', '04 Smart notes']);
    assert.deepEqual(visible(view), ['General']);
    items[2]!.emit('click');
    assert.deepEqual(visible(view), ['Memory & search']);
    assert.equal(items[2]!.getAttribute('aria-current'), 'page');
    assert.equal(items[0]!.getAttribute('aria-current'), null);
  });

  test('names a setting as the dashboard does and marks the ones that need a restart', () => {
    const view = render();
    assert.deepEqual(withClass(view, 'config-field-label').map((element) => element.textContent),
      ['Enabled', 'Compaction Management', 'Memory Enabled', 'Injection Budget (tokens)', 'Smart Notes Enabled']);
    assert.deepEqual(withClass(view, 'config-restart-badge').map((element) => element.textContent), ['Restart']);
    assert.match(view.text, /Max tokens for memory injection/);
  });

  test('keeps the keys out of sight until Show config keys', () => {
    const ui = { section: '', keys: false };
    const view = render(ui);
    const editor = view.find((element) => element.className.split(' ').includes('config-editor'))!;
    assert.ok(!editor.className.includes('show-config-keys'));
    const toggle = view.find((element) => element.getAttribute('data-focus') === 'config-keys')!;
    toggle.emit('click');
    assert.ok(editor.className.includes('show-config-keys'));
    assert.equal(ui.keys, true);
    assert.equal(toggle.getAttribute('aria-pressed'), 'true');
    assert.ok(render(ui).find((element) => element.className.includes('show-config-keys')));
  });

  test('says which file it is, and offers no way to write it or to see its text', () => {
    const view = render();
    assert.match(view.text, /magic-context\.jsonc/);
    assert.match(view.text, /Shared CortexKit user config/);
    assert.doesNotMatch(view.text, /Save|Raw JSONC|Create with defaults|Edit/);
    assert.equal(view.find((element) => element.tagName === 'input' || element.tagName === 'textarea'), undefined);
  });

  test('shows a project as a card and says when there is none', () => {
    const list = renderConfigProjects({ projects: [{ id: 'abc', name: 'one', path: '/p/one', state: 'ready' }], projectCount: 2, truncated: false }, '', 'en', () => undefined) as unknown as FakeElement;
    assert.deepEqual(withClass(list, 'card').map((card) => card.text), ['project one /p/one · .cortexkit']);
    const none = renderConfigProjects({ projects: [], projectCount: 2, truncated: false }, '', 'en', () => undefined) as unknown as FakeElement;
    assert.match(none.text, /No project-level configs found/);
  });
});

describe('dashboard config help', () => {
  const helped = {
    state: 'ready' as const, path: '/p', truncated: false,
    rows: [
      row('temporal_awareness', 'history', { value: 'true' }),
      row('cache_ttl.default', 'general', { value: '5m' }),
      row('protected_tools', 'general', { value: '{}' }),
      row('enabled', 'general'),
    ],
  };

  test('offers the dashboard help text with its link, opened by the host', () => {
    const opened: string[] = [];
    const view = renderConfigFile(helped, 'en', { section: 'history', keys: false }, 'user', (url) => opened.push(url)) as unknown as FakeElement;
    const buttons = view.findAll((element) => element.className === 'config-help-button');
    assert.deepEqual(buttons.map((element) => element.getAttribute('aria-label')).sort(), ['Help: Cache TTL', 'Help: Temporal Awareness']);
    const temporal = buttons.find((element) => element.getAttribute('aria-label') === 'Help: Temporal Awareness')!;
    const popover = () => view.find((element) => element.className === 'config-help-popover' && /Temporal Awareness/.test(element.text))!;
    assert.equal(popover().hidden, true);
    temporal.emit('click');
    assert.equal(popover().hidden, false);
    assert.equal(temporal.getAttribute('aria-expanded'), 'true');
    assert.match(popover().text, /session pacing/);
    popover().find((element) => element.tagName === 'a')!.emit('click', { preventDefault: () => undefined });
    assert.deepEqual(opened, ['https://docs.cortexkit.io/magic-context/reference/configuration/']);
    assert.equal(popover().hidden, true);
  });

  test('has the example and caveats of protected tools', () => {
    const view = render();
    assert.equal(view.find((element) => element.tagName === 'details'), undefined);
    const details = (renderConfigFile(helped, 'en') as unknown as FakeElement).find((element) => element.tagName === 'details')!;
    assert.match(details.text, /^Example and caveats /);
    assert.match(details.text, /leading mcp_/);
  });
});

describe('dashboard config help texts of the page', () => {
  test('are in the locale of the host', () => {
    const view = renderConfigFile({ state: 'ready', path: '/p', truncated: false, rows: [row('temporal_awareness', 'history'), row('protected_tools', 'general', { value: '{}' })] },
      'de', { section: 'history', keys: false }) as unknown as FakeElement;
    const toggle = view.find((element) => element.className === 'config-help-button')!;
    assert.equal(toggle.getAttribute('aria-label'), 'Hilfe: Temporal Awareness');
    assert.equal(view.find((element) => element.tagName === 'a')!.text, 'Mehr erfahren ↗');
  });
});
