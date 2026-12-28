import * as z from 'zod/mini';

export const sourceStateSchema = z.enum(['ready', 'partial', 'missing', 'unsupported', 'error', 'unknown']);
export type SourceState = z.infer<typeof sourceStateSchema>;

export const freshnessSchema = z.enum(['fresh', 'stale', 'unknown']);
export type Freshness = z.infer<typeof freshnessSchema>;

export const sourceIdSchema = z.enum(['magic-context-rpc', 'magic-context-db', 'opencode-db', 'magic-context-log']);
export type SourceId = z.infer<typeof sourceIdSchema>;

export const capabilityIdSchema = z.enum([
  'rpc.discovery', 'rpc.sidebar-snapshot', 'rpc.sidebar-composition', 'rpc.sidebar-counts',
  'rpc.status-detail', 'rpc.activity-status', 'rpc.transform-status', 'rpc.cache-status', 'rpc.bearer-auth',
  'db.session-usage', 'db.session-counts', 'db.transform-decisions', 'db.assistant-usage',
  'log.incremental-tail', 'log.metadata-parser',
]);
export const capabilityStateSchema = z.enum(['available', 'partial', 'unsupported', 'unavailable']);

export const providerStatusSchema = z.object({
  source: sourceIdSchema,
  state: sourceStateSchema,
  observedAt: z.nullable(z.string()),
  freshness: freshnessSchema,
  ageMs: z.nullable(z.number()),
  capabilities: z.array(z.object({
    id: capabilityIdSchema,
    state: capabilityStateSchema,
  })),
});
export type ProviderStatus = z.infer<typeof providerStatusSchema>;

export const cacheCauseSchema = z.enum(['emergency', 'threshold', 'materialized', 'compaction', 'cache', 'unknown']);
export type CacheCause = z.infer<typeof cacheCauseSchema>;

export const cacheEventSchema = z.object({
  at: z.nullable(z.string()),
  inputTokens: z.nullable(z.number()),
  cacheRead: z.nullable(z.number()),
  cacheWrite: z.nullable(z.number()),
  totalTokens: z.nullable(z.number()),
  hitRatio: z.nullable(z.number()),
  cause: z.nullable(cacheCauseSchema),
});
export type CacheEvent = z.infer<typeof cacheEventSchema>;

export const transformPhaseSchema = z.enum(['recomp', 'migration', 'done', 'failed', 'skipped']);

export const recompProgressSchema = z.object({
  kind: z.nullable(z.enum(['recomp', 'upgrade', 'embed', 'wrapup'])),
  phase: transformPhaseSchema,
  processedMessages: z.nullable(z.number()),
  totalMessages: z.nullable(z.number()),
  passCount: z.nullable(z.number()),
  compartmentsCreated: z.nullable(z.number()),
});

export const liveSidebarSchema = z.object({
  usage: z.object({
    inputTokens: z.nullable(z.number()),
    contextLimit: z.nullable(z.number()),
    usagePercent: z.nullable(z.number()),
  }),
  composition: z.object({
    systemPromptTokens: z.nullable(z.number()),
    conversationTokens: z.nullable(z.number()),
    toolCallTokens: z.nullable(z.number()),
    toolDefinitionTokens: z.nullable(z.number()),
    compartmentTokens: z.nullable(z.number()),
    factTokens: z.nullable(z.number()),
    memoryTokens: z.nullable(z.number()),
    docsTokens: z.nullable(z.number()),
    profileTokens: z.nullable(z.number()),
  }),
  counts: z.object({
    compartments: z.nullable(z.number()),
    memories: z.nullable(z.number()),
    memoryBlocks: z.nullable(z.number()),
    pendingOperations: z.nullable(z.number()),
    sessionNotes: z.nullable(z.number()),
    readySmartNotes: z.nullable(z.number()),
  }),
  activity: z.object({
    historianRunning: z.nullable(z.boolean()),
    dreamerRunning: z.nullable(z.boolean()),
    lastDreamerRunAt: z.nullable(z.number()),
    historianFailures: z.nullable(z.number()),
  }),
  transform: z.object({
    hasLastError: z.nullable(z.boolean()),
    inProgress: z.nullable(z.boolean()),
    recomp: z.nullable(recompProgressSchema),
  }),
  cache: z.object({
    ttlMs: z.nullable(z.number()),
    remainingMs: z.nullable(z.number()),
    expired: z.nullable(z.boolean()),
    thresholdPercent: z.nullable(z.number()),
    compactionEnabled: z.optional(z.nullable(z.boolean())),
  }),
});
export type LiveSidebar = z.infer<typeof liveSidebarSchema>;

export const durableCountsSchema = z.object({
  compartments: z.nullable(z.number()),
  memories: z.nullable(z.number()),
  pendingOps: z.nullable(z.number()),
  sessionNotes: z.nullable(z.number()),
});

