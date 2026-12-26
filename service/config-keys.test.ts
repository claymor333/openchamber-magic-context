import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { PERMITTED_KEYS, permittedKey, validValue, type ConfigScope } from './config-keys.js';
import { CONFIG_SETTINGS } from './config-settings.js';

const TASKS = ['map-memories', 'verify', 'verify-broad', 'curate', 'compress-cues', 'classify-memories', 'retrospective', 'maintain-docs',
  'evaluate-smart-notes', 'review-user-memories', 'promote-primers', 'refresh-primers'];
const HARNESSES = [['opencode', 'variant'], ['pi', 'thinking_level'], ['omp', 'thinking_level']] as const;

const BOTH = ['enabled', 'toast_duration_ms', 'mural.enabled', 'history_budget_percentage', 'historian_timeout_ms', 'memory.enabled',
  'memory.injection_budget_tokens', 'memory.auto_promote', 'memory.retrieval_count_promotion_threshold', 'memory.auto_search.enabled',
  'memory.auto_search.score_threshold', 'memory.auto_search.min_prompt_chars', 'memory.git_commit_indexing.enabled',
  'memory.git_commit_indexing.since_days', 'memory.git_commit_indexing.max_commits', 'temporal_awareness',
  'caveman_text_compression.enabled', 'caveman_text_compression.min_chars', 'commit_cluster_trigger.enabled',
  'commit_cluster_trigger.min_clusters', 'cache_ttl', 'keep_reasoning_tokens', 'execute_threshold_percentage',
  'execute_threshold_tokens', 'keep_subagents', 'system_prompt_injection.enabled', 'dreamer.disable', 'dreamer.inject_docs',
  ...TASKS.map((task) => `dreamer.tasks.${task}.schedule`), 'dreamer.tasks.review-user-memories.promotion_threshold',
  'dreamer.tasks.promote-primers.promotion_threshold', 'dreamer.enabled'];
const USER_ONLY = ['language', 'smart_notes.enabled', 'protected_tokens', 'output_reserve', 'compaction.enabled', 'sqlite.cache_size_mb', 'sqlite.mmap_size_mb'];
const HISTORIAN = HARNESSES.flatMap(([harness, qualifier]) => ['model', 'fallback_models', qualifier].map((name) => `historian.${harness}.${name}`));
const DREAMER = HARNESSES.flatMap(([harness, qualifier]) => [
  ...['model', 'fallback_models', qualifier].map((name) => `dreamer.${harness}.${name}`),
  ...TASKS.flatMap((task) => ['model', qualifier].map((name) => `dreamer.${harness}.tasks.${task}.${name}`)),
]);

const keysOf = (scope: ConfigScope, group: 'general' | 'model') => PERMITTED_KEYS
  .filter((entry) => entry.group === group && entry.scopes.includes(scope)).map((entry) => entry.key).sort();

const accepts = (name: string, value: unknown, scope: ConfigScope = 'user'): boolean => {
  const found = permittedKey(scope, name.split('.'));
  assert.ok(found, name);
  return validValue(found.key, found.model, value);
};
const entry = (name: string, model: string, value: unknown): boolean => {
  const found = permittedKey('user', [...name.split('.'), model]);
  return Boolean(found && validValue(found.key, found.model, value));
};

