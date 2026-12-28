// Invented snapshots for the tests of the Work Status card.
import type { Repository, SessionCost } from '../shared.js';
import type { DiagnosticsResponse, LiveSidebar, ProviderStatus } from '../shared.js';

const source = (id: ProviderStatus['source'], state: ProviderStatus['state']): ProviderStatus => ({
  source: id, state, observedAt: '2026-12-28T11:00:00.000Z', freshness: state === 'ready' ? 'fresh' : 'unknown', ageMs: 0, capabilities: [],
});

type Changes = {
  sessionId?: string;
  usage?: Partial<LiveSidebar['usage']>;
  composition?: Partial<LiveSidebar['composition']>;
  cache?: Partial<LiveSidebar['cache']>;
  events?: DiagnosticsResponse['database']['openCode']['cacheEvents'];
  context?: DiagnosticsResponse['database']['magicContext']['context'];
  counts?: DiagnosticsResponse['database']['magicContext']['counts'];
  saved?: DiagnosticsResponse['savedSidebar'];
};

const reply = { at: '2026-12-28T10:59:00.000Z', inputTokens: 700, cacheRead: 33_700, cacheWrite: 0, totalTokens: 35_000, hitRatio: 0.979, cause: null };

export const liveSnapshot = (changes: Changes = {}): DiagnosticsResponse => ({
  schemaVersion: 2,
  observedAt: '2026-12-28T11:00:00.000Z',
  sessionId: changes.sessionId ?? 'ses_one',
  sources: {
    liveRpc: source('magic-context-rpc', 'ready'),
    magicContextDatabase: source('magic-context-db', 'ready'),
    openCodeDatabase: source('opencode-db', 'ready'),
    logTail: source('magic-context-log', 'ready'),
  },
  liveSidebar: {
    usage: { inputTokens: 34_400, contextLimit: 200_000, usagePercent: 17.2, ...changes.usage },
    composition: {
      systemPromptTokens: 5_000, compartmentTokens: 8_000, factTokens: 400, memoryTokens: 700, docsTokens: 200, profileTokens: 100,
      conversationTokens: 14_000, toolCallTokens: 4_000, toolDefinitionTokens: 2_000, ...changes.composition,
    },
    counts: { compartments: 38, memories: 12, memoryBlocks: 6, pendingOperations: 0, sessionNotes: 4, readySmartNotes: 0 },
    activity: { historianRunning: false, dreamerRunning: false, lastDreamerRunAt: 1_800_000_000_000, historianFailures: 0 },
    transform: { hasLastError: false, inProgress: false, recomp: null },
    cache: { ttlMs: 300_000, remainingMs: 1_000, expired: false, thresholdPercent: 65, compactionEnabled: true, ...changes.cache },
  },
  savedSidebar: null,
  database: {
    magicContext: {
      counts: { compartments: 38, memories: 12, pendingOps: 0, sessionNotes: 4 },
      context: changes.context !== undefined ? changes.context : { inputTokens: 34_400, contextLimit: 200_000, usagePercent: 17.2 },
    },
    openCode: { lastInputTokens: 700, cacheEvents: changes.events ?? [reply] },
  },
});

export const savedSnapshot = (changes: Changes = {}): DiagnosticsResponse => {
  const live = liveSnapshot(changes);
  return {
    ...live,
    sources: { ...live.sources, liveRpc: source('magic-context-rpc', 'missing') },
    liveSidebar: null,
    savedSidebar: changes.saved !== undefined ? changes.saved : {
      source: 'magic-context-db', savedAt: '2026-12-28T10:00:00.000Z', systemPromptTokens: 5_000, conversationTokens: 22_000, toolCallTokens: 3_000,
      compartmentInProgress: false, cacheTtl: '5m', lastDreamerRunAt: '2026-12-28T08:00:00.000Z',
    },
    database: {
      magicContext: {
        counts: changes.counts !== undefined ? changes.counts : live.database.magicContext.counts,
        context: changes.context !== undefined ? changes.context : live.database.magicContext.context,
      },
      openCode: live.database.openCode,
    },
  };
};

export const cost = (changes: Partial<SessionCost> = {}): SessionCost => ({
  schemaVersion: 1, sessionId: 'ses_one', state: 'ready', total: 246.5376, own: 99.3606, subagents: 147.177, subagentCount: 2, ...changes,
});
export const repository = (changes: Partial<Repository> = {}): Repository => ({
  schemaVersion: 1, sessionId: 'ses_one', repository: true, failed: false, project: 'invented', branch: 'main', ahead: 46, behind: 0, operation: null,
  changes: { files: 3, additions: 12, deletions: 4 }, ...changes,
});
