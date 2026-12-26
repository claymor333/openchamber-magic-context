// Labels and descriptions of the settings, copied from the Config page of the Magic Context
// dashboard v0.21.7 (ConfigEditor.tsx and PerModelTable.tsx, MIT License, see THIRD_PARTY_NOTICES.md). The dashboard has
// them in English only. A setting without a description here shows the one of the schema.
export const CONFIG_FIELDS: Record<string, readonly [label: string, description: string]> = {
  "smart_notes.enabled": ["Smart Notes Enabled", "Enable condition-based notes (default on). User-level only; requires a host restart and one prompt rebuild per session. Pending notes stay unchecked; ready notes still surface."],
  "enabled": ["Enabled", "Enable the magic-context plugin"],
  "allow_home_project": ["Allow Home Directory Sessions", "Allow sessions started exactly from your home directory to use a durable Magic Context project identity. User-level only."],
  "language": ["Output Language", "Optional user-level output language for Magic Context generated prose and guidance, as a 2-letter ISO 639-1 code (e.g. tr, es, de, ja). Leave blank to keep today's behavior."],
  "toast_duration_ms": ["Toast Duration (ms)", "How long Magic Context TUI toasts stay visible."],
  "mural.enabled": ["Mural Enabled", "Render a deterministic image of project memories that did not fit the context budget."],
  "protected_tokens": ["Protected tokens", "Absolute token floor protected from automatic reclaim (4,000–1,000,000). Leave blank to derive it from the model's usable context window. User-level only."],
  "history_budget_percentage": ["History Budget %", "Fraction of context limit reserved for rendered history (0.0–1.0)."],
  "historian_timeout_ms": ["Historian Timeout (ms)", "Max wait time for a historian run before timeout."],
  "memory.enabled": ["Memory Enabled", "Enable cross-session project memory."],
  "memory.injection_budget_tokens": ["Injection Budget (tokens)", "Max tokens for memory injection into session history."],
  "memory.auto_promote": ["Auto Promote", "Automatically promote session facts to project memory."],
  "memory.retrieval_count_promotion_threshold": ["Retrieval Count Promotion Threshold", "Minimum ctx_search retrieval count before a session fact is auto-promoted to project memory."],
  "embedding.provider": ["Embedding Provider", "Provider for memory semantic search"],
  "embedding.local_dtype": ["Model dtype", "Uses Xenova/all-MiniLM-L6-v2 locally. Omitted keeps the fp32 ONNX dtype; quantized choices use less memory."],
  "embedding.model": ["Model", "Embedding model name (e.g., text-embedding-3-small)"],
  "embedding.endpoint": ["Endpoint", "API endpoint URL"],
  "embedding.api_key": ["API Key", "Authentication key for the embedding API"],
  "commit_cluster_trigger.enabled": ["Commit Cluster Trigger", "Fire historian when enough git commit clusters accumulate in the unsummarized conversation tail. A commit cluster is a distinct work phase where the agent made git commits, separated by meaningful user turns."],
  "commit_cluster_trigger.min_clusters": ["Min Clusters", "Minimum number of commit clusters required to trigger historian"],
  "prompt_surface.default": ["Default preset", "Choose the built-in full or light preset. Model routes use the literal provider/model or provider/* form and are case-sensitive; additional slashes in model IDs are preserved. Guidance and tool-description overrides are user-only."],
  "cache_ttl": ["Cache TTL", "Provider prompt-cache lifetime that Magic Context assumes."],
  "execute_threshold_percentage": ["Execute Threshold %", "Context usage percentage (20–90) at which queued drops execute. The safe-window cap is 90%."],
  "execute_threshold_tokens": ["Execute Threshold (tokens)", "Optional absolute-tokens threshold. When set for a model, overrides the percentage above. Clamped to 90% of the context limit at runtime."],
  "output_reserve": ["Output Reserve", "Reserve output tokens from the shared context window. Set 0 to disable the reservation. User-level only."],
  "keep_reasoning_tokens": ["Keep reasoning tokens", "Keep whole reasoning steps newest first, only on passes that already rebuild the cache. Newest and exempt steps count but always stay. Blank uses fixed 10,000 tokens."],
  "prompt_surface.models": ["Model routes", "Routes from provider/model or provider/* to full or light. Leave empty for default routing."],
  "prompt_surface.guidance_override_path": ["Guidance override path", "User-only path to a complete primary guidance section. Relative paths resolve from the user config file."],
  "prompt_surface.tool_descriptions": ["Tool-description overrides", "User-only overrides keyed by tool ID. Only top-level descriptions change; IDs, parameter schemas, and parameter descriptions remain fixed."],
  "dreamer.disable": ["Dreamer agent enabled", "Controls whether the Dreamer hidden agent is registered. To keep manual /ctx-dream but disable automatic runs, leave enabled and set Schedule to empty."],
  "dreamer.inject_docs": ["Inject Docs", "Inject ARCHITECTURE.md and STRUCTURE.md into agent context"],
  "temporal_awareness": ["Temporal Awareness", "Inject elapsed-time markers (e.g. +12m, +3d 4h) between user messages with >5 min gaps."],
  "memory.auto_search.enabled": ["Auto Search Hint", "On each new user message, run ctx_search in the background and append a compact <ctx-search-hint> block of vague fragments when the top hit clears the score threshold."],
  "memory.auto_search.score_threshold": ["Score Threshold", "Minimum top-hit score for the hint to fire. Higher = fewer but more relevant hints. Range 0.30–0.95."],
  "memory.auto_search.min_prompt_chars": ["Min Prompt Chars", "Skip the hint when a user message is shorter than this. Avoids embedding cost on trivial replies. Range 5–500, default 20."],
  "memory.git_commit_indexing.enabled": ["Git Commit Indexing", "Index HEAD non-merge commits into ctx_search as a 4th source alongside memories, facts, and message history."],
  "memory.git_commit_indexing.since_days": ["History Window (days)", "Days of HEAD history to index. Older commits are excluded from search. Range 7–3650, default 365."],
  "memory.git_commit_indexing.max_commits": ["Max Commits", "Maximum commits kept per project. Oldest evicted when the cap is reached. Range 100–20000, default 2000."],
  "caveman_text_compression.enabled": ["Caveman Text Compression", "Age-tiered compression for long user/assistant text parts."],
  "caveman_text_compression.min_chars": ["Min Chars", "Text parts shorter than this are left untouched. Range 100–10000, default 500."],
  "auto_update": ["Auto Update", "Automatically self-update the OpenCode plugin to the latest published version on startup. On by default. (User-config only — project configs cannot change it.)"],
  "keep_subagents": ["Keep Subagent Sessions", "Retain the child sessions magic-context spawns for its own agents (historian, dreamer, memory migration, key-files, user-memory)."],
  "todowrite.enabled": ["Pi Todowrite Tool", "Register Magic Context's Pi todowrite task-list tool. Disable this if you use another Pi todo extension. OpenCode has its own built-in todowrite, so this setting only affects Pi. Requires /reload or restart after changing."],
  "todowrite.overlay": ["Pi Todo Overlay", "Show the persistent todo overlay above the editor while tasks are active. The /todos command and tool remain available when only the overlay is off."],
  "compaction.enabled": ["Compaction Management", "Let Magic Context manage the context window. Turn this off to keep memory and search features while native compaction (or nothing) owns the window. Requires a restart and applies only to user configuration."],
  "storage.enforce_private_permissions": ["Private Storage Permissions", "Keep Magic Context directories owner-only (0700) and files owner-only (0600). Disable only when a trusted group manages permissions externally."],
  "pi.subagent_extensions": ["Pi Subagent Extensions", "Optional user-level allowlist for extensions loaded by Pi subagent children. Add one extension path or package per row."],
  "protected_tools": ["Protected Tools", "Always keep the newest results of the tools listed here, even when Magic Context would otherwise drop them. By default it keeps the newest todo list (todowrite) and the newest 3 ctx_reduce calls. Add a row to protect another tool. To change a default, add a row with its name; 0 turns protection off for that tool."],
  "system_prompt_injection.enabled": ["System Prompt Injection", "Inject the magic-context guidance text into the system prompt. On by default. Disabling it stops the guidance block entirely. To exclude only specific custom agents, set system_prompt_injection.skip_signatures (a substring list) in the file."],
  "sqlite.cache_size_mb": ["SQLite Cache (MB)", "Per-connection page-cache size in MB. Higher reduces disk reads on large databases at the cost of memory. Range 2–2048 MiB, default 64."],
  "sqlite.mmap_size_mb": ["SQLite mmap (MB)", "Memory-mapped I/O size in MB. 0 disables mmap. Can speed up large reads on some filesystems. Range 0–8192 MiB, default 0."],
};

