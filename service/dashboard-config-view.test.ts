import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, beforeEach, describe, test } from 'node:test';
import { renderConfigFile, renderConfigProjects } from '../dashboard/view-config.js';
import { createStores, removeRoots } from './dashboard-fixtures.js';
import { readUserConfig } from './dashboard-config.js';
import { FakeElement, installFakeDocument } from './fake-dom.js';

after(async () => { await removeRoots(); });

beforeEach(() => installFakeDocument());

const row = (key: string, group: 'general' | 'context' | 'memory' | 'advanced', extra: Record<string, unknown> = {}) =>
  ({ key, group, show: 'value' as const, value: 'x', about: null as string | null, ...extra });
const file = {
  state: 'ready' as const, path: '/home/x/.config/cortexkit/magic-context.jsonc', truncated: false,
  rows: [
    row('enabled', 'general', { show: 'default', value: 'true' }),
    row('compaction.enabled', 'context', { value: 'false' }),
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
    assert.deepEqual(items.map((item) => item.text), ['01 General', '02 Context window', '03 Memory & search', '04 Smart notes']);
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
    // Magic Context reads none of these again while it runs.
    assert.equal(withClass(view, 'config-restart-badge').length, 5);
    assert.match(view.text, /Max tokens for memory injection/);
  });

  test('marks each setting that Magic Context does not read again while it runs, and says what the mark means', () => {
    const keys = ['execute_threshold_percentage', 'cache_ttl', 'cache_ttl.openai/gpt-5.5', 'historian.opencode.model',
      'dreamer.tasks.verify.schedule', 'dreamer.opencode.tasks.curate.model', 'memory.auto_promote', 'memory.enabled', 'language'];
    const view = renderConfigFile({ ...file, rows: [...keys.map((key) => row(key, 'general')), row('made_up', 'advanced', { show: 'unknown' })] }, 'en') as unknown as FakeElement;
    const marked = withClass(view, 'config-field').filter((field) => withClass(field, 'config-restart-badge').length)
      .map((field) => withClass(field, 'config-field-key')[0]?.textContent).sort();
    assert.deepEqual(marked, ['execute_threshold_percentage', 'language', 'memory.enabled']);
    assert.match(view.text, /A setting marked Restart applies when OpenCode starts again/);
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

/** The rows that the service sends for a user file with this text. */
const userRows = async (config: Record<string, unknown>) => {
  const stores = await createStores();
  const userFile = path.join(stores.root, 'magic-context.jsonc');
  await fs.writeFile(userFile, JSON.stringify(config));
  const view = await readUserConfig({ magicContextDatabase: stores.context, openCodeDatabase: stores.openCode, magicContextUserConfig: userFile });
  return view.user;
};

/** The keys of each section, by the section's title. */
const keysBySection = (view: FakeElement): Record<string, string[]> => Object.fromEntries(panels(view).map((panel) =>
  [panel.find((element) => element.tagName === 'h2')!.textContent, withClass(panel, 'config-field-key').map((element) => element.textContent)]));

const harnessKeys = (harness: string, qualifier: string) => ['historian', 'dreamer'].flatMap((agent) =>
  ['model', qualifier, 'fallback_models'].map((name) => `${agent}.${harness}.${name}`));

describe('config sections of dashboard v0.21.7', () => {
  test('holds in each section the settings of the dashboard in its order, and the rest in Other settings', async () => {
    const view = renderConfigFile(await userRows({ dreamer: { opencode: { tasks: { verify: { model: 'a/b' } } } }, made_up: 1 }), 'en') as unknown as FakeElement;
    const sections = keysBySection(view);
    assert.deepEqual(withClass(view, 'config-section-item').map((item) => item.text), ['01 General', '02 Context window', '03 History',
      '04 Memory & search', '05 Background models', '06 Dreamer schedule', '07 Prompt surface', '08 Smart notes', '09 Advanced', '10 Other settings']);
    assert.deepEqual(sections.General, ['enabled', 'allow_home_project', 'language', 'toast_duration_ms']);
    // The token threshold has one row, though Magic Context also names its default as a setting.
    assert.deepEqual(sections['Context window'], ['cache_ttl', 'execute_threshold_percentage', 'execute_threshold_tokens',
      'output_reserve', 'keep_reasoning_tokens', 'protected_tokens', 'compaction.enabled', 'protected_tools']);
    assert.deepEqual(sections.History, ['history_budget_percentage', 'historian_timeout_ms', 'commit_cluster_trigger.enabled',
      'commit_cluster_trigger.min_clusters', 'temporal_awareness', 'caveman_text_compression.enabled']);
    assert.deepEqual(sections['Memory & search'], ['mural.enabled', 'memory.enabled', 'memory.injection_budget_tokens', 'memory.auto_promote',
      'memory.retrieval_count_promotion_threshold', 'embedding.provider', 'embedding.local_dtype', 'memory.auto_search.enabled',
      'memory.auto_search.score_threshold', 'memory.auto_search.min_prompt_chars', 'memory.git_commit_indexing.enabled']);
    assert.deepEqual(sections['Background models'], [...harnessKeys('opencode', 'variant'), ...harnessKeys('pi', 'thinking_level'),
      ...harnessKeys('omp', 'thinking_level')]);
    assert.deepEqual(sections['Dreamer schedule'], ['dreamer.disable', 'dreamer.inject_docs', 'dreamer.tasks.map-memories.schedule',
      'dreamer.tasks.verify.schedule', 'dreamer.opencode.tasks.verify.model', 'dreamer.tasks.verify-broad.schedule', 'dreamer.tasks.curate.schedule',
      'dreamer.tasks.compress-cues.schedule', 'dreamer.tasks.classify-memories.schedule', 'dreamer.tasks.retrospective.schedule',
      'dreamer.tasks.maintain-docs.schedule', 'dreamer.tasks.evaluate-smart-notes.schedule', 'dreamer.tasks.review-user-memories.schedule',
      'dreamer.tasks.review-user-memories.promotion_threshold', 'dreamer.tasks.promote-primers.schedule',
      'dreamer.tasks.promote-primers.promotion_threshold', 'dreamer.tasks.refresh-primers.schedule']);
    assert.deepEqual(sections['Prompt surface'], ['prompt_surface.default', 'prompt_surface.models', 'prompt_surface.guidance_override_path',
      'prompt_surface.tool_descriptions', 'system_prompt_injection.enabled']);
    assert.deepEqual(sections['Smart notes'], ['smart_notes.enabled']);
    assert.deepEqual(sections.Advanced, ['auto_update', 'keep_subagents', 'todowrite.enabled', 'storage.enforce_private_permissions',
      'pi.subagent_extensions', 'sqlite.cache_size_mb', 'sqlite.mmap_size_mb']);
    for (const key of ['transform_mode', 'mural.model', 'rerank.provider', 'historian.temperature', 'smart_notes.retina_handoff',
      'caveman_text_compression.min_chars', 'memory.git_commit_indexing.since_days', 'todowrite.overlay', 'made_up']) {
      assert.ok(sections['Other settings']!.includes(key), key);
    }
    const all = Object.values(sections).flat();
    assert.equal(all.length, (await userRows({ dreamer: { opencode: { tasks: { verify: { model: 'a/b' } } } }, made_up: 1 })).rows.length);
    assert.equal(new Set(all).size, all.length);
  });

  test('shows the sub-settings that the dashboard shows for the chosen provider and switches', async () => {
    const view = renderConfigFile(await userRows({
      embedding: { provider: 'openai-compatible' }, todowrite: { enabled: true }, caveman_text_compression: { enabled: true },
      commit_cluster_trigger: { enabled: false }, memory: { auto_search: { enabled: false }, git_commit_indexing: { enabled: true } },
    }), 'en') as unknown as FakeElement;
    const sections = keysBySection(view);
    assert.deepEqual(sections.History!.slice(2), ['commit_cluster_trigger.enabled', 'temporal_awareness', 'caveman_text_compression.enabled',
      'caveman_text_compression.min_chars']);
    assert.deepEqual(sections['Memory & search']!.slice(5), ['embedding.provider', 'embedding.model', 'embedding.endpoint', 'embedding.api_key',
      'memory.auto_search.enabled', 'memory.git_commit_indexing.enabled', 'memory.git_commit_indexing.since_days', 'memory.git_commit_indexing.max_commits']);
    assert.ok(sections.Advanced!.includes('todowrite.overlay'));
    for (const key of ['embedding.local_dtype', 'commit_cluster_trigger.min_clusters', 'memory.auto_search.score_threshold']) {
      assert.ok(sections['Other settings']!.includes(key), key);
    }
  });
});

describe('the old switch dreamer.enabled', () => {
  const disabled = async (dreamer: object) => (await userRows({ dreamer })).rows.find((item) => item.key === 'dreamer.disable')?.value;

  test('shows the Dreamer as off when it is false, also beside dreamer.disable: false', async () => {
    assert.equal(await disabled({ enabled: false }), 'true');
    assert.equal(await disabled({ enabled: false, disable: false }), 'true');
    assert.equal(await disabled({ enabled: true }), null);
  });
});

describe('config values as dashboard v0.21.7 shows them', () => {
  const rows = (...list: ReturnType<typeof row>[]) =>
    renderConfigFile({ state: 'ready', path: '/x/magic-context.jsonc', truncated: false, rows: list }, 'en') as unknown as FakeElement;
  const shown = (view: FakeElement) => withClass(view, 'config-control').map((control) =>
    [...withClass(control, 'toggle-label'), ...withClass(control, 'config-value')].map((element) => element.text).join(' '));
  const switched = (view: FakeElement) => withClass(view, 'toggle-slider').filter((element) => element.className.includes(' on')).length;

  test('writes a switch as Enabled or Disabled and names its default', () => {
    const view = rows(
      row('enabled', 'general', { show: 'default', value: 'true' }),
      row('allow_home_project', 'general', { show: 'default', value: 'false' }),
      row('memory.enabled', 'memory', { value: 'false' }),
    );
    assert.deepEqual(shown(view), ['Enabled Default: on', 'Disabled Default: off', 'Disabled']);
    assert.equal(switched(view), 1);
  });

  test('reads dreamer.disable inverted and knows that auto update is on by default', () => {
    assert.deepEqual(shown(rows(row('dreamer.disable', 'general', { value: 'true' }))), ['Disabled']);
    assert.deepEqual(shown(rows(row('dreamer.disable', 'general', { show: 'unset', value: null }))), ['Enabled Default: on']);
    assert.deepEqual(shown(rows(row('auto_update', 'advanced', { show: 'unset', value: null }))), ['Enabled Default: on']);
  });

  test('names the output language', () => {
    assert.deepEqual(shown(rows(row('language', 'general', { value: 'de' }))), ['German (de)']);
    assert.deepEqual(shown(rows(row('language', 'general', { value: 'not a code' }))), ['not a code']);
  });
});

describe('dashboard per-model settings', () => {
  test('have the names and the descriptions of dashboard v0.21.7', async () => {
    const view = renderConfigFile(await userRows({
      cache_ttl: { default: '5m', 'openai/gpt-5.5': '1h' }, execute_threshold_percentage: 65,
      execute_threshold_tokens: { default: 100000 }, output_reserve: 0, keep_reasoning_tokens: 10000,
    }), 'en') as unknown as FakeElement;
    const fields = new Map(withClass(view, 'config-field').map((field) => [withClass(field, 'config-field-key')[0]!.textContent,
      [withClass(field, 'config-field-label')[0]!.textContent, withClass(field, 'config-field-desc')[0]?.textContent ?? '']]));
    const ttl = 'Provider prompt-cache lifetime that Magic Context assumes.';
    const tokens = 'Optional absolute-tokens threshold. When set for a model, overrides the percentage above. Clamped to 90% of the context limit at runtime.';
    assert.deepEqual(fields.get('cache_ttl.default'), ['Cache TTL', ttl]);
    // A row of one model is a cell of the dashboard's table: the column's name, and no description of its own.
    assert.deepEqual(fields.get('cache_ttl.openai/gpt-5.5'), ['Cache TTL · openai/gpt-5.5', '']);
    assert.deepEqual(fields.get('execute_threshold_percentage'), ['Execute Threshold %',
      'Context usage percentage (20–90) at which queued drops execute. The safe-window cap is 90%.']);
    assert.deepEqual(fields.get('execute_threshold_tokens.default'), ['Execute Threshold (tokens)', tokens]);
    assert.deepEqual(fields.get('output_reserve'), ['Output Reserve',
      'Reserve output tokens from the shared context window. Set 0 to disable the reservation. User-level only.']);
    assert.deepEqual(fields.get('keep_reasoning_tokens'), ['Keep reasoning tokens',
      'Keep whole reasoning steps newest first, only on passes that already rebuild the cache. Newest and exempt steps count but always stay. Blank uses fixed 10,000 tokens.']);
    assert.deepEqual(fields.get('prompt_surface.default'), ['Default preset',
      'Choose the built-in full or light preset. Model routes use the literal provider/model or provider/* form and are case-sensitive; additional slashes in model IDs are preserved. Guidance and tool-description overrides are user-only.']);
  });
});

describe('dashboard settings of the user file only', () => {
  test('are not in a section of the dashboard on a project page: private storage permissions and Pi subagent extensions', async () => {
    const read = await userRows({ keep_subagents: true, storage: { enforce_private_permissions: false }, pi: { subagent_extensions: ['one'] } });
    const list = [...read.rows];
    const file = { state: 'ready' as const, path: '/p/one/.cortexkit/magic-context.jsonc', truncated: false, rows: list };
    const own = ['storage.enforce_private_permissions', 'pi.subagent_extensions'];
    const user = keysBySection(renderConfigFile(file, 'en') as unknown as FakeElement);
    assert.deepEqual(own.filter((key) => user.Advanced!.includes(key)), own);
    const project = keysBySection(renderConfigFile(file, 'en', { section: '', keys: false }, 'project') as unknown as FakeElement);
    assert.ok(project.Advanced!.includes('keep_subagents'));
    // Like every user-only setting that a project file sets all the same, they stay readable in Other settings.
    assert.deepEqual(own.filter((key) => project.Advanced!.includes(key)), []);
    assert.deepEqual(own.filter((key) => project['Other settings']?.includes(key)), own);
  });
});
