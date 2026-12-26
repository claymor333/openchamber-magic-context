// The sections of the Config page of dashboard v0.21.7: which settings each one shows, in which
// order, and when. Every other setting goes to one last section, so that none is hidden.
import type { ConfigRow } from '../dashboard-shared.js';

export const SECTIONS = ['general', 'context', 'history', 'memory', 'models', 'schedule', 'prompt', 'smartNotes', 'advanced', 'other'] as const;
export type Section = typeof SECTIONS[number];

/** The state of the switch that the dashboard shows for a row, or null for a row without one. */
export const switchState = (row: ConfigRow): boolean | null => {
  // The dashboard shows `dreamer.disable` as "Dreamer agent enabled", and a missing
  // `auto_update` as on. The schema gives neither a default.
  if (row.show === 'unset' && (row.key === 'dreamer.disable' || row.key === 'auto_update')) return true;
  if (row.value !== 'true' && row.value !== 'false') return null;
  return (row.value === 'true') !== (row.key === 'dreamer.disable');
};

type Shown = (rows: Map<string, ConfigRow>) => boolean;
/** A setting and the ones below it. `userOnly` ones are not on the form of a project. */
type Entry = { key: string; userOnly?: boolean; shown?: Shown };

const entries = (...keys: string[]): Entry[] => keys.map((key) => ({ key }));
const userOnly = (...keys: string[]): Entry[] => keys.map((key) => ({ key, userOnly: true }));
const when = (shown: Shown, list: Entry[]): Entry[] => list.map((entry) => ({ ...entry, shown }));

const on = (key: string, fallback: boolean): Shown => (rows) => {
  const row = rows.get(key);
  return (row && switchState(row)) ?? fallback;
};
const provider = (name: string): Shown => (rows) => (rows.get('embedding.provider')?.value ?? 'local') === name;

/** Each harness and the name of its model qualifier. The dashboard shows them as tabs. */
const HARNESSES = [['opencode', 'variant'], ['pi', 'thinking_level'], ['omp', 'thinking_level']] as const;

const TASKS = ['map-memories', 'verify', 'verify-broad', 'curate', 'compress-cues', 'classify-memories', 'retrospective',
  'maintain-docs', 'evaluate-smart-notes', 'review-user-memories', 'promote-primers', 'refresh-primers'];

const LAYOUT: Record<Exclude<Section, 'other'>, Entry[]> = {
  general: [...entries('enabled'), ...userOnly('allow_home_project', 'language'), ...entries('toast_duration_ms')],
  context: [
    ...entries('cache_ttl', 'execute_threshold_percentage', 'execute_threshold_tokens'), ...userOnly('output_reserve'),
    ...entries('keep_reasoning_tokens'), ...userOnly('protected_tokens', 'compaction.enabled'), ...entries('protected_tools'),
  ],
  history: [
    ...entries('history_budget_percentage', 'historian_timeout_ms', 'commit_cluster_trigger.enabled'),
    ...when(on('commit_cluster_trigger.enabled', true), entries('commit_cluster_trigger.min_clusters')),
    ...entries('temporal_awareness', 'caveman_text_compression.enabled'),
    ...when(on('caveman_text_compression.enabled', false), entries('caveman_text_compression.min_chars')),
  ],
  memory: [
    ...entries('mural.enabled', 'memory.enabled', 'memory.injection_budget_tokens', 'memory.auto_promote', 'memory.retrieval_count_promotion_threshold'),
    ...userOnly('embedding.provider'),
    ...when(provider('local'), userOnly('embedding.local_dtype')),
    ...when(provider('openai-compatible'), userOnly('embedding.model', 'embedding.endpoint', 'embedding.api_key')),
    ...entries('memory.auto_search.enabled'),
    ...when(on('memory.auto_search.enabled', true), entries('memory.auto_search.score_threshold', 'memory.auto_search.min_prompt_chars')),
    ...entries('memory.git_commit_indexing.enabled'),
    ...when(on('memory.git_commit_indexing.enabled', false), entries('memory.git_commit_indexing.since_days', 'memory.git_commit_indexing.max_commits')),
  ],
  models: HARNESSES.flatMap(([harness, qualifier]) => [
    ...userOnly(...['model', qualifier, 'fallback_models'].map((name) => `historian.${harness}.${name}`)),
    ...entries(...['model', qualifier, 'fallback_models'].map((name) => `dreamer.${harness}.${name}`)),
  ]),
  schedule: [
    ...entries('dreamer.disable', 'dreamer.inject_docs'),
    ...TASKS.flatMap((task) => entries(`dreamer.tasks.${task}.schedule`,
      ...HARNESSES.flatMap(([harness, qualifier]) => ['model', qualifier].map((name) => `dreamer.${harness}.tasks.${task}.${name}`)),
      `dreamer.tasks.${task}.promotion_threshold`)),
  ],
  prompt: [
    ...entries('prompt_surface.default', 'prompt_surface.models'),
    ...userOnly('prompt_surface.guidance_override_path', 'prompt_surface.tool_descriptions'),
    ...entries('system_prompt_injection.enabled'),
  ],
  smartNotes: userOnly('smart_notes.enabled'),
  advanced: [
    ...userOnly('auto_update'), ...entries('keep_subagents', 'todowrite.enabled'),
    ...when(on('todowrite.enabled', false), entries('todowrite.overlay')),
    ...userOnly('storage.enforce_private_permissions', 'pi.subagent_extensions'),
    ...userOnly('sqlite.cache_size_mb', 'sqlite.mmap_size_mb'),
  ],
};

/** The rows of each section that has any, in the order of the dashboard. */
export const sectionsOf = (
  rows: ConfigRow[], scope: 'user' | 'project',
  /** A row that shows although the setting above it is off, because it holds unsaved text. */
  keep: (key: string) => boolean = () => false,
): Array<{ section: Section; rows: ConfigRow[] }> => {
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const left = new Set(rows);
  const take = ({ key, userOnly: own, shown }: Entry): ConfigRow[] => {
    if (own && scope === 'project') return [];
    const hidden = !!shown && !shown(byKey);
    // A key that Magic Context does not document is on no form of the dashboard.
    const found = [...left].filter((row) => row.show !== 'unknown' && (row.key === key || row.key.startsWith(`${key}.`)) && (!hidden || keep(row.key)));
    for (const row of found) left.delete(row);
    return found;
  };
  return SECTIONS.map((section) => ({ section, rows: section === 'other' ? [...left] : LAYOUT[section].flatMap(take) }))
    .filter((entry) => entry.rows.length);
};