/** The settings that Magic Context 0.49.167 reads again while it runs (`LIVE_RELOAD_CONFIG_PATHS`). */
const LIVE_SETTINGS = [
  'cache_ttl', 'toast_duration_ms', 'historian.opencode.model', 'historian.opencode.fallback_models',
  'historian.opencode.variant', 'historian.pi.model', 'historian.pi.fallback_models', 'historian.pi.thinking_level',
  'historian.omp.model', 'historian.omp.fallback_models', 'historian.omp.thinking_level', 'historian.two_pass',
  'historian.expand_tools', 'historian.maxTokens', 'historian_timeout_ms', 'commit_cluster_trigger.enabled',
  'commit_cluster_trigger.min_clusters', 'memory.auto_promote', 'dreamer.disable', 'dreamer.maxTokens',
  'dreamer.opencode.model', 'dreamer.opencode.fallback_models', 'dreamer.opencode.variant', 'dreamer.opencode.tasks',
  'dreamer.pi.model', 'dreamer.pi.fallback_models', 'dreamer.pi.thinking_level', 'dreamer.pi.tasks',
  'dreamer.omp.model', 'dreamer.omp.fallback_models', 'dreamer.omp.thinking_level', 'dreamer.omp.tasks',
  'memory.git_commit_indexing.enabled', 'memory.git_commit_indexing.since_days',
  'memory.git_commit_indexing.max_commits', 'dreamer.tasks.map-memories.schedule', 'dreamer.tasks.verify.schedule',
  'dreamer.tasks.verify-broad.schedule', 'dreamer.tasks.curate.schedule', 'dreamer.tasks.compress-cues.schedule',
  'dreamer.tasks.classify-memories.schedule', 'dreamer.tasks.retrospective.schedule',
  'dreamer.tasks.retrospective.recency_days', 'dreamer.tasks.maintain-docs.schedule',
  'dreamer.tasks.evaluate-smart-notes.schedule', 'dreamer.tasks.review-user-memories.schedule',
  'dreamer.tasks.review-user-memories.promotion_threshold', 'dreamer.tasks.promote-primers.schedule',
  'dreamer.tasks.promote-primers.promotion_threshold', 'dreamer.tasks.refresh-primers.schedule',
];
/** Whether a change of the setting applies only when OpenCode starts again. */
export const needsRestart = (key: string): boolean => !LIVE_SETTINGS.some((path) => key === path || key.startsWith(`${path}.`));