export const durableContextSchema = z.object({
  inputTokens: z.nullable(z.number()),
  contextLimit: z.nullable(z.number()),
  usagePercent: z.nullable(z.number()),
});

export const databaseDiagnosticsSchema = z.object({
  magicContext: z.object({
    counts: z.nullable(durableCountsSchema),
    context: z.nullable(durableContextSchema),
  }),
  openCode: z.object({
    lastInputTokens: z.nullable(z.number()),
    cacheEvents: z.array(cacheEventSchema),
  }),
});
export type DatabaseDiagnostics = z.infer<typeof databaseDiagnosticsSchema>;

// Values that Magic Context saved in its database, used when live RPC is unavailable.
export const savedSidebarSchema = z.object({
  source: z.literal('magic-context-db'),
  savedAt: z.nullable(z.string()),
  systemPromptTokens: z.nullable(z.number()),
  conversationTokens: z.nullable(z.number()),
  toolCallTokens: z.nullable(z.number()),
  compartmentInProgress: z.nullable(z.boolean()),
  cacheTtl: z.nullable(z.string()),
  lastDreamerRunAt: z.nullable(z.string()),
});
export type SavedSidebar = z.infer<typeof savedSidebarSchema>;

// What the /ctx-* commands left in storage. null means unavailable; `latest: null` means no run yet.
export const runStatusSchema = z.enum(['success', 'noop', 'failed', 'running']);
export const commandOutcomesSchema = z.object({
  schemaVersion: z.literal(1),
  sessionId: z.string(),
  database: z.enum(['ready', 'missing', 'unsupported', 'error']),
  recomp: z.nullable(z.object({
    latest: z.nullable(z.object({
      status: runStatusSchema, sections: z.number(), fromMessage: z.nullable(z.number()), toMessage: z.nullable(z.number()), at: z.string(),
    })),
  })),
  history: z.nullable(z.object({
    latest: z.nullable(z.object({ status: runStatusSchema, sections: z.number(), at: z.string() })),
  })),
  dream: z.nullable(z.object({
    latest: z.nullable(z.object({ at: z.string(), tasks: z.array(z.string()), succeeded: z.number(), failed: z.number() })),
  })),
  queuedDrops: z.nullable(z.number()),
  embedding: z.nullable(z.object({ embedded: z.number(), sections: z.number() })),
  // Times of the last command requests that the log shows. null when the log is unavailable.
  requests: z.nullable(z.object({ recomp: z.nullable(z.string()), wrapup: z.nullable(z.string()), embed: z.nullable(z.string()) })),
});
export type CommandOutcomes = z.infer<typeof commandOutcomesSchema>;

export const snapshotDtoSchema = z.object({
  schemaVersion: z.literal(2),
  observedAt: z.string(),
  sessionId: z.nullable(z.string()),
  sources: z.object({
    liveRpc: providerStatusSchema,
    magicContextDatabase: providerStatusSchema,
    openCodeDatabase: providerStatusSchema,
    logTail: providerStatusSchema,
  }),
  liveSidebar: z.nullable(liveSidebarSchema),
  savedSidebar: z.nullable(savedSidebarSchema),
  database: databaseDiagnosticsSchema,
});
export type SnapshotDto = z.infer<typeof snapshotDtoSchema>;
// Kept as an extension-local alias while the panel calls its snapshot "diagnostics".
export type DiagnosticsResponse = SnapshotDto;

export const streamEventSchema = z.object({
  id: z.string(),
  at: z.nullable(z.string()),
  level: z.enum(['trace', 'debug', 'info', 'warn', 'error']),
  category: z.enum(['cache', 'stream', 'historian', 'dreamer', 'transform']),
  inputTokens: z.nullable(z.number()),
  cacheRead: z.nullable(z.number()),
  cacheWrite: z.nullable(z.number()),
});
export type StreamEvent = z.infer<typeof streamEventSchema>;

export const eventGapSchema = z.enum([
  'initial-tail', 'rotation', 'truncation', 'backpressure', 'retention', 'cursor-expired', 'source-unavailable', 'format-unsupported',
]);
export type EventGapDto = z.infer<typeof eventGapSchema>;

export const eventPageDtoSchema = z.object({
  schemaVersion: z.literal(1),
  observedAt: z.string(),
  source: providerStatusSchema,
  cursor: z.nullable(z.string()),
  events: z.array(streamEventSchema),
  gaps: z.array(eventGapSchema),
  retainedEvents: z.number(),
});
export type EventPageDto = z.infer<typeof eventPageDtoSchema>;

export const parseDiagnosticsResponse = (body: string): DiagnosticsResponse | null => {
  let decoded: unknown;
  try {
    decoded = JSON.parse(body);
  } catch {
    return null;
  }
  const result = snapshotDtoSchema.safeParse(decoded);
  return result.success ? result.data : null;
};

