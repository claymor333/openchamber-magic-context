export type ConfigScope = 'user' | 'project';

export type ValueRule =
  | { type: 'boolean' }
  | { type: 'number'; min: number; max?: number; integer?: true }
  | { type: 'ttl' | 'language' | 'schedule' | 'model' | 'model_list' | 'variant' | 'removal' }
  | { type: 'choice'; values: readonly string[] };

export type PermittedKey = {
  key: string;
  scopes: readonly ConfigScope[];
  group: 'general' | 'model';
  value: ValueRule;
  map?: 'value_or_map' | 'value_or_map_with_default' | 'map';
};

const TASKS = ['map-memories', 'verify', 'verify-broad', 'curate', 'compress-cues', 'classify-memories', 'retrospective', 'maintain-docs',
  'evaluate-smart-notes', 'review-user-memories', 'promote-primers', 'refresh-primers'];
// The name of the model qualifier, and its values where Magic Context fixes them.
const THINKING = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const HARNESSES: Array<[string, string, ValueRule]> = [
  ['opencode', 'variant', { type: 'variant' }],
  ['pi', 'thinking_level', { type: 'choice', values: THINKING }],
  ['omp', 'thinking_level', { type: 'choice', values: [...THINKING, 'inherit', 'auto'] }],
];

const BOTH: readonly ConfigScope[] = ['user', 'project'];
const USER: readonly ConfigScope[] = ['user'];
const BOOLEAN: ValueRule = { type: 'boolean' };
const range = (min: number, max?: number): ValueRule => ({ type: 'number', min, ...max === undefined ? {} : { max } });
const whole = (min: number, max: number): ValueRule => ({ type: 'number', min, max, integer: true });

const general = (scopes: readonly ConfigScope[], key: string, value: ValueRule = BOOLEAN, map?: PermittedKey['map']): PermittedKey =>
  ({ key, scopes, group: 'general', value, ...map ? { map } : {} });
const model = (scopes: readonly ConfigScope[], key: string, value: ValueRule): PermittedKey => ({ key, scopes, group: 'model', value });

/** Every setting that the page may change. The ranges are those of the Magic Context 0.49.167 schema. */
export const PERMITTED_KEYS: readonly PermittedKey[] = [
  general(BOTH, 'enabled'),
  general(BOTH, 'toast_duration_ms', range(0, 60_000)),
  general(BOTH, 'mural.enabled'),
  general(BOTH, 'history_budget_percentage', range(0.05, 0.5)),
  // A timer of Node.js fires at once for a longer time than this.
  general(BOTH, 'historian_timeout_ms', range(60_000, 2_147_483_647)),
  general(BOTH, 'memory.enabled'),
  general(BOTH, 'memory.injection_budget_tokens', range(500, 20_000)),
  general(BOTH, 'memory.auto_promote'),
  general(BOTH, 'memory.retrieval_count_promotion_threshold', range(1)),
  general(BOTH, 'memory.auto_search.enabled'),
  general(BOTH, 'memory.auto_search.score_threshold', range(0.3, 0.95)),
  general(BOTH, 'memory.auto_search.min_prompt_chars', range(5, 500)),
  general(BOTH, 'memory.git_commit_indexing.enabled'),
  general(BOTH, 'memory.git_commit_indexing.since_days', range(7, 3_650)),
  general(BOTH, 'memory.git_commit_indexing.max_commits', range(100, 20_000)),
  general(BOTH, 'temporal_awareness'),
  general(BOTH, 'caveman_text_compression.enabled'),
  general(BOTH, 'caveman_text_compression.min_chars', range(100, 10_000)),
  general(BOTH, 'commit_cluster_trigger.enabled'),
  general(BOTH, 'commit_cluster_trigger.min_clusters', range(1)),
  general(BOTH, 'cache_ttl', { type: 'ttl' }, 'value_or_map_with_default'),
  general(BOTH, 'keep_reasoning_tokens', whole(0, 1_000_000), 'value_or_map'),
  // A project file can only raise a threshold: Magic Context ignores a lower one when it reads it.
  general(BOTH, 'execute_threshold_percentage', range(20, 90), 'value_or_map_with_default'),
  general(BOTH, 'execute_threshold_tokens', range(5_000, 2_000_000), 'map'),
  general(BOTH, 'keep_subagents'),
  general(BOTH, 'system_prompt_injection.enabled'),
  general(BOTH, 'dreamer.disable'),
  general(BOTH, 'dreamer.inject_docs'),
  ...TASKS.map((task) => general(BOTH, `dreamer.tasks.${task}.schedule`, { type: 'schedule' })),
  general(BOTH, 'dreamer.tasks.review-user-memories.promotion_threshold', range(2, 20)),
  general(BOTH, 'dreamer.tasks.promote-primers.promotion_threshold', range(2, 20)),
  // The switch that `dreamer.disable` replaced. It can only be removed.
  general(BOTH, 'dreamer.enabled', { type: 'removal' }),
  general(USER, 'language', { type: 'language' }),
  general(USER, 'smart_notes.enabled'),
  general(USER, 'protected_tokens', whole(4_000, 1_000_000)),
  general(USER, 'output_reserve', range(0), 'value_or_map_with_default'),
  general(USER, 'compaction.enabled'),
  general(USER, 'sqlite.cache_size_mb', range(2, 2_048)),
  general(USER, 'sqlite.mmap_size_mb', range(0, 8_192)),
  // Magic Context takes the Historian's models from the user file only.
  ...HARNESSES.flatMap(([harness, qualifier, rule]) => [
    model(USER, `historian.${harness}.model`, { type: 'model' }),
    model(USER, `historian.${harness}.fallback_models`, { type: 'model_list' }),
    model(USER, `historian.${harness}.${qualifier}`, rule),
  ]),
  ...HARNESSES.flatMap(([harness, qualifier, rule]) => [
    model(BOTH, `dreamer.${harness}.model`, { type: 'model' }),
    model(BOTH, `dreamer.${harness}.fallback_models`, { type: 'model_list' }),
    model(BOTH, `dreamer.${harness}.${qualifier}`, rule),
    ...TASKS.flatMap((task) => [
      model(BOTH, `dreamer.${harness}.tasks.${task}.model`, { type: 'model' }),
      model(BOTH, `dreamer.${harness}.tasks.${task}.${qualifier}`, rule),
    ]),
  ]),
];