/** The settings that the dashboard marks with their own words. */
export const RESTART_SETTINGS: Record<string, 'restart' | 'reload'> = {
  'compaction.enabled': 'restart', 'todowrite.enabled': 'reload', 'todowrite.overlay': 'reload',
};

const DOCS = 'https://docs.cortexkit.io/magic-context/';

/** The "?" help of the dashboard (config-help.ts and HelpPopover.tsx), by setting. */
export const CONFIG_HELP: Record<string, readonly [label: string, url: string, text: string]> = {
  'cache_ttl': ['Cache TTL', `${DOCS}concepts/cache-architecture/`, "How long Magic Context assumes the provider keeps the cached prompt. It doesn't change the provider's cache lifetime, and an expiry triggers no rebuild. Enter a duration such as 5m, or ‘never’ when a keep-warm tool holds the cache."],
  'temporal_awareness': ['Temporal Awareness', `${DOCS}reference/configuration/`, 'Add start-date/end-date attributes on rendered compartments. Helps the agent reason about session pacing across long-running and multi-day sessions. On by default.'],
  'memory.auto_search.enabled': ['Auto Search Hint', `${DOCS}reference/configuration/`, 'Does not inject full content — just nudges the agent to run ctx_search for the real result if relevant. Adds one embedding round-trip per new user turn. On by default.'],
  'memory.git_commit_indexing.enabled': ['Git Commit Indexing', `${DOCS}reference/configuration/`, 'Useful for agents recalling regressions, prior fixes, and decisions without running git log manually. Off by default.'],
  'caveman_text_compression.enabled': ['Caveman Text Compression', `${DOCS}concepts/session-modes/`, 'Active for primary sessions when enabled; subagents are excluded because their context is curated by the parent. Outside the protected tail, oldest 20% of eligible tags get ultra compression, next 20% full, next 20% lite, newest 40% untouched. Always compresses from the original source. Off by default.'],
  'keep_subagents': ['Keep Subagent Sessions', `${DOCS}reference/configuration/`, 'By default these are deleted on success; enable this to keep their full transcript and token usage for debugging. Kept sessions accumulate until cleared. Off by default.'],
};

/** The dashboard's "Example and caveats" of Protected Tools. */
export const PROTECTED_TOOLS_DETAILS = {
  text: 'Rows read 2 and bash 1 keep the newest 2 read results and the newest bash result. A row ctx_reduce 0 turns off that default. Saved, these rows become { "read": 2, "bash": 1, "ctx_reduce": 0 }; the defaults you don\'t list keep applying.',
  points: [
    'Names ignore capital letters and a leading mcp_, so MCP_Read and read are the same tool.',
    'Protected results are kept even when the context window is 95% full, and there is no size limit. Protecting a tool with large outputs can make a session run out of room and refuse requests sooner.',
    'Changes take effect the next time Magic Context rebuilds the prompt cache, not immediately.',
    'A queued drop of a protected result waits until newer calls of the same tool push it out of the newest few. Historian summaries and folds are not affected.',
  ],
};