export const parseCommandOutcomes = (body: string): CommandOutcomes | null => {
  let decoded: unknown;
  try {
    decoded = JSON.parse(body);
  } catch {
    return null;
  }
  const result = commandOutcomesSchema.safeParse(decoded);
  return result.success ? result.data : null;
};

export const parseEventPage = (body: string): EventPageDto | null => {
  let decoded: unknown;
  try {
    decoded = JSON.parse(body);
  } catch {
    return null;
  }
  const result = eventPageDtoSchema.safeParse(decoded);
  return result.success ? result.data : null;
};

export type SessionRefreshStamp = { sessionId: string | null; generation: number };

export const isCurrentSessionRefresh = (requested: SessionRefreshStamp, current: SessionRefreshStamp): boolean =>
  requested.sessionId === current.sessionId && requested.generation === current.generation;

export const preserveLastGoodEvents = (previous: EventPageDto | undefined, next: EventPageDto): EventPageDto =>
  previous && ['error', 'missing', 'unsupported'].includes(next.source.state)
    ? { ...previous, source: { ...next.source, freshness: 'stale' } }
    : next;

// The replies of the /ctx-* commands of one session, as Magic Context queued them for a terminal.
export const REPLY_COMMANDS = ['status', 'flush', 'embed', 'wrapup', 'recomp', 'dream'] as const;
export type ReplyCommand = (typeof REPLY_COMMANDS)[number];
/**
 * `none`: no running Magic Context has a channel here. `error`: it has one, and the read failed.
 * `unchecked`: it could not be found out whether it has one.
 */
export type ReplyChannel = 'ready' | 'none' | 'error' | 'unchecked';

export const commandReplySchema = z.object({
  id: z.string(),
  /** Null for an error text that names no command. */
  command: z.nullable(z.enum(REPLY_COMMANDS)),
  kind: z.enum(['result', 'notice', 'usage', 'status', 'confirm']),
  failed: z.boolean(),
  text: z.string(),
  truncated: z.boolean(),
  seenAt: z.string(),
});
export type CommandReply = z.infer<typeof commandReplySchema>;

export const commandRepliesSchema = z.object({
  schemaVersion: z.literal(1),
  sessionId: z.string(),
  channel: z.enum(['ready', 'none', 'error', 'unchecked']),
  /** Newest first. */
  replies: z.array(commandReplySchema),
});
export type CommandReplies = z.infer<typeof commandRepliesSchema>;

export const parseCommandReplies = (body: string): CommandReplies | null => {
  let decoded: unknown;
  try {
    decoded = JSON.parse(body);
  } catch {
    return null;
  }
  const result = commandRepliesSchema.safeParse(decoded);
  return result.success ? result.data : null;
};

// The values of the card that the built-in card has too. They are metadata.
export const sessionCostSchema = z.object({
  schemaVersion: z.literal(1),
  sessionId: z.string(),
  state: z.enum(['ready', 'unavailable']),
  /** The session and the sessions under it. Null when one of their costs is unknown. */
  total: z.nullable(z.number()),
  own: z.nullable(z.number()),
  subagents: z.nullable(z.number()),
  subagentCount: z.number(),
});
export type SessionCost = z.infer<typeof sessionCostSchema>;

const repositoryChangesSchema = z.object({ files: z.number(), additions: z.nullable(z.number()), deletions: z.nullable(z.number()) });
export type RepositoryChanges = z.infer<typeof repositoryChangesSchema>;

const repositoryOperationSchema = z.enum(['rebase', 'merge', 'cherry-pick', 'revert', 'bisect']);
export type RepositoryOperation = z.infer<typeof repositoryOperationSchema>;

export const repositorySchema = z.object({
  schemaVersion: z.literal(1),
  sessionId: z.string(),
  /** False: the folder is in no repository. */
  repository: z.boolean(),
  /** A Git read failed or ran out of time, so a value can be missing. */
  failed: z.boolean(),
  project: z.nullable(z.string()),
  branch: z.nullable(z.string()),
  ahead: z.nullable(z.number()),
  behind: z.nullable(z.number()),
  operation: z.nullable(repositoryOperationSchema),
  changes: z.nullable(repositoryChangesSchema),
});
export type Repository = z.infer<typeof repositorySchema>;

const parsed = <Value>(schema: { safeParse: (input: unknown) => { success: boolean; data?: Value } }) => (body: string): Value | null => {
  try {
    const result = schema.safeParse(JSON.parse(body));
    return result.success ? result.data! : null;
  } catch {
    return null;
  }
};
export const parseSessionCost = parsed(sessionCostSchema);
export const parseRepository = parsed(repositorySchema);