describe('permitted config keys', () => {
  test('are the fixed list of the design, with the model keys in a group of their own', () => {
    assert.deepEqual(keysOf('user', 'general'), [...BOTH, ...USER_ONLY].sort());
    assert.deepEqual(keysOf('project', 'general'), [...BOTH].sort());
    assert.deepEqual(keysOf('user', 'model'), [...HISTORIAN, ...DREAMER].sort());
    assert.deepEqual(keysOf('project', 'model'), [...DREAMER].sort());
    assert.equal(new Set(PERMITTED_KEYS.map((item) => item.key)).size, PERMITTED_KEYS.length);
  });

  test('are settings of the Magic Context schema, except the legacy switch and the harness blocks', () => {
    const inSchema = (key: string) => Object.hasOwn(CONFIG_SETTINGS, key) || /^(historian|dreamer)\.(opencode|pi|omp)\./.test(key);
    assert.deepEqual(PERMITTED_KEYS.map((item) => item.key).filter((key) => !inSchema(key)), ['dreamer.enabled']);
  });

  test('refuse every other key', () => {
    for (const key of ['embedding.api_key', 'embedding.endpoint', 'embedding.provider', 'embedding.model', 'auto_update', 'protected_tools',
      'todowrite.enabled', 'prompt_surface.default', 'pi.subagent_extensions', 'storage.enforce_private_permissions', 'allow_home_project',
      'profile', 'profiles', 'transform_mode', 'historian.runner', 'dreamer.runner', 'dreamer.tasks.verify.timeout_minutes',
      'dreamer.opencode.tasks.verify.fallback_models', 'dreamer.tasks.made-up.schedule', 'historian.opencode.thinking_level',
      'historian.pi.variant', 'memory', 'dreamer', 'made_up']) {
      assert.equal(permittedKey('user', key.split('.')), null, key);
    }
    assert.equal(permittedKey('user', []), null);
    // A dot inside one name is not the nested setting that it looks like.
    assert.equal(permittedKey('user', ['memory.enabled']), null);
    assert.equal(permittedKey('user', ['memory', 'enabled', 'x']), null);
    for (const key of [...USER_ONLY, ...HISTORIAN]) assert.equal(permittedKey('project', key.split('.')), null, key);
  });

  test('take a model name as one part of the path, whatever dots it has', () => {
    for (const key of ['cache_ttl', 'keep_reasoning_tokens', 'execute_threshold_percentage', 'execute_threshold_tokens', 'output_reserve']) {
      for (const model of ['default', 'openai/gpt-5.5', 'anthropic/*', 'gpt-6']) {
        assert.equal(permittedKey('user', [key, model])?.model, model, `${key} ${model}`);
      }
      for (const model of ['', '__proto__', 'constructor', 'prototype', '{env:HOME}', 'a/{file:x}', 'two words', 'https://x.invalid/m', 'x'.repeat(201)]) {
        assert.equal(permittedKey('user', [key, model]), null, `${key} ${model}`);
      }
    }
    assert.equal(permittedKey('user', ['toast_duration_ms', 'default']), null);
  });

  test('keep each value in the type and range of the schema', () => {
    const cases: Array<[string, unknown[], unknown[]]> = [
      ['enabled', [true, false], ['true', 1, null, {}]],
      ['toast_duration_ms', [0, 60000, 1500.5], [-1, 60001, '5', Number.NaN, Number.POSITIVE_INFINITY]],
      ['history_budget_percentage', [0.05, 0.5], [0.04, 0.51]],
      ['historian_timeout_ms', [60000, 3600000, 2147483647], [59999, 2147483648]],
      ['memory.injection_budget_tokens', [500, 20000], [499, 20001]],
      ['memory.retrieval_count_promotion_threshold', [1, 100], [0]],
      ['memory.auto_search.score_threshold', [0.3, 0.95], [0.29, 0.96]],
      ['memory.auto_search.min_prompt_chars', [5, 500], [4, 501]],
      ['memory.git_commit_indexing.since_days', [7, 3650], [6, 3651]],
      ['memory.git_commit_indexing.max_commits', [100, 20000], [99, 20001]],
      ['caveman_text_compression.min_chars', [100, 10000], [99, 10001]],
      ['commit_cluster_trigger.min_clusters', [1], [0]],
      ['dreamer.tasks.review-user-memories.promotion_threshold', [2, 20], [1, 21]],
      ['dreamer.tasks.promote-primers.promotion_threshold', [2, 20], [1, 21]],
      ['protected_tokens', [4000, 1000000], [3999, 1000001, 4000.5]],
      ['sqlite.cache_size_mb', [2, 2048], [1, 2049]],
      ['sqlite.mmap_size_mb', [0, 8192], [-1, 8193]],
      ['language', ['de', 'tr'], ['', 'DE', 'deu', 'zz', 5]],
      ['dreamer.tasks.verify.schedule', ['', '0 3 * * *', '*/5 0-6,12 1 1-12 7', ' 0 3 * * 0 '],
        ['daily', '0 3 * *', '0 3 * * * *', '60 * * * *', '0 24 * * *', '0 0 0 * *', '0 0 * 13 *', '5-1 * * * *', '*/0 * * * *', 3, `0 3 * * *${' '.repeat(100)}`]],
    ];
    for (const [key, good, bad] of cases) {
      for (const value of good) assert.equal(accepts(key, value), true, `${key} ${String(value)}`);
      for (const value of bad) assert.equal(accepts(key, value), false, `${key} ${String(value)}`);
    }
    assert.equal(accepts('dreamer.enabled', false), false);
    assert.equal(accepts('dreamer.enabled', true), false);
  });

  test('take a per-model setting as one value or as a map, by the schema', () => {
    for (const value of ['5m', '1h', '30s', '1500', 'never']) assert.equal(accepts('cache_ttl', value), true, value);
    for (const value of ['', '5d', '5 m', '-1m', 'soon', 5]) assert.equal(accepts('cache_ttl', value), false, String(value));
    assert.equal(accepts('cache_ttl', { default: '5m', 'openai/gpt-5.5': '1h' }), true);
    assert.equal(accepts('cache_ttl', { 'openai/gpt-5.5': '1h' }), false);
    assert.equal(accepts('execute_threshold_percentage', 65), true);
    assert.equal(accepts('execute_threshold_percentage', { default: 65, 'a/b': 20 }), true);
    assert.equal(accepts('execute_threshold_percentage', { 'a/b': 65 }), false);
    assert.equal(accepts('execute_threshold_percentage', { default: 91 }), false);
    assert.equal(accepts('execute_threshold_tokens', { 'a/b': 5000 }), true);
    assert.equal(accepts('execute_threshold_tokens', 5000), false);
    assert.equal(accepts('execute_threshold_tokens', { default: 4999 }), false);
    assert.equal(accepts('keep_reasoning_tokens', 0), true);
    assert.equal(accepts('keep_reasoning_tokens', { 'a/b': 1000000 }), true);
    assert.equal(accepts('keep_reasoning_tokens', 1.5), false);
    assert.equal(accepts('output_reserve', { default: 0 }), true);
    assert.equal(accepts('output_reserve', { 'a/b': 0 }), false);
    assert.equal(accepts('output_reserve', -1), false);
    assert.equal(accepts('cache_ttl', {}), false);
    assert.equal(accepts('keep_reasoning_tokens', []), false);
    assert.equal(accepts('cache_ttl', { default: '5m', '{env:X}': '1h' }), false);
    assert.equal(accepts('cache_ttl', JSON.parse('{"default":"5m","__proto__":"1h"}')), false);
    assert.equal(entry('cache_ttl', 'openai/gpt-5.5', '1h'), true);
    assert.equal(entry('cache_ttl', 'openai/gpt-5.5', { default: '1h' }), false);
    assert.equal(entry('execute_threshold_tokens', 'a/b', 5000), true);
  });

  test('keep a model value as provider/model, without a token or an address', () => {
    for (const value of ['anthropic/claude-sonnet-5-6', 'openrouter/meta-llama/llama-4:free', `p/${'m'.repeat(198)}`]) {
      assert.equal(accepts('historian.opencode.model', value), true, value);
    }
    for (const value of ['', 'claude', '/model', 'provider/', 'a /b', 'a/b c', 'https://host.invalid/v1', 'a/{env:KEY}', '{file:~/x}/b',
      `p/${'m'.repeat(199)}`, 'a/b\n', { model: 'a/b' }, 5, '-a/b', '--config=x/y']) {
      assert.equal(accepts('dreamer.pi.tasks.verify.model', value), false, String(value));
    }
    assert.equal(accepts('historian.omp.fallback_models', []), true);
    assert.equal(accepts('historian.omp.fallback_models', ['a/b', 'c/d']), true);
    assert.equal(accepts('historian.omp.fallback_models', 'a/b'), false);
    assert.equal(accepts('historian.omp.fallback_models', ['a/b', '{env:X}']), false);
    assert.equal(accepts('historian.omp.fallback_models', ['a/b', '-c/d']), false);
    // A dash is refused only at the start.
    assert.equal(accepts('historian.opencode.model', 'a-b/-c-'), true);
    assert.equal(accepts('historian.omp.fallback_models', Array.from({ length: 21 }, () => 'a/b')), false);
    assert.equal(accepts('dreamer.opencode.variant', 'high'), true);
    assert.equal(accepts('dreamer.opencode.variant', '{env:V}'), false);
    assert.equal(accepts('dreamer.opencode.variant', 'two words'), false);
    assert.equal(accepts('historian.pi.thinking_level', 'max'), true);
    assert.equal(accepts('historian.pi.thinking_level', 'auto'), false);
    assert.equal(accepts('dreamer.omp.tasks.curate.thinking_level', 'auto'), true);
    assert.equal(accepts('dreamer.omp.tasks.curate.thinking_level', 'huge'), false);
  });

  test('refuse the mark of a hidden value, which the page can have in place of a name', () => {
    for (const mark of ['<REDACTED:long-string>', '<REDACTED>', '<API_KEY_REDACTED>']) {
      assert.equal(accepts('historian.opencode.model', `anthropic/${mark}`), false, `model ${mark}`);
      assert.equal(accepts('historian.omp.fallback_models', ['a/b', `c/${mark}`]), false, `list ${mark}`);
      assert.equal(entry('cache_ttl', mark, '5m'), false, `map key ${mark}`);
      assert.equal(accepts('cache_ttl', { default: '5m', [mark]: '1h' }), false, `map key in a map ${mark}`);
    }
  });
});