const BY_KEY = new Map(PERMITTED_KEYS.map((item) => [item.key, item]));
const PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_NAME = 200;
const MAX_LIST = 20;
const MAX_MAP = 200;
const MAX_SCHEDULE = 100;

/** Magic Context expands these in the user file: they read a variable or a file of the host. */
const hasToken = (value: string): boolean => value.includes('{env:') || value.includes('{file:');

/** What redaction leaves in place of a secret, as in `service/dashboard-write.ts`. Saving it would store the mark. */
const HIDDEN_MARK = /<(?:REDACTED|[A-Z0-9_]+_REDACTED)/;

/** A name without spaces or control characters, that is no address, no token, and no mark of a hidden value. */
const plainName = (value: string): boolean => value.length > 0 && value.length <= MAX_NAME && !/[\s\p{C}]/u.test(value)
  && !value.includes('://') && !hasToken(value) && !HIDDEN_MARK.test(value);

// A leading dash would read as an option where a name is passed to a command.
const modelName = (value: unknown): boolean => typeof value === 'string' && plainName(value) && !value.startsWith('-')
  && /^[^/{}]+\/[^{}]*[^/{}]$/.test(value);

/** `default`, a model ID, `provider/model`, or `provider/*`. */
const mapKey = (value: string): boolean => plainName(value) && !PROTOTYPE_KEYS.has(value);

/** The setting that a path names, and the model when the path names one entry of its map. */
export const permittedKey = (scope: ConfigScope, path: readonly string[]): { key: PermittedKey; model: string | null } | null => {
  const exact = (parts: readonly string[]): PermittedKey | null => {
    const found = BY_KEY.get(parts.join('.'));
    // A dot inside one part would make another path look like this one.
    return found && found.scopes.includes(scope) && found.key.split('.').length === parts.length ? found : null;
  };
  const key = exact(path);
  if (key) return { key, model: null };
  const owner = exact(path.slice(0, -1));
  const name = path.at(-1);
  return owner?.map && name !== undefined && mapKey(name) ? { key: owner, model: name } : null;
};

const CRON_FIELDS: Array<[number, number]> = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]];

/** The rules of Magic Context's cron parser (dreamer/cron.ts). */
const cronField = (token: string, [low, high]: [number, number]): boolean => token.split(',').every((part) => {
  const found = /^(\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part);
  if (!found) return false;
  const [, range_, from, to, step] = found;
  if (step !== undefined && Number(step) < 1) return false;
  if (range_ === '*') return true;
  const start = Number(from);
  const end = to === undefined ? start : Number(to);
  return start >= low && end <= high && start <= end;
});

const languages = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });

const scalar = (rule: ValueRule, value: unknown): boolean => {
  switch (rule.type) {
    case 'boolean': return typeof value === 'boolean';
    case 'number': return typeof value === 'number' && Number.isFinite(value) && value >= rule.min
      && value <= (rule.max ?? Number.MAX_SAFE_INTEGER) && (!rule.integer || Number.isInteger(value));
    case 'ttl': return typeof value === 'string' && /^(never|\d{1,9}[smh]?)$/.test(value);
    case 'language': return typeof value === 'string' && /^[a-z]{2}$/.test(value) && languages.of(value) !== undefined;
    case 'schedule': {
      if (typeof value !== 'string' || value.length > MAX_SCHEDULE) return false;
      const fields = value.trim().split(/\s+/);
      return value === '' || (fields.length === CRON_FIELDS.length && fields.every((field, at) => cronField(field, CRON_FIELDS[at]!)));
    }
    case 'model': return modelName(value);
    case 'model_list': return Array.isArray(value) && value.length <= MAX_LIST && value.every(modelName);
    case 'variant': return typeof value === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(value);
    case 'choice': return typeof value === 'string' && rule.values.includes(value);
    case 'removal': return false;
  }
};

/** Whether the writer takes this text. The page asks before it sends one, so that it can name the setting. */
export const validText = (type: 'ttl' | 'language' | 'schedule', value: string): boolean => scalar({ type }, value);

/** Whether a new value may be written: for the whole setting, or for the entry of one model. */
export const validValue = (key: PermittedKey, model: string | null, value: unknown): boolean => {
  if (model !== null || !key.map) return scalar(key.value, value);
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const entries = Object.entries(value);
    return entries.length > 0 && entries.length <= MAX_MAP
      && (key.map !== 'value_or_map_with_default' || Object.hasOwn(value, 'default'))
      && entries.every(([name, item]) => mapKey(name) && scalar(key.value, item));
  }
  return key.map !== 'map' && scalar(key.value, value);
};
